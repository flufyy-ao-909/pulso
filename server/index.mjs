import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import catalogJson from '../shared/catalog.json' with { type: 'json' };
import {
  AI_LABELS,
  EVAL_HORIZONS,
  HIGHER_SIGNAL_TF,
  SIGNAL_TIMEFRAMES,
  TF_MS,
  analyzeSignalIndicators,
  buildLocalSignal,
  buildSignalSnapshot,
  callChatProvider,
  configuredProvider,
  dropOpenCandle,
  evaluateBacktest,
  pulseSignal,
  technicalVoteFor,
} from './pulso-ai.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
// Optional .env file (ARK_API_KEY, ARK_MODEL, ARK_BASE_URL, PORT).
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  /* no .env file: use system environment */
}
const PORT = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 8787;
const CATALOG = catalogJson.instruments;
const BY_SYMBOL = new Map(CATALOG.map((item) => [item.symbol, item]));
const SCREENER_SYMBOLS = catalogJson.screener;
const DEFAULT_WATCHLIST = catalogJson.defaultWatchlist;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YF_HEADERS = {
  'User-Agent': UA,
  Accept: 'application/json,text/plain,*/*',
  'Accept-Language': 'en-US,en;q=0.9',
};

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'];
const BINANCE_INTERVALS = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '4h': '4h',
  '1D': '1d',
  '1W': '1w',
  '1M': '1M',
};
const YF_PLANS = {
  '1m': [{ interval: '1m', range: '5d' }],
  '5m': [{ interval: '5m', range: '1mo' }],
  '15m': [{ interval: '15m', range: '1mo' }],
  '30m': [{ interval: '30m', range: '1mo' }],
  '1h': [
    { interval: '60m', range: '6mo' },
    { interval: '60m', range: '3mo' },
    { interval: '60m', range: '1mo' },
  ],
  '4h': [
    { interval: '60m', range: '1y', aggregate: 4 },
    { interval: '60m', range: '6mo', aggregate: 4 },
    { interval: '60m', range: '3mo', aggregate: 4 },
  ],
  '1D': [{ interval: '1d', range: '2y' }],
  '1W': [{ interval: '1wk', range: '5y' }],
  '1M': [{ interval: '1mo', range: '10y' }],
};

/* ------------------------------------------------------------------ */
/* Cache + helpers                                                     */
/* ------------------------------------------------------------------ */

const cache = new Map();
const inflight = new Map();

async function withCache(key, ttlMs, fn) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.value;
  if (inflight.has(key)) return inflight.get(key);
  const promise = (async () => {
    try {
      const value = await fn();
      cache.set(key, { value, expires: Date.now() + ttlMs });
      return value;
    } catch (error) {
      if (hit && hit.value !== undefined) return hit.value;
      throw error;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, promise);
  return promise;
}

async function fetchJson(url, options = {}, timeoutMs = 10000) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status} ${text.slice(0, 120)}`);
  }
  return response.json();
}

async function fetchText(url, options = {}, timeoutMs = 10000) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

function firstNum(...values) {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }
  return 0;
}

function firstPositive(...values) {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) > 0) {
      return Number(value);
    }
  }
  return 0;
}

// Open of the last session: first candle on the same UTC day as the latest candle.
function sessionOpen(candles, last) {
  const day = new Date(last.time * 1000).toISOString().slice(0, 10);
  const first = candles.find((candle) => new Date(candle.time * 1000).toISOString().slice(0, 10) === day);
  return first ? first.open : last.open;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function runner() {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = await worker(items[index], index);
      } catch {
        results[index] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner));
  return results;
}

function inferCategory(symbol, yahooType = '') {
  const known = BY_SYMBOL.get(symbol);
  if (known) return known.category;
  switch (String(yahooType).toUpperCase()) {
    case 'EQUITY':
      return 'stock';
    case 'ETF':
      return 'etf';
    case 'INDEX':
      return 'index';
    case 'CURRENCY':
      return 'forex';
    case 'FUTURE':
    case 'COMMODITY':
      return 'commodity';
    case 'CRYPTOCURRENCY':
      return 'crypto';
    default:
      break;
  }
  if (symbol.startsWith('^')) return 'index';
  if (symbol.endsWith('=X')) return 'forex';
  if (symbol.endsWith('=F')) return 'commodity';
  if (/-USD$/i.test(symbol)) return 'crypto';
  return 'stock';
}

function displaySpec(symbol) {
  const clean = symbol
    .replace(/=X$/, '')
    .replace(/=F$/, '')
    .replace(/^\^/, '')
    .replace(/USDT$/, '/USDT')
    .replace(/-USD$/, '/USD');
  if (clean.includes('/')) return clean;
  return symbol.replace(/^\^/, '');
}

/* ------------------------------------------------------------------ */
/* Yahoo Finance                                                       */
/* ------------------------------------------------------------------ */

async function yahooChart(symbol, interval, range) {
  let lastError;
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const url =
        `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}` +
        `?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}` +
        `&includePrePost=false&events=div%2Csplit`;
      const data = await fetchJson(url, { headers: YF_HEADERS }, 11000);
      const result = data?.chart?.result?.[0];
      if (!result || !Array.isArray(result.timestamp) || !result.timestamp.length) {
        throw new Error(data?.chart?.error?.description || 'Sin datos');
      }
      return result;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Yahoo Finance no respondió');
}

function parseYahooCandles(result) {
  const stamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const candles = [];
  let previousTime = 0;
  for (let i = 0; i < stamps.length; i += 1) {
    const close = quote.close?.[i];
    if (close === null || close === undefined || !Number.isFinite(Number(close))) continue;
    const time = Number(stamps[i]);
    if (!Number.isFinite(time) || time <= previousTime) continue;
    const c = Number(close);
    const open = firstNum(quote.open?.[i], c);
    const high = Math.max(firstNum(quote.high?.[i], Math.max(open, c)), open, c);
    const low = Math.min(firstNum(quote.low?.[i], Math.min(open, c)), open, c);
    candles.push({
      time,
      open,
      high,
      low,
      close: c,
      volume: firstNum(quote.volume?.[i], 0),
    });
    previousTime = time;
  }
  return candles;
}

function aggregateCandles(candles, bucketSeconds) {
  const buckets = new Map();
  for (const candle of candles) {
    const bucket = Math.floor(candle.time / bucketSeconds) * bucketSeconds;
    const existing = buckets.get(bucket);
    if (!existing) {
      buckets.set(bucket, { ...candle, time: bucket });
    } else {
      existing.high = Math.max(existing.high, candle.high);
      existing.low = Math.min(existing.low, candle.low);
      existing.close = candle.close;
      existing.volume += candle.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

const TF_SECONDS = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
  '1W': 604800,
  '1M': 31 * 86400,
};

/** True si el precio pertenece a la vela que empieza en candleTime. */
function priceFitsCandle(candleTime, quoteTime, timeframe) {
  if (!quoteTime || quoteTime < candleTime) return false;
  if (timeframe === '1M') {
    const a = new Date(candleTime * 1000);
    const b = new Date(quoteTime * 1000);
    return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth();
  }
  const period = TF_SECONDS[timeframe] || 0;
  return period > 0 && quoteTime < candleTime + period;
}

/** Aplica el último precio a la vela en curso. Devuelve el instante del precio si lo aplicó. */
function applyLiveToLastCandle(candles, timeframe, price, quoteTime) {
  if (!Array.isArray(candles) || !candles.length) return 0;
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(quoteTime) || quoteTime <= 0) return 0;
  const last = candles[candles.length - 1];
  if (!priceFitsCandle(last.time, quoteTime, timeframe)) return 0;
  last.close = price;
  last.high = Math.max(last.high, price);
  last.low = Math.min(last.low, price);
  return quoteTime;
}

function yahooQuoteTime(meta) {
  const t = Math.floor(firstNum(meta?.regularMarketTime, 0));
  return t > 0 ? t : 0;
}

function derivePrevClose(meta, price, fallback) {
  const prev = Number(meta?.previousClose);
  if (Number.isFinite(prev) && prev > 0) return prev;
  const pct = Number(meta?.regularMarketChangePercent);
  if (Number.isFinite(pct) && pct > -99) return price / (1 + pct / 100);
  return fallback;
}

function buildYahooQuote(meta, candles, fallbackInfo, symbolOverride, sourceOverride) {
  const last = candles[candles.length - 1];
  const price = firstNum(meta?.regularMarketPrice, last.close);
  const prevClose = derivePrevClose(
    meta,
    price,
    candles.length > 1 ? candles[candles.length - 2].close : last.open,
  );
  const change = price - prevClose;
  const changePercent = prevClose ? (change / prevClose) * 100 : 0;
  const info = BY_SYMBOL.get(symbolOverride || meta?.symbol) || fallbackInfo || {};
  return {
    symbol: symbolOverride || meta?.symbol || '',
    name: meta?.longName || meta?.shortName || info.name || symbolOverride || meta?.symbol || '',
    category: fallbackInfo?.category || inferCategory(symbolOverride || meta?.symbol || '', meta?.instrumentType),
    exchange: fallbackInfo?.exchange || info.exchange || meta?.fullExchangeName || meta?.exchangeName || 'Yahoo',
    currency: meta?.currency || info.currency || 'USD',
    source: sourceOverride || 'Yahoo Finance',
    price,
    change,
    changePercent,
    open: firstPositive(meta?.regularMarketOpen, sessionOpen(candles, last), last.open),
    high: firstNum(meta?.regularMarketDayHigh, last.high),
    low: firstNum(meta?.regularMarketDayLow, last.low),
    prevClose,
    volume: firstNum(meta?.regularMarketVolume, last.volume),
    high52: firstNum(meta?.fiftyTwoWeekHigh, 0) || null,
    low52: firstNum(meta?.fiftyTwoWeekLow, 0) || null,
    quoteTime: yahooQuoteTime(meta),
    updatedAt: Date.now(),
  };
}

async function yahooMarketData(rawSymbol, timeframe, info = null) {
  const plans = YF_PLANS[timeframe] || YF_PLANS['1D'];
  let result = null;
  let plan = plans[0];
  let lastError = null;
  for (const candidate of plans) {
    try {
      result = await yahooChart(rawSymbol, candidate.interval, candidate.range);
      plan = candidate;
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!result) throw lastError || new Error(`Sin datos para ${rawSymbol}`);
  let candles = parseYahooCandles(result);
  if (!candles.length) throw new Error(`Sin velas para ${rawSymbol}`);
  if (plan.aggregate) candles = aggregateCandles(candles, plan.aggregate * 3600);
  if (candles.length > 900) candles = candles.slice(-900);
  const meta = result.meta || {};
  /* La vela en curso se completa con el último precio conocido. */
  const livePrice = firstNum(meta.regularMarketPrice, 0);
  applyLiveToLastCandle(candles, timeframe, livePrice, yahooQuoteTime(meta));
  const quote = buildYahooQuote(meta, candles, info, rawSymbol);
  quote.name = info?.name || meta.longName || meta.shortName || rawSymbol;
  quote.category = info?.category || inferCategory(rawSymbol, meta.instrumentType);
  quote.exchange = info?.exchange || meta.fullExchangeName || meta.exchangeName || 'Yahoo';
  return {
    symbol: rawSymbol,
    name: quote.name,
    displaySymbol: rawSymbol,
    exchange: quote.exchange,
    category: quote.category,
    currency: quote.currency || 'USD',
    source: 'Yahoo Finance',
    candles,
    quote,
    updatedAt: Date.now(),
  };
}

/* ------------------------------------------------------------------ */
/* Binance                                                             */
/* ------------------------------------------------------------------ */

function binanceToYahoo(symbol) {
  const base = symbol.replace(/USDT$/i, '');
  return `${base}-USD`;
}

async function binanceMarketData(symbol, timeframe, info) {
  const interval = BINANCE_INTERVALS[timeframe] || '1h';
  const [klines, ticker] = await Promise.all([
    fetchJson(
      `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=700`,
      {},
      10000,
    ),
    fetchJson(
      `https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(symbol)}`,
      {},
      10000,
    ),
  ]);
  if (!Array.isArray(klines) || !klines.length) throw new Error('Sin velas de Binance');
  const candles = klines.map((k) => ({
    time: Math.floor(Number(k[0]) / 1000),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]),
  }));
  const price = firstNum(ticker.lastPrice, candles[candles.length - 1].close);
  const change = firstNum(ticker.priceChange, 0);
  const changePercent = firstNum(ticker.priceChangePercent, 0);
  const quote = {
    symbol,
    name: info?.name || symbol,
    category: 'crypto',
    exchange: info?.exchange || 'Binance',
    currency: 'USD',
    source: 'Binance',
    price,
    change,
    changePercent,
    open: firstNum(ticker.openPrice, price - change),
    high: firstNum(ticker.highPrice, price),
    low: firstNum(ticker.lowPrice, price),
    prevClose: price - change,
    volume: firstNum(ticker.volume, 0),
    quoteVolume: firstNum(ticker.quoteVolume, 0),
    high52: null,
    low52: null,
    quoteTime: Math.floor(firstNum(ticker.closeTime, Date.now()) / 1000),
    updatedAt: Date.now(),
  };
  return {
    symbol,
    name: quote.name,
    displaySymbol: symbol,
    exchange: quote.exchange,
    category: 'crypto',
    currency: 'USD',
    source: 'Binance',
    candles,
    quote,
    updatedAt: Date.now(),
  };
}

async function getMarketData(symbol, timeframe = '1h', options = {}) {
  const tf = TIMEFRAMES.includes(timeframe) ? timeframe : '1h';
  const key = `candles:${symbol}:${tf}`;
  /* fresh=true salta la caché: se usa al empezar una vela nueva. */
  const ttl = options.fresh ? 0 : tf === '1m' || tf === '5m' ? 15000 : 30000;
  return withCache(key, ttl, async () => {
    const info = BY_SYMBOL.get(symbol);
    if (info?.binance) {
      try {
        return await binanceMarketData(symbol, tf, info);
      } catch (error) {
        try {
          const fallback = await yahooMarketData(binanceToYahoo(symbol), tf, {
            ...info,
            category: 'crypto',
          });
          return {
            ...fallback,
            symbol,
            displaySymbol: symbol,
            name: info.name,
            exchange: 'Binance',
            source: 'Yahoo Finance (respaldo)',
          };
        } catch {
          throw new Error(`No se pudieron cargar los datos de ${symbol}`);
        }
      }
    }
    return yahooMarketData(symbol, tf, info || null);
  });
}

/* ------------------------------------------------------------------ */
/* Quotes                                                              */
/* ------------------------------------------------------------------ */

async function getBinanceQuotes(symbols) {
  if (!symbols.length) return {};
  return withCache(`quotes:binance:${symbols.join(',')}`, 4000, async () => {
    const out = {};
    const apply = (ticker) => {
      if (!ticker?.symbol) return;
      const info = BY_SYMBOL.get(ticker.symbol) || {};
      const price = firstNum(ticker.lastPrice, 0);
      const change = firstNum(ticker.priceChange, 0);
      out[ticker.symbol] = {
        symbol: ticker.symbol,
        name: info.name || ticker.symbol,
        category: 'crypto',
        exchange: 'Binance',
        currency: 'USD',
        price,
        change,
        changePercent: firstNum(ticker.priceChangePercent, 0),
        open: firstNum(ticker.openPrice, price - change),
        high: firstNum(ticker.highPrice, price),
        low: firstNum(ticker.lowPrice, price),
        prevClose: price - change,
        volume: firstNum(ticker.volume, 0),
        quoteVolume: firstNum(ticker.quoteVolume, 0),
        quoteTime: Math.floor(firstNum(ticker.closeTime, Date.now()) / 1000),
        updatedAt: Date.now(),
      };
    };
    try {
      const url =
        'https://api.binance.com/api/v3/ticker/24hr?symbols=' +
        encodeURIComponent(JSON.stringify(symbols));
      const data = await fetchJson(url, {}, 9000);
      if (Array.isArray(data)) data.forEach(apply);
    } catch {
      const settled = await Promise.allSettled(
        symbols.map((s) =>
          fetchJson(
            `https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(s)}`,
            {},
            8000,
          ),
        ),
      );
      for (const item of settled) {
        if (item.status === 'fulfilled') apply(item.value);
      }
    }
    return out;
  });
}

async function getYahooQuotes(symbols) {
  if (!symbols.length) return {};
  return withCache(`quotes:yahoo:${[...symbols].sort().join(',')}`, 5000, async () => {
    const out = {};
    try {
      const url =
        'https://query1.finance.yahoo.com/v8/finance/spark?symbols=' +
        encodeURIComponent(symbols.join(',')) +
        '&range=1d&interval=5m';
      const data = await fetchJson(url, { headers: YF_HEADERS }, 9000);
      for (const symbol of symbols) {
        const entry = data?.[symbol];
        if (!entry) continue;
        const closes = Array.isArray(entry.close) ? entry.close : [];
        const stamps = Array.isArray(entry.timestamp) ? entry.timestamp : [];
        let lastValid = -1;
        for (let i = closes.length - 1; i >= 0; i -= 1) {
          const value = closes[i];
          if (value !== null && value !== undefined && Number.isFinite(Number(value))) {
            lastValid = i;
            break;
          }
        }
        if (lastValid < 0) continue;
        const valid = closes.filter((n) => n !== null && n !== undefined && Number.isFinite(Number(n)));
        const price = Number(closes[lastValid]);
        const quoteTime = Math.floor(firstNum(stamps[lastValid], 0));
        const prevClose = firstNum(entry.previousClose, entry.chartPreviousClose, price);
        const change = price - prevClose;
        const info = BY_SYMBOL.get(symbol) || {};
        out[symbol] = {
          symbol,
          name: info.name || symbol,
          category: info.category || inferCategory(symbol),
          exchange: info.exchange || 'Yahoo',
          currency: info.currency || 'USD',
          price,
          change,
          changePercent: prevClose ? (change / prevClose) * 100 : 0,
          prevClose,
          high: Math.max(...valid),
          low: Math.min(...valid),
          quoteTime,
          updatedAt: Date.now(),
        };
      }
    } catch {
      /* fall back per symbol below */
    }
    const missing = symbols.filter((s) => !out[s]);
    const fallbacks = await mapLimit(missing, 4, async (symbol) => {
      try {
        const result = await yahooChart(symbol, '5m', '1d');
        const candles = parseYahooCandles(result);
        if (!candles.length) return null;
        const quote = buildYahooQuote(result.meta || {}, candles, BY_SYMBOL.get(symbol), symbol);
        return quote;
      } catch {
        return null;
      }
    });
    for (const quote of fallbacks) {
      if (quote) out[quote.symbol] = quote;
    }
    return out;
  });
}

async function getQuotes(symbols) {
  const unique = Array.from(new Set(symbols.filter(Boolean))).slice(0, 45);
  const cryptoSymbols = unique.filter((s) => BY_SYMBOL.get(s)?.binance);
  const yahooSymbols = unique.filter((s) => !BY_SYMBOL.get(s)?.binance);
  const [cryptoOut, yahooOut] = await Promise.all([
    getBinanceQuotes(cryptoSymbols).catch(() => ({})),
    getYahooQuotes(yahooSymbols).catch(() => ({})),
  ]);
  const merged = { ...yahooOut, ...cryptoOut };
  // If a Binance quote failed, try Yahoo as a backup.
  const missingCrypto = cryptoSymbols.filter((s) => !merged[s]);
  if (missingCrypto.length) {
    const backupSymbols = missingCrypto.map(binanceToYahoo);
    const backup = await getYahooQuotes(backupSymbols).catch(() => ({}));
    for (const symbol of missingCrypto) {
      const quote = backup[binanceToYahoo(symbol)];
      if (quote) {
        const info = BY_SYMBOL.get(symbol);
        merged[symbol] = {
          ...quote,
          symbol,
          name: info?.name || quote.name,
          category: 'crypto',
          exchange: 'Binance',
        };
      }
    }
  }
  return unique.map((s) => merged[s]).filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Server-side indicator math (for screener, ideas)                    */
/* ------------------------------------------------------------------ */

function emaLast(values, period) {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i += 1) ema = values[i] * k + ema * (1 - k);
  return ema;
}

function rsiLast(closes, period = 14) {
  if (closes.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function emaSeriesValues(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = ema;
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function atrLast(candles, period = 14) {
  if (candles.length < period + 1) return 0;
  const trs = [];
  for (let i = 1; i < candles.length; i += 1) {
    const c = candles[i];
    const prev = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev)));
  }
  const slice = trs.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

function computeScreenerRow(data) {
  const candles = data.candles;
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1];
  const price = data.quote.price || last.close;
  const ema20 = emaLast(closes, 20);
  const ema50 = emaLast(closes, 50);
  const ema20Series = emaSeriesValues(closes, 20);
  const ema50Series = emaSeriesValues(closes, 50);
  const rsi = rsiLast(closes, 14) ?? 50;
  const atr = atrLast(candles, 14);
  const lookback = closes.slice(-60);
  const hi = Math.max(...lookback);
  const lo = Math.min(...lookback);
  const position = hi > lo ? (price - lo) / (hi - lo) : 0.5;
  const volumes = candles.slice(-21, -1).map((c) => c.volume).filter((v) => v > 0);
  const avgVol = volumes.length ? volumes.reduce((a, b) => a + b, 0) / volumes.length : 0;
  const relVol = avgVol > 0 ? last.volume / avgVol : 1;

  let score = 50;
  if (ema20 && ema50) {
    if (price > ema20 && ema20 > ema50) score += 24;
    else if (price < ema20 && ema20 < ema50) score -= 24;
    else if (price > ema20) score += 9;
    else score -= 9;
  }
  const ema20Prev = ema20Series[ema20Series.length - 4];
  if (ema20Series[ema20Series.length - 1] != null && ema20Prev != null) {
    score += ema20Series[ema20Series.length - 1] > ema20Prev ? 7 : -7;
  }
  if (rsi >= 50 && rsi <= 70) score += 12;
  else if (rsi > 70) score += 4;
  else if (rsi >= 40) score -= 3;
  else if (rsi >= 30) score -= 10;
  else score -= 15;
  if (ema20 && price > ema20) score += 4;
  if (ema50 && price > ema50) score += 4;
  if (position > 0.7) score += 6;
  else if (position < 0.3) score -= 6;
  if (relVol > 1.25) score += data.quote.changePercent >= 0 ? 5 : -5;
  score = Math.max(2, Math.min(98, Math.round(score)));

  let signal = 'Neutral';
  if (score >= 74) signal = 'Compra fuerte';
  else if (score >= 60) signal = 'Compra';
  else if (score <= 26) signal = 'Venta fuerte';
  else if (score <= 40) signal = 'Venta';

  let trend = 'Lateral';
  if (ema20 && ema50) {
    if (price > ema20 && ema20 > ema50) trend = 'Alcista';
    else if (price < ema20 && ema20 < ema50) trend = 'Bajista';
  }

  return {
    symbol: data.symbol,
    name: data.name,
    category: data.category,
    exchange: data.exchange,
    price,
    changePercent: data.quote.changePercent || 0,
    volume: data.quote.volume || last.volume || 0,
    rsi: Math.round(rsi * 10) / 10,
    trend,
    signal,
    score,
    relVol: Math.round(relVol * 100) / 100,
    atr: Math.round(atr * 1e6) / 1e6 || price * 0.02,
    high: hi,
    low: lo,
    spark: closes.slice(-40),
    updatedAt: Date.now(),
  };
}

async function getScreener() {
  return withCache('screener:all', 60000, async () => {
    const rows = await mapLimit(SCREENER_SYMBOLS, 5, async (symbol) => {
      try {
        const data = await getMarketData(symbol, '1D');
        return computeScreenerRow(data);
      } catch {
        return null;
      }
    });
    return rows.filter(Boolean);
  });
}

async function getIdeas() {
  const rows = await getScreener();
  if (!rows.length) return [];
  // Mix the strongest long and short setups so the ideas feed shows both sides.
  const longs = rows.filter((r) => r.score >= 50).sort((a, b) => b.score - a.score);
  const shorts = rows.filter((r) => r.score < 50).sort((a, b) => a.score - b.score);
  const picked = [];
  const wanted = Math.min(4, rows.length);
  for (let i = 0; picked.length < wanted && (longs[i] || shorts[i]); i += 1) {
    if (longs[i]) picked.push(longs[i]);
    if (picked.length < wanted && shorts[i]) picked.push(shorts[i]);
  }
  const templatesLong = [
    (r) => `${r.name}: impulso alcista con estructura a favor`,
    (r) => `${r.name}: ruptura al alza en observación`,
    (r) => `${r.name}: los compradores defienden la tendencia`,
  ];
  const templatesShort = [
    (r) => `${r.name}: presión vendedora domina el corto plazo`,
    (r) => `${r.name}: debilidad bajo niveles clave`,
    (r) => `${r.name}: riesgo de continuación a la baja`,
  ];
  return picked.map((row, index) => {
    const direction = row.score >= 50 ? 'long' : 'short';
    const atr = row.atr || row.price * 0.02;
    const entry = row.price;
    const stop = direction === 'long' ? entry - atr * 1.5 : entry + atr * 1.5;
    const target = direction === 'long' ? entry + atr * 2.5 : entry - atr * 2.5;
    const confidence = Math.max(
      52,
      Math.min(93, Math.round(46 + Math.abs(row.score - 50) * 0.8 + Math.min(7, Math.abs((row.rsi ?? 50) - 50) * 0.15))),
    );
    const title =
      direction === 'long'
        ? templatesLong[index % templatesLong.length](row)
        : templatesShort[index % templatesShort.length](row);
    const trendText =
      direction === 'long'
        ? 'El precio se mantiene por encima de sus medias móviles y el impulso favorece la continuidad.'
        : 'El precio cotiza por debajo de sus medias móviles y el impulso sigue siendo débil.';
    const thesis =
      `${trendText} RSI(14) en ${row.rsi.toFixed(1)} y volumen relativo de ${row.relVol.toFixed(2)}x. ` +
      `Zona de invalidación en ${stop.toFixed(2)} y objetivo en ${target.toFixed(2)} (ratio 1,67).`;
    return {
      id: `${row.symbol}-${row.updatedAt}`,
      symbol: row.symbol,
      name: row.name,
      category: row.category,
      direction,
      title,
      thesis,
      timeframe: '1D',
      entry,
      stop,
      target,
      confidence,
      score: row.score,
      rsi: row.rsi,
      spark: row.spark,
      likes: 24 + ((row.symbol.length * 37 + index * 53 + Math.round(Math.abs(row.changePercent) * 11)) % 210),
      author: 'Pulse AI',
      createdAt: Date.now() - index * 5400000,
    };
  });
}

/* ------------------------------------------------------------------ */
/* News                                                                */
/* ------------------------------------------------------------------ */

function decodeXml(value = '') {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
    .trim();
}

function stripHtml(value = '') {
  return decodeXml(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block, tag) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? decodeXml(match[1]) : '';
}

function newsSource(link) {
  try {
    const host = new URL(link).hostname.replace(/^www\./, '');
    const map = {
      'finance.yahoo.com': 'Yahoo Finance',
      'investing.com': 'Investing.com',
      'bloomberg.com': 'Bloomberg',
      'reuters.com': 'Reuters',
      'stocktwits.com': 'Stocktwits',
      'beincrypto.com': 'BeInCrypto',
      '247wallst.com': '24/7 Wall St.',
      'fool.com': 'The Motley Fool',
      'benzinga.com': 'Benzinga',
      'coindesk.com': 'CoinDesk',
      'cointelegraph.com': 'Cointelegraph',
      'marketwatch.com': 'MarketWatch',
      'cnbc.com': 'CNBC',
      'seekingalpha.com': 'Seeking Alpha',
      'barrons.com': 'Barron\'s',
      'insider Monkey': 'Insider Monkey',
      'insidermonkey.com': 'Insider Monkey',
    };
    if (map[host]) return map[host];
    const parts = host.split('.');
    const name = parts.length > 2 ? parts[parts.length - 3] : parts[0];
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    return 'Yahoo Finance';
  }
}

function parseRss(xml, tagSymbol) {
  const items = [];
  const blocks = String(xml).match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const block of blocks) {
    const title = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const pubDate = extractTag(block, 'pubDate');
    const description = stripHtml(extractTag(block, 'description')).slice(0, 240);
    const guid = extractTag(block, 'guid');
    if (!title || !link) continue;
    const parsedTime = Date.parse(pubDate);
    items.push({
      id: guid || link,
      title,
      link,
      summary: description,
      source: newsSource(link),
      symbol: tagSymbol,
      publishedAt: Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date().toISOString(),
    });
  }
  return items;
}

function newsFeedSymbol(symbol) {
  if (symbol === 'MARKET') return 'SPY,QQQ,AAPL,NVDA,MSFT,BTC-USD';
  const info = BY_SYMBOL.get(symbol);
  if (info?.binance) return binanceToYahoo(symbol);
  return symbol;
}

async function getNews(symbol = 'MARKET', limit = 18) {
  const feedSymbol = newsFeedSymbol(symbol);
  const key = `news:${feedSymbol}:${limit}`;
  return withCache(key, 180000, async () => {
    const url =
      'https://feeds.finance.yahoo.com/rss/2.0/headline?s=' +
      encodeURIComponent(feedSymbol) +
      '&region=US&lang=en-US';
    const xml = await fetchText(url, { headers: YF_HEADERS }, 9000);
    const items = parseRss(xml, symbol);
    const seen = new Set();
    const unique = [];
    for (const item of items) {
      if (seen.has(item.title)) continue;
      seen.add(item.title);
      unique.push(item);
      if (unique.length >= limit) break;
    }
    return unique;
  });
}

/* ------------------------------------------------------------------ */
/* Pulse AI                                                            */
/* ------------------------------------------------------------------ */

function nf(value, digits = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return num.toLocaleString('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function priceText(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 5 : abs >= 0.0001 ? 6 : 8;
  return num.toLocaleString('es-ES', { minimumFractionDigits: Math.min(digits, 2), maximumFractionDigits: digits });
}

function pctText(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const sign = num > 0 ? '+' : '';
  return `${sign}${nf(num, 2)} %`;
}

function normalizeText(text = '') {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function buildLocalPulse({ question = '', context = {}, news = [] }) {
  const q = normalizeText(question);
  const c = context || {};
  const sym = c.symbol || 'el activo';
  const name = c.name || sym;
  const tf = c.timeframe || '1h';
  const price = Number(c.price) || 0;
  const change = Number(c.changePercent) || 0;
  const trend = c.trend || 'Lateral';
  const bias = c.bias || 'Neutral';
  const rsi = Number(c.rsi);
  const support = Array.isArray(c.support) ? c.support.filter((n) => Number.isFinite(Number(n))) : [];
  const resistance = Array.isArray(c.resistance) ? c.resistance.filter((n) => Number.isFinite(Number(n))) : [];
  const atr = Number(c.atr) || price * 0.02;
  const atrPct = Number(c.atrPct) || (price ? (atr / price) * 100 : 0);
  const s1 = support[0] ?? price - atr * 1.5;
  const s2 = support[1] ?? price - atr * 3;
  const r1 = resistance[0] ?? price + atr * 1.5;
  const r2 = resistance[1] ?? price + atr * 3;
  const has = (words) => words.some((w) => q.includes(w));
  const trendLine =
    trend === 'Alcista'
      ? `La estructura es **alcista** en ${tf}: el precio está sobre las medias clave y los mínimos recientes ascienden.`
      : trend === 'Bajista'
        ? `La estructura es **bajista** en ${tf}: el precio está bajo las medias clave y los máximos recientes descienden.`
        : `La estructura es **lateral** en ${tf}: el precio oscila sin una dirección dominante.`;
  const rsiLine = Number.isFinite(rsi)
    ? rsi >= 70
      ? `El RSI(14) está en ${nf(rsi, 1)}, zona de sobrecompra: hay impulso, pero el riesgo de pausa o corrección aumenta.`
      : rsi <= 30
        ? `El RSI(14) está en ${nf(rsi, 1)}, zona de sobreventa: la presión vendedora es alta y puede aparecer un rebote técnico.`
        : rsi >= 55
          ? `El RSI(14) está en ${nf(rsi, 1)}, con impulso comprador moderado y espacio antes de la sobrecompra.`
          : rsi <= 45
            ? `El RSI(14) está en ${nf(rsi, 1)}, con impulso vendedor moderado.`
            : `El RSI(14) está en ${nf(rsi, 1)}, en zona neutral.`
    : 'No hay suficientes velas para calcular el RSI.';
  const macdLine = c.macdState
    ? `El MACD muestra **${String(c.macdState).toLowerCase()}** (histograma ${nf(c.macdHist, 4)}).`
    : '';
  const emaLine = c.ema20 && c.ema50
    ? `EMA 20 en ${priceText(c.ema20)} y EMA 50 en ${priceText(c.ema50)}${c.ema200 ? `; EMA 200 en ${priceText(c.ema200)}` : ''}.`
    : '';
  const levelsBlock =
    `- **Soportes:** ${support.length ? support.map((n) => priceText(n)).join(' · ') : priceText(s1) + ' · ' + priceText(s2)}\n` +
    `- **Resistencias:** ${resistance.length ? resistance.map((n) => priceText(n)).join(' · ') : priceText(r1) + ' · ' + priceText(r2)}`;
  const disclaimer = '\n\n*Análisis técnico automatizado. No es asesoramiento financiero.*';

  if (has(['hola', 'buenas', 'ayuda', 'que puedes', 'quien eres', 'como funcionas'])) {
    return (
      `Soy **Pulse AI**, el asistente de análisis integrado en Pulso. Trabajo con las velas, indicadores y noticias reales de **${name} (${sym})** en ${tf}.\n\n` +
      `Puedo ayudarte con:\n` +
      `- **Análisis técnico:** tendencia, momento, volumen y voltaje de señales.\n` +
      `- **Niveles clave:** soportes y resistencias calculados con swings reales.\n` +
      `- **Escenarios:** zonas de entrada, invalidación y objetivos según el ATR.\n` +
      `- **Noticias:** titulares recientes del activo y su lectura.\n\n` +
      `Prueba con «Hazme un análisis técnico» o «¿Qué nivel vigilo?».` +
      disclaimer
    );
  }

  if (has(['noticia', 'titular', 'news', 'prensa', 'ultima hora'])) {
    if (!news.length) {
      return `No encontré titulares recientes para **${name} (${sym})** en el feed de Yahoo Finance. Puede ser un activo con poca cobertura o una incidencia temporal del feed.\n\nMientras tanto, mi lectura técnica: ${trendLine.charAt(0).toLowerCase() + trendLine.slice(1)} ${rsiLine}` + disclaimer;
    }
    const bullets = news
      .slice(0, 5)
      .map((item, index) => `${index + 1}. **${item.title}** — *${item.source}*`)
      .join('\n');
    return (
      `Estos son los titulares más recientes de **${name} (${sym})**:\n\n${bullets}\n\n` +
      `**Lectura de Pulse:** las noticias no cambian por sí solas la estructura técnica. Con el precio en ${priceText(price)} (${pctText(change)} en la sesión), mi sesgo sigue siendo **${bias}**. Vigila si algún titular coincide con una ruptura de ${priceText(r1)} o una pérdida de ${priceText(s1)}; ahí es donde el mercado suele confirmar la narrativa.` +
      disclaimer
    );
  }

  if (has(['nivel', 'soporte', 'resistencia', 'techo', 'suelo', 'zona'])) {
    return (
      `### Niveles clave de ${name} (${sym}) · ${tf}\n\n` +
      `Precio actual: **${priceText(price)}** (${pctText(change)}).\n\n${levelsBlock}\n\n` +
      `**Cómo leerlos:**\n` +
      `- Una **ruptura con cierre** sobre ${priceText(r1)} y volumen creciente abriría el camino hacia ${priceText(r2)}.\n` +
      `- Una **pérdida de ${priceText(s1)}** debilitaría el sesgo actual y pondría en foco ${priceText(s2)}.\n` +
      `- El ATR(14) es ${priceText(atr)} (${nf(atrPct, 2)} % del precio). Usa esa distancia para calibrar stops y no colocar niveles demasiado cerca del ruido.` +
      disclaimer
    );
  }

  if (has(['comprar', 'compra', 'compro', 'conviene', 'vender', 'venta', 'vendo', 'entrar', 'entro', 'entrada', 'largo', 'corto', 'operar', 'operativa', 'trade', 'senal', 'señal', 'invertir', 'posicion', 'posición'])) {
    /* Si el contexto trae la señal estructurada de la regla Pulso AI, se respeta. */
    const rule = c.signal && typeof c.signal === 'object' ? c.signal : null;
    const ruleReasons = Array.isArray(rule?.reasons)
      ? rule.reasons.filter((item) => typeof item === 'string' && item.trim()).slice(0, 3)
      : [];
    if (rule && rule.signal === 'ESPERAR') {
      return (
        `### Señal Pulso AI: ESPERAR · ${name} (${sym}) en ${tf}\n\n` +
        `La regla técnica de tu extensión pulso-ai no encuentra una ventaja clara ahora (confianza ${rule.confidence ?? '—'} %, horizonte ${rule.horizon || tf}). ${rule.summary || ''}\n\n` +
        (ruleReasons.length ? ruleReasons.map((item) => `- ${item}`).join('\n') + '\n\n' : '') +
        `**Disparadores a vigilar:**\n` +
        `- **Alcista:** cierre sobre ${priceText(r1)} con volumen superior a 1,2x la media de 20 velas.\n` +
        `- **Bajista:** cierre bajo ${priceText(s1)} con volumen creciente.\n` +
        `- **Riesgo:** ATR(14) de ${priceText(atr)} (${nf(atrPct, 2)} % del precio).\n\n` +
        `Sesgo técnico de la app: **${bias}** (score ${c.score ?? 50}/100). No es una orden ni asesoramiento personalizado.` +
        disclaimer
      );
    }
    if (rule && (rule.signal === 'COMPRAR' || rule.signal === 'VENDER') && rule.plan) {
      const p = rule.plan;
      const long = rule.signal === 'COMPRAR';
      return (
        `### Señal Pulso AI: ${rule.signal} · ${name} (${sym}) en ${tf}\n\n` +
        `${rule.summary || ''}\n\n` +
        `- **Entrada:** ${priceText(p.entry)}\n` +
        `- **Objetivo:** ${priceText(p.target)}\n` +
        `- **Stop:** ${priceText(p.stopLoss)}\n` +
        (p.riskReward != null ? `- **R:B:** 1:${nf(p.riskReward, 2)}\n` : '') +
        `- **Confianza:** ${rule.confidence ?? '—'} % · horizonte ${rule.horizon || tf}\n\n` +
        (ruleReasons.length ? ruleReasons.map((item) => `- ${item}`).join('\n') + '\n\n' : '') +
        `Un cierre ${long ? 'bajo' : 'sobre'} ${priceText(p.stopLoss)} invalidaría el escenario. Define el tamaño de posición según el riesgo que estés dispuesto a perder.` +
        disclaimer
      );
    }
    const isLong = bias === 'Alcista';
    const isShort = bias === 'Bajista';
    const entryLow = isLong ? Math.min(price, Math.max(s1, price - atr * 0.5)) : Math.min(price, price + atr * 0.25);
    const entryHigh = isLong ? Math.max(price, Math.min(r1, price - atr * 0.1)) : Math.max(price, s1);
    const stop = isLong ? Math.min(s1 - atr * 0.6, price - atr * 1.5) : Math.max(r1 + atr * 0.6, price + atr * 1.5);
    const target1 = isLong ? Math.max(r1, price + atr * 1.6) : Math.min(s1, price - atr * 1.6);
    const target2 = isLong ? Math.max(r2, price + atr * 3) : Math.min(s2, price - atr * 3);
    const planTitle = isLong
      ? '### Escenario alcista (largo)'
      : isShort
        ? '### Escenario bajista (corto)'
        : '### Sin ventaja clara: esperar confirmación';
    let planBody;
    if (isLong) {
      planBody =
        `- **Zona de entrada a vigilar:** ${priceText(Math.min(entryLow, entryHigh))} – ${priceText(Math.max(entryLow, entryHigh))}. Mejor si el precio llega con volumen decreciente en el retroceso.\n` +
        `- **Invalidación (stop técnico):** bajo ${priceText(stop)}. Si lo pierde con cierre, el escenario alcista pierde sentido.\n` +
        `- **Objetivos:** ${priceText(target1)} (T1) y ${priceText(target2)} (T2). Ratio riesgo/beneficio aproximado hasta T2: ${nf(Math.abs(target2 - price) / Math.max(Math.abs(price - stop), 1e-9), 2)}.\n` +
        `- **Confirmación:** cierre sobre ${priceText(r1)} con volumen por encima de la media.`;
    } else if (isShort) {
      planBody =
        `- **Zona de entrada a vigilar:** ${priceText(Math.min(entryLow, entryHigh))} – ${priceText(Math.max(entryLow, entryHigh))}. Preferible en un rebote débil hacia la EMA 20.\n` +
        `- **Invalidación (stop técnico):** sobre ${priceText(stop)}. Un cierre por encima cancelaría la presión vendedora.\n` +
        `- **Objetivos:** ${priceText(target1)} (T1) y ${priceText(target2)} (T2). Ratio riesgo/beneficio aproximado hasta T2: ${nf(Math.abs(price - target2) / Math.max(Math.abs(stop - price), 1e-9), 2)}.\n` +
        `- **Confirmación:** pérdida de ${priceText(s1)} con volumen creciente.`;
    } else {
      planBody =
        `El score técnico es **${c.score ?? 50}/100** y las medias están entrelazadas. No hay una ventaja estadística clara para abrir una posición ahora.\n\n` +
        `- **Disparador alcista:** cierre sobre ${priceText(r1)} con volumen > 1,2x la media.\n` +
        `- **Disparador bajista:** cierre bajo ${priceText(s1)} con volumen creciente.\n` +
        `- **Referencia de riesgo:** ATR(14) de ${priceText(atr)} (${nf(atrPct, 2)} %).`;
    }
    return (
      `${planTitle} · ${name} (${sym}) en ${tf}\n\n` +
      `Sesgo técnico: **${bias}** (score ${c.score ?? 50}/100). Precio ${priceText(price)}, variación ${pctText(change)}.\n\n${planBody}\n\n` +
      `**Qué me haría cambiar de opinión:** ${isLong ? `un cierre bajo ${priceText(stop)} o un RSI que pierda 45 con precio bajo la EMA 20.` : isShort ? `un cierre sobre ${priceText(stop)} o un RSI que recupere 55 con precio sobre la EMA 20.` : `una ruptura con volumen de ${priceText(r1)} o ${priceText(s1)}.`}\n\n` +
      `Esto es un plan técnico condicional, no una recomendación personalizada. Define el tamaño de posición por el riesgo que estás dispuesto a perder.` +
      disclaimer
    );
  }

  if (has(['riesgo', 'volatilidad', 'atr', 'volatil', 'peligro'])) {
    const volTone = atrPct >= 4 ? 'muy alta' : atrPct >= 2 ? 'alta' : atrPct >= 0.8 ? 'moderada' : 'baja';
    return (
      `### Riesgo y volatilidad · ${name} (${sym}) en ${tf}\n\n` +
      `- **ATR(14):** ${priceText(atr)}, equivalente a **${nf(atrPct, 2)} %** del precio. Volatilidad **${volTone}** para esta temporalidad.\n` +
      `- **Rango del periodo:** mínimo ${priceText(c.lowPeriod)} y máximo ${priceText(c.highPeriod)}. El precio está en la zona ${nf((Number(c.rangePosition) || 0.5) * 100, 0)} % de ese rango.\n` +
      `- **Volumen relativo:** ${nf(c.volumeRatio ?? 1, 2)}x frente a la media de 20 velas. ${(c.volumeRatio ?? 1) > 1.3 ? 'Hay participación superior a la normal.' : (c.volumeRatio ?? 1) < 0.7 ? 'La participación es baja y las rupturas son menos fiables.' : 'La participación es normal.'}\n` +
      `- **Volatilidad de rango (Bollinger):** ${c.bbState ? `el precio está en la ${String(c.bbState).toLowerCase()} de las bandas.` : 'sin datos suficientes.'}\n\n` +
      `**Implicación práctica:** un stop más cerca de ${priceText(Math.max(atr * 1.5, price * 0.005))} tiende a ser barrido por ruido normal. Con esta volatilidad, reduce tamaño si tu stop es amplio y evita operar rupturas sin volumen.` +
      disclaimer
    );
  }

  if (has(['tendencia', 'momentum', 'impulso', 'fuerza'])) {
    return (
      `### Tendencia e impulso · ${name} (${sym}) en ${tf}\n\n${trendLine}\n\n` +
      `- **Score técnico:** ${c.score ?? 50}/100 → ${c.rating || bias}.\n` +
      `- **Medias móviles:** ${emaLine || 'sin datos suficientes para medias largas.'}\n` +
      `- **RSI(14):** ${Number.isFinite(rsi) ? nf(rsi, 1) : '—'}. ${rsiLine.replace(/^El RSI\(14\) está en [^,]+, /, '')}\n` +
      `- ${macdLine || 'MACD sin datos suficientes.'}\n` +
      `- **Volumen relativo:** ${nf(c.volumeRatio ?? 1, 2)}x.\n\n` +
      `**Conclusión:** el sesgo de corto plazo es **${bias}**. La tendencia se confirma mientras el precio respete ${priceText(bias === 'Bajista' ? r1 : s1)}; una ruptura de ${priceText(bias === 'Bajista' ? s1 : r1)} pondría a prueba la estructura.` +
      disclaimer
    );
  }

  if (has(['rsi', 'macd', 'indicador', 'bollinger', 'estocastico', 'estocástico', 'media movil', 'media móvil', 'ema', 'sma'])) {
    return (
      `### Lectura de indicadores · ${name} (${sym}) en ${tf}\n\n` +
      `- **RSI(14):** ${Number.isFinite(rsi) ? nf(rsi, 1) : '—'}. ${rsiLine.replace(/^El RSI\(14\) está en [^,]+, /, '')}\n` +
      `- **MACD:** ${macdLine || 'sin datos suficientes.'}\n` +
      `- **Medias móviles:** ${emaLine || 'sin datos suficientes.'}\n` +
      `- **Bandas de Bollinger (20, 2):** ${c.bbState ? `el precio está en la ${String(c.bbState).toLowerCase()} de las bandas (${priceText(c.bbLower)} – ${priceText(c.bbUpper)}).` : 'sin datos suficientes.'}\n` +
      `- **Estocástico (14, 3):** K ${c.stochK != null ? nf(c.stochK, 1) : '—'} / D ${c.stochD != null ? nf(c.stochD, 1) : '—'}.\n\n` +
      `**Lo importante:** ningún indicador manda solo. La lectura conjunta da un sesgo **${bias}** con score ${c.score ?? 50}/100. Busca alineación entre precio, RSI y volumen antes de dar por buena una señal.` +
      disclaimer
    );
  }

  if (has(['volumen', 'volumenes', 'volúmenes'])) {
    const vr = Number(c.volumeRatio ?? 1);
    return (
      `### Volumen · ${name} (${sym}) en ${tf}\n\n` +
      `El volumen de la última vela es **${nf(vr, 2)}x** la media de las 20 anteriores.\n\n` +
      `- ${vr > 1.5 ? 'Participación muy por encima de lo normal: los movimientos tienen más respaldo.' : vr > 1.1 ? 'Participación ligeramente superior a la media.' : vr < 0.75 ? 'Volumen bajo: los movimientos y rupturas son menos fiables.' : 'Volumen en línea con la media reciente.'}\n` +
      `- **Precio y volumen:** el activo ${change >= 0 ? 'sube' : 'cae'} ${pctText(change)} en la sesión. ${(change >= 0 && vr > 1.1) || (change < 0 && vr > 1.1) ? 'La combinación de precio y volumen sugiere convicción.' : 'Sin exceso de participación, la señal necesita confirmación.'}\n` +
      `- **Nivel a vigilar:** una ruptura de ${priceText(r1)} con volumen > 1,3x daría más peso al escenario alcista; perder ${priceText(s1)} con volumen alto reforzaría el bajista.` +
      disclaimer
    );
  }

  if (has(['resumen', 'brief', 'mercado', 'panorama']) && !has(['tecnico', 'analiza', 'analisis', 'analízame'])) {
    return (
      `### Pulso del activo · ${name} (${sym}) · ${tf}\n\n` +
      `**${priceText(price)}** (${pctText(change)}) · Sesgo **${bias}** · Score **${c.score ?? 50}/100**\n\n` +
      `${trendLine}\n\n` +
      `- ${rsiLine}\n` +
      `- ${macdLine || 'MACD sin datos suficientes.'}\n` +
      `- Volumen relativo: ${nf(c.volumeRatio ?? 1, 2)}x · ATR(14): ${nf(atrPct, 2)} %.\n\n` +
      `${levelsBlock}\n\n` +
      `**Escenario base:** mientras el precio se mantenga ${bias === 'Bajista' ? `bajo ${priceText(r1)}` : `sobre ${priceText(s1)}`}, el sesgo **${bias.toLowerCase()}** sigue vigente. La confirmación llegaría con una ruptura de ${priceText(bias === 'Bajista' ? s1 : r1)} acompañada de volumen.` +
      disclaimer
    );
  }

  // Default: full technical analysis
  const signals = Array.isArray(c.signals) && c.signals.length
    ? c.signals.map((s) => `- ${s}`).join('\n')
    : `- ${rsiLine}\n- ${macdLine || 'MACD sin datos suficientes.'}`;
  return (
    `### Análisis técnico · ${name} (${sym}) · ${tf}\n\n` +
    `**Precio:** ${priceText(price)} ${c.currency || ''} · **Sesión:** ${pctText(change)} · **Sesgo:** ${bias} · **Score:** ${c.score ?? 50}/100 (${c.rating || 'Neutral'})\n\n` +
    `**1. Estructura y tendencia**\n${trendLine} ${emaLine}\n\n` +
    `**2. Momento y señales**\n${signals}\n\n` +
    `**3. Niveles clave**\n${levelsBlock}\n\n` +
    `**4. Escenario operativo**\n` +
    `- **Sesgo base (${bias.toLowerCase()}):** ${bias === 'Alcista' ? `continuación mientras el precio cierre sobre ${priceText(s1)}; siguiente objetivo ${priceText(r1)} y luego ${priceText(r2)}.` : bias === 'Bajista' ? `continuación mientras el precio cierre bajo ${priceText(r1)}; siguientes zonas ${priceText(s1)} y ${priceText(s2)}.` : `rango entre ${priceText(s1)} y ${priceText(r1)}; esperar ruptura con volumen.`}\n` +
    `- **Invalidación:** ${bias === 'Alcista' ? `cierre bajo ${priceText(s1)}` : bias === 'Bajista' ? `cierre sobre ${priceText(r1)}` : `cierre fuera del rango ${priceText(s1)} – ${priceText(r1)}`}.\n` +
    `- **Riesgo:** ATR(14) ${priceText(atr)} (${nf(atrPct, 2)} %). Un stop razonable debe respetar al menos ese ruido.\n\n` +
    `**En una frase:** ${c.summary || `${name} muestra un sesgo ${bias.toLowerCase()} en ${tf}; la confirmación depende de ${priceText(bias === 'Bajista' ? s1 : r1)} con volumen.`}` +
    disclaimer
  );
}

function pulseUserPrompt(context, news) {
  const lines = [];
  if (news?.length) {
    lines.push('Titulares recientes:');
    for (const item of news.slice(0, 6)) lines.push(`- ${item.title} (${item.source})`);
  }
  lines.push('Contexto técnico calculado (JSON):');
  lines.push(JSON.stringify(context || {}));
  return lines.join('\n');
}

const CHAT_SYSTEM_PROMPT =
  'Eres Pulse AI, el asistente de análisis de mercados integrado en la app Pulso. ' +
  'Responde siempre en español, en markdown claro y conciso (máximo 320 palabras). ' +
  'Usa exclusivamente los datos del contexto técnico y los titulares proporcionados; si faltan datos, dilo. ' +
  'Explica tendencia, momento, niveles clave y un escenario condicional con invalidación. ' +
  'Si el contexto incluye "signal" (señal estructurada de la regla técnica de Pulso AI: COMPRAR, VENDER o ESPERAR, con confianza y plan), ' +
  'respétala: si tu lectura la contradice, explica por qué y limita la confianza al 60 %. ' +
  'No prometas rentabilidad ni des consejos de inversión personalizados. Incluye una línea final de descargo. ' +
  'No inventes precios, noticias ni indicadores.';

function marketProfile(data) {
  return data?.category === 'crypto' ? 'crypto' : 'equity';
}

async function higherSignalContext(symbol, timeframe) {
  const htf = HIGHER_SIGNAL_TF[timeframe];
  if (!htf) return null;
  try {
    const data = await getMarketData(symbol, htf);
    const closed = dropOpenCandle(data.candles, htf);
    if (closed.length < 60) return null;
    const last = closed[closed.length - 1];
    const ind = analyzeSignalIndicators(closed, last.close);
    if (ind.trend === 'Sin datos') return null;
    return { tf: htf, trend: ind.trend, rsi14: ind.rsi14, adx14: ind.adx14 };
  } catch {
    return null;
  }
}

/** Señal estructurada de Pulso AI: regla técnica + proveedor externo opcional + plan. */
async function computeSignal(symbol, timeframe) {
  const tf = TIMEFRAMES.includes(timeframe) ? timeframe : '1h';
  const data = await getMarketData(symbol, tf);
  const profile = marketProfile(data);
  const price = Number(data.quote?.price) || data.candles[data.candles.length - 1]?.close || 0;
  const closed = dropOpenCandle(data.candles, tf);
  const ind = analyzeSignalIndicators(closed.length ? closed : data.candles, price);
  const higher = await higherSignalContext(symbol, tf);
  const vote = technicalVoteFor(ind, higher, { profile, timeframe: tf, price });
  const snapshot = buildSignalSnapshot({ data, timeframe: tf, price, ind, higher, vote });
  const local = buildLocalSignal({ data, timeframe: tf, price, ind, higher, vote, profile });
  const provider = configuredProvider();
  const outcome = await pulseSignal({ provider, snapshot, timeframe: tf, local });
  return {
    ...outcome.analysis,
    symbol: data.symbol,
    name: data.name,
    timeframe: tf,
    price,
    profile,
    vote,
    higher: higher ? { tf: higher.tf, trend: higher.trend, rsi: higher.rsi14, adx: higher.adx14 } : null,
    provider: { kind: outcome.source, model: outcome.model },
    source: outcome.source,
    model: outcome.model,
    notice: outcome.notice,
    analyzedAt: Date.now(),
    snapshot,
  };
}

/* ------------------------------------------------------------------ */
/* Express app                                                         */
/* ------------------------------------------------------------------ */

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '300kb' }));

app.get('/api/health', (req, res) => {
  const provider = configuredProvider();
  res.json({
    ok: true,
    ai: provider ? provider.kind : 'local',
    model: provider?.model || null,
    time: Date.now(),
  });
});

app.get('/api/candles', async (req, res) => {
  const symbol = String(req.query.symbol || 'BTCUSDT').trim();
  const timeframe = String(req.query.timeframe || '1h').trim();
  const fresh = req.query.fresh === '1' || req.query.fresh === 'true';
  if (!symbol) return res.status(400).json({ error: 'Falta el símbolo' });
  try {
    const data = await getMarketData(symbol, timeframe, { fresh });
    res.json(data);
  } catch (error) {
    res.status(502).json({ error: error?.message || `No se pudieron cargar los datos de ${symbol}` });
  }
});

app.get('/api/quotes', async (req, res) => {
  const symbols = String(req.query.symbols || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!symbols.length) return res.json({ quotes: [] });
  try {
    const quotes = await getQuotes(symbols);
    res.json({ quotes });
  } catch (error) {
    res.status(502).json({ error: error?.message || 'No se pudieron cargar las cotizaciones' });
  }
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const popularOrder = [
    'BTCUSDT', 'AAPL', 'NVDA', 'ETHUSDT', 'TSLA', 'EURUSD=X', '^GSPC', 'GC=F',
    'MSFT', 'SOLUSDT', 'SPY', '^NDX', 'AMZN', 'META', 'GOOGL', 'XRPUSDT', 'QQQ', 'CL=F',
  ];
  const localToResult = (item) => ({
    symbol: item.symbol,
    name: item.name,
    exchange: item.exchange,
    category: item.category,
    currency: item.currency,
  });
  if (!q) {
    const popular = popularOrder
      .map((symbol) => BY_SYMBOL.get(symbol))
      .filter(Boolean)
      .map(localToResult);
    return res.json({ results: popular });
  }
  const needle = normalizeText(q);
  const local = CATALOG.filter((item) => {
    const haystack = normalizeText(`${item.symbol} ${item.name} ${displaySpec(item.symbol)}`);
    return haystack.includes(needle);
  })
    .slice(0, 12)
    .map(localToResult);

  let remote = [];
  try {
    remote = await withCache(`search:${needle}`, 300000, async () => {
      const url =
        'https://query1.finance.yahoo.com/v1/finance/search?q=' +
        encodeURIComponent(q) +
        '&quotesCount=14&newsCount=0&enableFuzzyQuery=false&quotesQueryId=tss_match_phrase_query';
      const data = await fetchJson(url, { headers: YF_HEADERS }, 7000);
      const allowed = new Set(['EQUITY', 'ETF', 'INDEX', 'CURRENCY', 'FUTURE', 'CRYPTOCURRENCY', 'COMMODITY']);
      return (data?.quotes || [])
        .filter((entry) => {
          if (!entry.symbol) return false;
          if (!allowed.has(String(entry.quoteType || '').toUpperCase())) return false;
          // Keep only catalog futures: Yahoo returns many noisy single-stock futures.
          if (/=F$/i.test(entry.symbol) && !BY_SYMBOL.has(entry.symbol)) return false;
          return true;
        })
        .map((entry) => ({
          symbol: entry.symbol,
          name: entry.longname || entry.shortname || entry.symbol,
          exchange: entry.exchDisp || entry.exchange || 'Yahoo',
          category: inferCategory(entry.symbol, entry.quoteType),
          currency: '',
        }));
    });
  } catch {
    remote = [];
  }
  const seen = new Set(local.map((r) => r.symbol));
  const merged = [...local];
  for (const item of remote) {
    if (seen.has(item.symbol)) continue;
    seen.add(item.symbol);
    merged.push(item);
  }
  res.json({ results: merged.slice(0, 26) });
});

app.get('/api/news', async (req, res) => {
  const symbol = String(req.query.symbol || 'MARKET').trim();
  const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 18));
  try {
    const items = await getNews(symbol, limit);
    res.json({ symbol, items });
  } catch (error) {
    res.status(502).json({ error: error?.message || 'No se pudieron cargar las noticias', items: [] });
  }
});

app.get('/api/screener', async (req, res) => {
  try {
    const rows = await getScreener();
    res.json({ rows, updatedAt: Date.now() });
  } catch (error) {
    res.status(502).json({ error: error?.message || 'No se pudo calcular el screener', rows: [] });
  }
});

app.get('/api/ideas', async (req, res) => {
  try {
    const ideas = await getIdeas();
    res.json({ ideas, updatedAt: Date.now() });
  } catch (error) {
    res.status(502).json({ error: error?.message || 'No se pudieron generar ideas', ideas: [] });
  }
});

app.post('/api/pulse', async (req, res) => {
  try {
    const { question = '', context = {}, history = [], symbol = context?.symbol || 'MARKET' } = req.body || {};
    const normalized = normalizeText(question);
    const provider = configuredProvider();
    const wantsNews = /noticia|titular|news|prensa|ultima hora|mercado/.test(normalized) || Boolean(provider);
    let news = [];
    if (wantsNews) {
      try {
        news = await getNews(symbol, 6);
      } catch {
        news = [];
      }
    }
    let answer = null;
    let source = 'local';
    let model = null;
    let notice = null;

    if (provider) {
      try {
        const out = await callChatProvider(provider, {
          system: CHAT_SYSTEM_PROMPT,
          user: `${pulseUserPrompt(context, news)}\n\nPregunta del usuario: ${question || 'Haz un análisis técnico completo.'}`,
          history,
        });
        if (out?.text) {
          answer = out.text;
          source = provider.kind;
          model = out.model;
        }
      } catch {
        notice = 'No se pudo conectar con el modelo externo. Respondió el motor local de Pulse AI.';
      }
    }
    if (!answer) {
      answer = buildLocalPulse({ question, context, news });
      source = 'local';
      model = null;
    }
    res.json({ answer, source, model, notice });
  } catch (error) {
    res.status(500).json({ error: error?.message || 'Pulse AI no pudo responder' });
  }
});

app.post('/api/signal', async (req, res) => {
  try {
    const symbol = String(req.body?.symbol || '').trim();
    const timeframe = String(req.body?.timeframe || '1h').trim();
    if (!symbol) return res.status(400).json({ error: 'Falta el símbolo' });
    const signal = await computeSignal(symbol, timeframe);
    res.json(signal);
  } catch (error) {
    res.status(502).json({ error: error?.message || 'No se pudo calcular la señal de Pulso AI' });
  }
});

app.get('/api/backtest', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || '').trim();
    const timeframe = String(req.query.timeframe || '1h').trim();
    if (!symbol) return res.status(400).json({ error: 'Falta el símbolo' });
    if (!SIGNAL_TIMEFRAMES.includes(timeframe)) {
      return res.status(400).json({ error: 'El backtest de la regla Pulso AI está disponible para 15m, 1h, 4h y 1D.' });
    }
    const higherTf = HIGHER_SIGNAL_TF[timeframe];
    const [data, higherData] = await Promise.all([
      getMarketData(symbol, timeframe),
      getMarketData(symbol, higherTf).catch(() => null),
    ]);
    const closed = dropOpenCandle(data.candles, timeframe);
    const higherClosed = higherData ? dropOpenCandle(higherData.candles, higherTf) : [];
    if (closed.length < 230) {
      return res.status(422).json({
        error: `${data.source} solo devolvió ${closed.length} velas cerradas para ${data.symbol}. Prueba otra temporalidad.`,
      });
    }
    const profile = marketProfile(data);
    const metrics = evaluateBacktest(closed, { timeframe, higherCandles: higherClosed, profile });
    res.json({
      ...metrics,
      symbol: data.symbol,
      name: data.name,
      timeframe,
      profile,
      higherTimeframe: higherTf,
      horizonLabel: EVAL_HORIZONS[timeframe]?.label || null,
      candlesTotal: closed.length,
      higherCandles: higherClosed.length,
      source: data.source,
      updatedAt: Date.now(),
    });
  } catch (error) {
    res.status(502).json({ error: error?.message || 'No se pudo ejecutar el backtest' });
  }
});

function validPendingSignal(record) {
  return (
    Boolean(record) &&
    typeof record === 'object' &&
    typeof record.id === 'string' &&
    typeof record.symbol === 'string' &&
    TIMEFRAMES.includes(record.timeframe) &&
    (record.signal === 'COMPRAR' || record.signal === 'VENDER') &&
    Number(record.entryPrice) > 0 &&
    Number.isFinite(Number(record.dueAt)) &&
    Number.isFinite(Number(record.createdAt)) &&
    record.status === 'pendiente'
  );
}

app.post('/api/signals/resolve', async (req, res) => {
  try {
    const now = Date.now();
    const input = Array.isArray(req.body?.records) ? req.body.records : [];
    const records = input.map((item) => (item && typeof item === 'object' ? { ...item } : item)).slice(0, 200);
    let checks = 0;
    for (const record of records) {
      if (!validPendingSignal(record)) continue;
      if (now < Number(record.dueAt)) continue;
      if (checks >= 12) break;
      checks += 1;
      try {
        const data = await getMarketData(record.symbol, record.timeframe);
        const tfMs = TF_MS[record.timeframe] || 0;
        const target = data.candles.find((candle) => candle.time * 1000 + tfMs >= Number(record.dueAt) && candle.close > 0);
        if (!target) continue;
        const entry = Number(record.entryPrice);
        const exit = Number(target.close);
        const win = record.signal === 'COMPRAR' ? exit > entry : exit < entry;
        record.exitPrice = exit;
        record.resolvedAt = target.time * 1000 + tfMs;
        record.changePct = Math.round(((exit - entry) / entry) * 10000) / 100;
        record.status = win ? 'acierto' : 'fallo';
      } catch {
        /* Errores de red: la señal sigue pendiente para el próximo intento. */
      }
    }
    res.json({ records, resolvedAt: now });
  } catch (error) {
    res.status(500).json({ error: error?.message || 'No se pudieron resolver las señales' });
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      res.sendFile(path.join(DIST, 'index.html'));
      return;
    }
    next();
  });
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  res.status(500).json({ error: error?.message || 'Error interno' });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[pulso] API lista en http://127.0.0.1:${PORT}`);
  const providerInfo = configuredProvider();
  console.log(
    `[pulso] Pulse AI: ${providerInfo ? `${AI_LABELS[providerInfo.kind] || providerInfo.kind} (${providerInfo.model})` : 'motor local'}`,
  );
});
