/**
 * Motor de Pulso AI — adaptado de github.com/flufyy-ao-909/pulso-ai (src/indicators.js,
 * src/accuracy.js, src/market.js y src/ai.js). Incluye la regla técnica determinista
 * (perfil cripto y perfil acciones/fondos/índices), el snapshot compacto, el prompt de
 * señal JSON, los proveedores de IA (Gemini, Groq, OpenRouter y BytePlus), el plan
 * operativo y el backtest histórico de aciertos.
 */

export const SIGNAL_TIMEFRAMES = ['15m', '1h', '4h', '1D'];
export const HIGHER_SIGNAL_TF = {
  '1m': '5m',
  '5m': '15m',
  '15m': '1h',
  '30m': '1h',
  '1h': '4h',
  '4h': '1D',
  '1D': '1W',
};
export const TF_MS = {
  '1m': 60 * 1000,
  '5m': 5 * 60 * 1000,
  '15m': 15 * 60 * 1000,
  '30m': 30 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '4h': 4 * 60 * 60 * 1000,
  '1D': 24 * 60 * 60 * 1000,
  '1W': 7 * 24 * 60 * 60 * 1000,
  '1M': 30 * 24 * 60 * 60 * 1000,
};
export const EVAL_HORIZONS = {
  '15m': { candles: 16, label: '4 horas' },
  '1h': { candles: 24, label: '1 día' },
  '4h': { candles: 12, label: '2 días' },
  '1D': { candles: 7, label: '7 días' },
};
export const SIGNAL_HORIZONS = {
  '15m': 'Intradía (unas horas)',
  '1h': '1 a 3 días',
  '4h': '3 a 10 días',
  '1D': '2 a 6 semanas',
  '1W': 'Semanas',
  '1M': 'Meses',
};

export const AI_LABELS = {
  local: 'Motor local',
  gemini: 'Google Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  byteplus: 'BytePlus ModelArk',
};

export const SIGNAL_SYSTEM_PROMPT = `Analista técnico de Pulso AI. Señal probabilística, no garantía. Responde SOLO con JSON válido, sin markdown:
{"senal":"COMPRAR|VENDER|ESPERAR","confianza":0,"resumen":"","motivos":[],"plan":{"entrada":0,"objetivo":0,"stop_loss":0},"horizonte":"","riesgos":[]}
Confianza 1-99 calibrada, nunca 100 (mixta o contra "voto": máx. 60). Resumen 1 frase, motivos 2-3 breves con cifras, 1 riesgo, horizonte y textos en español.
Plan: COMPRAR stop<entrada<objetivo; VENDER al revés; ESPERAR ceros. Entrada cerca de precio; stop/objetivo según ATR, soporte y resistencia; R:B>=1,5; si no, ESPERAR o ceros.
Snapshot: % sobre precio; rsi/adx(14); emaXX_pct distancia a EMA; macd_hist_pct histograma/precio; mayor={tf,tendencia,rsi,adx} de la temporalidad mayor; var24h; vol_ratio volumen/media20.
"voto": regla determinista. Cripto y 15m: EMA 20/50/200 estricta, ADX>=30, retroceso>=0,25 ATR desde EMA20 y mayor alineada con RSI<=70 (compra) o >=30 (venta). Acciones, fondos e índices (ADX>=30 y mayor disponible): compras selectivas con EMA 20>50>200 alcista, retroceso>=1 ATR y cierre en mitad alta (1d: tendencia semanal alcista, ADX semanal>=30 y RSI semanal<=70; 4h: cierre alcista, tendencia diaria alcista, ADX diario>=25 y RSI diario<=70); en 1h compra con retroceso>=0,25 ATR, ADX que sube >6 en 5 velas, tendencia 4h alcista, ADX 4h>=25 y RSI 4h<=70; 4h/1h sin ventas; en 1d venta con RSI(14)>=70 bajo EMA200. Contradicción: explica y máx. 60. Si mayor=null, prudencia. Solo snapshot, sin noticias ni asesoría; no agregues claves.`;

const OPENROUTER_FALLBACK_MODELS = [
  'openrouter/free',
  'nvidia/nemotron-3.5-super-vl:free',
  'google/gemma-4-31b-it:free',
];

/* ------------------------------------------------------------------ */
/* Proveedores                                                         */
/* ------------------------------------------------------------------ */

export function configuredProvider() {
  if (process.env.GEMINI_API_KEY) {
    return { kind: 'gemini', model: process.env.GEMINI_MODEL || 'gemini-flash-latest' };
  }
  if (process.env.GROQ_API_KEY) {
    return { kind: 'groq', model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b' };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return { kind: 'openrouter', model: process.env.OPENROUTER_MODEL || 'openrouter/free' };
  }
  if (process.env.ARK_API_KEY && process.env.ARK_MODEL) {
    return { kind: 'byteplus', model: process.env.ARK_MODEL };
  }
  return null;
}

async function callOpenAICompatible({ baseUrl, apiKey, model, messages, json, maxTokens, temperature, extraHeaders = {} }) {
  const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout(35000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status} ${text.slice(0, 120)}`);
  }
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  return typeof content === 'string' && content.trim() ? content.trim() : null;
}

async function callGemini({ apiKey, model, system, user, json, maxTokens }) {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent` +
    `?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: maxTokens,
        ...(json ? { responseMimeType: 'application/json' } : {}),
      },
    }),
    signal: AbortSignal.timeout(35000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Gemini HTTP ${response.status} ${text.slice(0, 120)}`);
  }
  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  const content = Array.isArray(parts) ? parts.map((part) => part?.text || '').join('') : '';
  return content.trim() || null;
}

function providerBase(provider) {
  switch (provider.kind) {
    case 'groq':
      return {
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: process.env.GROQ_API_KEY,
        extraHeaders: {},
      };
    case 'openrouter':
      return {
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: process.env.OPENROUTER_API_KEY,
        extraHeaders: { 'HTTP-Referer': 'https://pulso.local', 'X-Title': 'Pulso' },
      };
    case 'byteplus':
      return {
        baseUrl: (process.env.ARK_BASE_URL || 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/+$/, ''),
        apiKey: process.env.ARK_API_KEY,
        extraHeaders: {},
      };
    default:
      return null;
  }
}

function providerModels(provider) {
  if (provider.kind === 'openrouter') {
    return Array.from(new Set([provider.model, ...OPENROUTER_FALLBACK_MODELS].filter(Boolean)));
  }
  return [provider.model];
}

/** Llamada de texto/JSON a un proveedor OpenAI-compatible o Gemini. */
export async function callProviderText({ provider, system, user, json = false, maxTokens = 900 }) {
  if (provider.kind === 'gemini') {
    const text = await callGemini({
      apiKey: process.env.GEMINI_API_KEY,
      model: provider.model,
      system,
      user,
      json,
      maxTokens,
    });
    if (!text) throw new Error('Gemini devolvió una respuesta vacía');
    return { text, model: provider.model };
  }
  const base = providerBase(provider);
  if (!base || !base.apiKey) throw new Error(`Proveedor ${provider.kind} sin configurar`);
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  let lastError = null;
  for (const model of providerModels(provider)) {
    try {
      const text = await callOpenAICompatible({
        ...base,
        model,
        messages,
        json,
        maxTokens,
        temperature: json ? 0.3 : 0.4,
      });
      if (text) return { text, model };
      lastError = new Error(`${model} devolvió una respuesta vacía`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error(`El proveedor ${provider.kind} no respondió`);
}

/** Llamada de chat con historial (se usa en /api/pulse). */
export async function callChatProvider(provider, { system, user, history = [] }) {
  const turns = (Array.isArray(history) ? history : [])
    .filter((item) => (item?.role === 'user' || item?.role === 'assistant') && typeof item.content === 'string')
    .slice(-6)
    .map((item) => ({ role: item.role, content: item.content.slice(0, 2500) }));
  if (provider.kind === 'gemini') {
    const transcript = turns
      .map((turn) => `${turn.role === 'user' ? 'Usuario' : 'Pulse AI'}: ${turn.content}`)
      .join('\n');
    const prompt = transcript ? `Conversación previa:\n${transcript}\n\n${user}` : user;
    const text = await callGemini({
      apiKey: process.env.GEMINI_API_KEY,
      model: provider.model,
      system,
      user: prompt,
      json: false,
      maxTokens: 900,
    });
    if (!text) throw new Error('Gemini devolvió una respuesta vacía');
    return { text, model: provider.model };
  }
  const base = providerBase(provider);
  if (!base || !base.apiKey) throw new Error(`Proveedor ${provider.kind} sin configurar`);
  const messages = [{ role: 'system', content: system }, ...turns, { role: 'user', content: user }];
  let lastError = null;
  for (const model of providerModels(provider)) {
    try {
      const text = await callOpenAICompatible({ ...base, model, messages, json: false, maxTokens: 900, temperature: 0.4 });
      if (text) return { text, model };
      lastError = new Error(`${model} devolvió una respuesta vacía`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error(`El proveedor ${provider.kind} no respondió`);
}

/* ------------------------------------------------------------------ */
/* Indicadores (puerto de src/indicators.js)                           */
/* ------------------------------------------------------------------ */

function roundTo(value, digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function lastFinite(series) {
  for (let i = series.length - 1; i >= 0; i -= 1) {
    if (typeof series[i] === 'number' && Number.isFinite(series[i])) return series[i];
  }
  return null;
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function emaSeries(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Number.isInteger(period) || period < 1 || values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i += 1) seed += values[i];
  out[period - 1] = seed / period;
  for (let i = period; i < values.length; i += 1) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

export function rsiSeries(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = values[i] - values[i - 1];
    if (change > 0) gain += change;
    else loss -= change;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  const rsiFrom = () => {
    if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
    return 100 - 100 / (1 + avgGain / avgLoss);
  };
  out[period] = rsiFrom();
  for (let i = period + 1; i < values.length; i += 1) {
    const change = values[i] - values[i - 1];
    const up = change > 0 ? change : 0;
    const down = change < 0 ? -change : 0;
    avgGain = (avgGain * (period - 1) + up) / period;
    avgLoss = (avgLoss * (period - 1) + down) / period;
    out[i] = rsiFrom();
  }
  return out;
}

export function macdSeries(values, fast = 12, slow = 26, signalPeriod = 9) {
  const empty = new Array(values.length).fill(null);
  if (values.length < slow + signalPeriod - 1) {
    return { macd: [...empty], signal: [...empty], histogram: [...empty] };
  }
  const fastEma = emaSeries(values, fast);
  const slowEma = emaSeries(values, slow);
  const macd = values.map((_, i) =>
    fastEma[i] !== null && slowEma[i] !== null ? fastEma[i] - slowEma[i] : null,
  );
  const firstIndex = slow - 1;
  const compact = macd.slice(firstIndex);
  const compactSignal = emaSeries(compact, signalPeriod);
  const signal = new Array(values.length).fill(null);
  compactSignal.forEach((value, index) => {
    if (value !== null) signal[firstIndex + index] = value;
  });
  const histogram = macd.map((value, i) => (value !== null && signal[i] !== null ? value - signal[i] : null));
  return { macd, signal, histogram };
}

export function atrSeries(candles, period = 14) {
  const n = candles.length;
  const out = new Array(n).fill(null);
  if (n <= period) return out;
  const trueRanges = [0];
  for (let i = 1; i < n; i += 1) {
    trueRanges.push(
      Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close),
      ),
    );
  }
  let value = mean(trueRanges.slice(1, period + 1));
  out[period] = value;
  for (let i = period + 1; i < n; i += 1) {
    value = (value * (period - 1) + trueRanges[i]) / period;
    out[i] = value;
  }
  return out;
}

export function adxSeries(candles, period = 14) {
  const n = candles.length;
  const out = new Array(n).fill(null);
  if (n < 2 * period + 1) return out;
  let trSmooth = 0;
  let plusSmooth = 0;
  let minusSmooth = 0;
  const dxValues = [];
  for (let i = 1; i < n; i += 1) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    const plusDm = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDm = downMove > upMove && downMove > 0 ? downMove : 0;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close),
    );
    if (i <= period) {
      trSmooth += tr;
      plusSmooth += plusDm;
      minusSmooth += minusDm;
    } else {
      trSmooth = trSmooth - trSmooth / period + tr;
      plusSmooth = plusSmooth - plusSmooth / period + plusDm;
      minusSmooth = minusSmooth - minusSmooth / period + minusDm;
    }
    if (i >= period) {
      const plusDi = trSmooth === 0 ? 0 : (100 * plusSmooth) / trSmooth;
      const minusDi = trSmooth === 0 ? 0 : (100 * minusSmooth) / trSmooth;
      const sum = plusDi + minusDi;
      const dx = sum === 0 ? 0 : (100 * Math.abs(plusDi - minusDi)) / sum;
      dxValues.push(dx);
      if (dxValues.length === period) out[i] = mean(dxValues);
      else if (dxValues.length > period) out[i] = ((out[i - 1] ?? out[i - 2]) * (period - 1) + dx) / period;
    }
  }
  return out;
}

export function bollinger(values, period = 20, multiplier = 2) {
  if (values.length < period) return null;
  const window = values.slice(-period);
  const middle = mean(window);
  const variance = window.reduce((sum, value) => sum + (value - middle) ** 2, 0) / period;
  const deviation = Math.sqrt(variance);
  const upper = middle + multiplier * deviation;
  const lower = middle - multiplier * deviation;
  const last = values[values.length - 1];
  const percentB = upper === lower ? 50 : ((last - lower) / (upper - lower)) * 100;
  return { upper, middle, lower, percentB, widthPct: middle === 0 ? 0 : ((upper - lower) / middle) * 100 };
}

export function trendFromEma(price, ema20, ema50, ema200) {
  if (![price, ema20, ema50, ema200].every((value) => typeof value === 'number' && Number.isFinite(value))) {
    return { label: 'Sin datos', tone: 'neutral' };
  }
  let score = 0;
  if (ema20 > ema50) score += 1;
  else if (ema20 < ema50) score -= 1;
  if (ema50 > ema200) score += 1;
  else if (ema50 < ema200) score -= 1;
  if (price > ema200) score += 1;
  else if (price < ema200) score -= 1;
  if (score >= 2) return { label: 'Alcista', tone: 'positive' };
  if (score <= -2) return { label: 'Bajista', tone: 'negative' };
  return { label: 'Mixta', tone: 'neutral' };
}

/**
 * Voto técnico determinista de Pulso AI (regla general cripto/15m y perfil
 * selectivo para acciones, fondos e índices). Devuelve COMPRAR, VENDER o ESPERAR.
 */
export function technicalVote({
  price,
  ema20,
  ema50,
  ema200,
  adx,
  atr,
  higherTrend = null,
  higherRsi = null,
  higherAdx = null,
  rsi14 = null,
  rangePos = null,
  adxChange5 = null,
  ret5 = null,
  prevClose = null,
  lastClose = null,
  profile = 'crypto',
  timeframe = null,
} = {}) {
  const numbers = [price, ema20, ema50, ema200, adx, atr, higherRsi];
  if (!numbers.every((value) => typeof value === 'number' && Number.isFinite(value))) return 'ESPERAR';
  if (!(price > 0) || !(atr > 0) || adx < 30) return 'ESPERAR';
  if (higherTrend !== 'Alcista' && higherTrend !== 'Bajista') return 'ESPERAR';
  void rangePos;
  void prevClose;

  if (profile === 'equity') {
    const close =
      typeof lastClose === 'number' && Number.isFinite(lastClose) && lastClose > 0 ? lastClose : price;
    const extension = (close - ema20) / atr;
    const bearStack = ema20 < ema50 && ema50 < ema200;
    if (timeframe === '1D') {
      if (
        higherTrend === 'Alcista' &&
        typeof ret5 === 'number' &&
        Number.isFinite(ret5) &&
        ret5 < 0 &&
        (typeof higherRsi !== 'number' || !Number.isFinite(higherRsi) || higherRsi <= 70)
      ) {
        return 'COMPRAR';
      }
      if (typeof rsi14 === 'number' && Number.isFinite(rsi14) && rsi14 >= 70 && close < ema200) return 'VENDER';
      return 'ESPERAR';
    }
    if (timeframe === '4h') {
      if (higherTrend === 'Alcista' && typeof adxChange5 === 'number' && Number.isFinite(adxChange5) && adxChange5 > 6) {
        return 'COMPRAR';
      }
      if (higherTrend === 'Bajista' && typeof adxChange5 === 'number' && Number.isFinite(adxChange5) && adxChange5 < -2) {
        return 'VENDER';
      }
      return 'ESPERAR';
    }
    if (timeframe === '1h') return 'ESPERAR';
    if (timeframe === '15m') {
      if (higherTrend === 'Alcista' && extension <= -1.0) return 'COMPRAR';
      if (bearStack && higherTrend === 'Bajista' && extension >= 0.25) return 'VENDER';
      return 'ESPERAR';
    }
  }

  if (profile === 'crypto') {
    const extension = (price - ema20) / atr;
    const bullStack = ema20 > ema50 && ema50 > ema200;
    if (timeframe === '15m') {
      if (higherTrend === 'Alcista' && extension <= -0.5) return 'COMPRAR';
      if (
        higherTrend === 'Bajista' &&
        typeof rsi14 === 'number' &&
        Number.isFinite(rsi14) &&
        rsi14 > 60 &&
        price < ema200
      ) {
        return 'VENDER';
      }
      return 'ESPERAR';
    }
    if (timeframe === '1h') {
      if (higherTrend === 'Bajista' && typeof rsi14 === 'number' && Number.isFinite(rsi14) && rsi14 > 60) {
        return 'VENDER';
      }
      if (bullStack && higherTrend === 'Alcista' && extension <= -0.25 && higherRsi <= 70) return 'COMPRAR';
      return 'ESPERAR';
    }
    if (timeframe === '4h') {
      if (
        higherTrend === 'Bajista' &&
        typeof higherAdx === 'number' &&
        Number.isFinite(higherAdx) &&
        higherAdx >= 25 &&
        typeof higherRsi === 'number' &&
        Number.isFinite(higherRsi) &&
        higherRsi >= 30 &&
        typeof adxChange5 === 'number' &&
        Number.isFinite(adxChange5) &&
        adxChange5 < 0
      ) {
        return 'VENDER';
      }
      if (bullStack && higherTrend === 'Alcista' && extension <= -0.25 && higherRsi <= 70) return 'COMPRAR';
      return 'ESPERAR';
    }
  }

  // Regla general (cripto 1d y respaldo).
  const extension = (price - ema20) / atr;
  if (higherTrend === 'Alcista') {
    return ema20 > ema50 && ema50 > ema200 && extension <= -0.25 && higherRsi <= 70 ? 'COMPRAR' : 'ESPERAR';
  }
  return ema20 < ema50 && ema50 < ema200 && extension >= 0.25 && higherRsi >= 30 ? 'VENDER' : 'ESPERAR';
}

function changePct(values, lookback) {
  if (values.length <= lookback) return null;
  const from = values[values.length - 1 - lookback];
  const to = values[values.length - 1];
  if (!(from > 0)) return null;
  return (to / from - 1) * 100;
}

/** Indicadores con velas cerradas (misma estructura que analyzeIndicators de pulso-ai). */
export function analyzeSignalIndicators(candles, currentPrice) {
  const empty = {
    closedCandles: Array.isArray(candles) ? candles.length : 0,
    rsi14: null,
    macd: { line: null, signal: null, histogram: null },
    ema20: null,
    ema50: null,
    ema200: null,
    trend: 'Sin datos',
    trendTone: 'neutral',
    bollinger: null,
    atr14: null,
    atrPct: null,
    adx14: null,
    adxChange5: null,
    rangePos: null,
    change5Pct: null,
    prevClose: null,
    volumeRatio: null,
    support: null,
    resistance: null,
    lastClose: null,
  };
  if (!Array.isArray(candles) || candles.length === 0) return empty;
  const closes = candles.map((candle) => candle.close);
  const price = Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : closes[closes.length - 1];
  const ema20 = lastFinite(emaSeries(closes, 20));
  const ema50 = lastFinite(emaSeries(closes, 50));
  const ema200 = lastFinite(emaSeries(closes, 200));
  const rsi14 = lastFinite(rsiSeries(closes, 14));
  const macd = macdSeries(closes);
  const bb = bollinger(closes, 20, 2);
  const atrValues = atrSeries(candles, 14);
  const atr14 = lastFinite(atrValues);
  const adxValues = adxSeries(candles, 14);
  const adx14 = lastFinite(adxValues);
  const lastIndex = candles.length - 1;
  const lastCandle = candles[lastIndex];
  const adxChange5 =
    lastIndex >= 5 && Number.isFinite(adxValues[lastIndex]) && Number.isFinite(adxValues[lastIndex - 5])
      ? adxValues[lastIndex] - adxValues[lastIndex - 5]
      : null;
  const rangePos =
    lastCandle.high > lastCandle.low ? (lastCandle.close - lastCandle.low) / (lastCandle.high - lastCandle.low) : 0.5;
  const prevClose = closes.length >= 2 ? closes[closes.length - 2] : null;
  const trend = trendFromEma(price, ema20, ema50, ema200);
  let volumeRatio = null;
  if (candles.length >= 22) {
    const baseline = mean(candles.slice(-21, -1).map((candle) => candle.volume));
    if (baseline > 0) volumeRatio = candles[candles.length - 1].volume / baseline;
  }
  const recent = candles.slice(-50);
  const support = Math.min(...recent.map((candle) => candle.low));
  const resistance = Math.max(...recent.map((candle) => candle.high));
  return {
    closedCandles: candles.length,
    rsi14,
    macd: {
      line: lastFinite(macd.macd),
      signal: lastFinite(macd.signal),
      histogram: lastFinite(macd.histogram),
    },
    ema20,
    ema50,
    ema200,
    trend: trend.label,
    trendTone: trend.tone,
    bollinger: bb,
    atr14,
    atrPct: atr14 !== null && price > 0 ? (atr14 / price) * 100 : null,
    adx14,
    adxChange5,
    rangePos,
    change5Pct: changePct(closes, 5),
    prevClose,
    volumeRatio,
    support,
    resistance,
    lastClose: closes[closes.length - 1],
  };
}

/** Quita la vela aún abierta (solo se usan velas cerradas). */
export function dropOpenCandle(candles, timeframe) {
  const list = Array.isArray(candles) ? candles : [];
  if (!list.length) return [];
  const tfMs = TF_MS[timeframe] || 0;
  const last = list[list.length - 1];
  if (!tfMs) return list.slice();
  return last.time * 1000 + tfMs > Date.now() - 2000 ? list.slice(0, -1) : list.slice();
}

export function technicalVoteFor(ind, higher, { profile = 'crypto', timeframe = '1h', price } = {}) {
  return technicalVote({
    price,
    ema20: ind.ema20,
    ema50: ind.ema50,
    ema200: ind.ema200,
    adx: ind.adx14,
    atr: ind.atr14,
    higherTrend: higher?.trend ?? null,
    higherRsi: higher?.rsi14 ?? null,
    higherAdx: higher?.adx14 ?? null,
    rsi14: ind.rsi14,
    rangePos: ind.rangePos,
    adxChange5: ind.adxChange5,
    ret5: ind.change5Pct,
    prevClose: ind.prevClose,
    lastClose: ind.lastClose,
    profile,
    timeframe,
  });
}

function serverPriceDecimals(value) {
  const abs = Math.abs(Number(value));
  if (!Number.isFinite(abs)) return 2;
  if (abs >= 100) return 2;
  if (abs >= 1) return 4;
  if (abs >= 0.01) return 5;
  if (abs >= 0.0001) return 6;
  return 8;
}

function roundPrice(value, reference) {
  return roundTo(value, serverPriceDecimals(reference));
}

/** Snapshot compacto que recibe la IA (mismo formato que pulso-ai). */
export function buildSignalSnapshot({ data, timeframe, price, ind, higher, vote }) {
  const rp = (value) => (typeof value === 'number' && Number.isFinite(value) ? roundPrice(value, price) : null);
  const r1 = (value) => (typeof value === 'number' && Number.isFinite(value) ? roundTo(value, 1) : null);
  const r2 = (value) => (typeof value === 'number' && Number.isFinite(value) ? roundTo(value, 2) : null);
  const r3 = (value) => (typeof value === 'number' && Number.isFinite(value) ? roundTo(value, 3) : null);
  const emaPct = (ema) => (Number.isFinite(ema) && ema > 0 ? r2(((price - ema) / ema) * 100) : null);
  const macdPct =
    Number.isFinite(ind.macd?.histogram) && price > 0 ? r3((ind.macd.histogram / price) * 100) : null;
  const symbol = data.symbol || '';
  const pair = /USDT$/.test(symbol)
    ? `${symbol.replace(/USDT$/, '')}/USDT`
    : symbol.replace(/^Y:/, '').replace(/=X$/, '').replace(/^(\w{3})(\w{3})$/, '$1/$2');
  return {
    par: pair,
    tf: timeframe,
    precio: rp(price),
    var24h: r2(Number(data.quote?.changePercent) || 0),
    voto: vote,
    mayor: higher
      ? { tf: higher.tf, tendencia: higher.trend, rsi: r1(higher.rsi14), adx: r1(higher.adx14) }
      : null,
    rsi: r1(ind.rsi14),
    adx: r1(ind.adx14),
    atr_pct: r2(ind.atrPct),
    macd_hist_pct: macdPct,
    ema20_pct: emaPct(ind.ema20),
    ema50_pct: emaPct(ind.ema50),
    ema200_pct: emaPct(ind.ema200),
    vol_ratio: ind.volumeRatio === null ? null : r2(ind.volumeRatio),
    soporte: rp(ind.support),
    resistencia: rp(ind.resistance),
  };
}

/* ------------------------------------------------------------------ */
/* Señal local, parseo y normalización                                 */
/* ------------------------------------------------------------------ */

function fmtNum(value, digits = 2) {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

function fmtPrice(value, reference) {
  if (!Number.isFinite(value)) return '—';
  const digits = serverPriceDecimals(reference);
  return value.toLocaleString('es-ES', { minimumFractionDigits: Math.min(2, digits), maximumFractionDigits: digits });
}

function signalVoteReason({ ind, higher, tf, profile, vote, price }) {
  const higherTf = higher?.tf || HIGHER_SIGNAL_TF[tf] || 'mayor';
  const adx = Number.isFinite(ind.adx14) ? ind.adx14.toFixed(1) : null;
  if (vote === 'ESPERAR') {
    const parts = [];
    if (adx === null || ind.adx14 < 30) {
      parts.push(`ADX(14) en ${adx ?? '—'}; la regla exige al menos 30 para operar.`);
    }
    if (!higher || (higher.trend !== 'Alcista' && higher.trend !== 'Bajista')) {
      parts.push(`La temporalidad mayor (${higherTf}) está en ${higher ? higher.trend.toLowerCase() : 'sin datos'}; hace falta una tendencia alcista o bajista alineada.`);
    }
    if (!parts.length) {
      parts.push(
        `La estructura EMA 20/50/200 o el retroceso frente a la EMA 20 no cumplen la condición de entrada del perfil ${profile === 'crypto' ? 'cripto' : 'acciones'} en ${tf}.`,
      );
    }
    return parts;
  }
  const extension = Number.isFinite(ind.ema20) && Number.isFinite(ind.atr14) && ind.atr14 > 0 ? (price - ind.ema20) / ind.atr14 : null;
  const stack =
    ind.ema20 !== null && ind.ema50 !== null && ind.ema200 !== null
      ? ind.ema20 > ind.ema50 && ind.ema50 > ind.ema200
        ? 'alcista (EMA 20 > 50 > 200)'
        : ind.ema20 < ind.ema50 && ind.ema50 < ind.ema200
          ? 'bajista (EMA 20 < 50 < 200)'
          : 'mixta'
      : 'sin datos completos';
  const lines = [
    `Voto técnico ${vote}: estructura EMA ${stack}, ADX(14) en ${adx ?? '—'}${extension !== null ? ` y precio a ${extension.toFixed(2)} ATR de la EMA 20` : ''}.`,
    `Temporalidad mayor (${higherTf}): tendencia ${higher.trend.toLowerCase()}, RSI ${fmtNum(higher.rsi14, 1)} y ADX ${fmtNum(higher.adx14, 1)}.`,
  ];
  lines.push(
    `RSI(14) en ${fmtNum(ind.rsi14, 1)} y volumen relativo ${ind.volumeRatio !== null ? `${ind.volumeRatio.toFixed(2)}x` : '—'} la media de 20 velas.`,
  );
  return lines;
}

/** Señal estructurada calculada en local con la regla técnica de Pulso AI. */
export function buildLocalSignal({ data, timeframe, price, ind, higher, vote, profile }) {
  const atr = Number.isFinite(ind.atr14) && ind.atr14 > 0 ? ind.atr14 : price * 0.02;
  const horizon = SIGNAL_HORIZONS[timeframe] || 'Variable';
  const higherTf = higher?.tf || HIGHER_SIGNAL_TF[timeframe] || 'mayor';
  const reasons = signalVoteReason({ ind, higher, tf: timeframe, profile, vote, price });

  if (vote === 'COMPRAR' || vote === 'VENDER') {
    const dir = vote === 'COMPRAR' ? 1 : -1;
    const entry = roundPrice(price, price);
    const stop = roundPrice(price - dir * atr * 1.5, price);
    const target = roundPrice(price + dir * atr * 3, price);
    const validDirection =
      entry !== null && stop !== null && target !== null && (dir > 0 ? stop < entry && target > entry : stop > entry && target < entry);
    if (validDirection) {
      const risk = Math.abs(entry - stop);
      const reward = Math.abs(target - entry);
      const riskReward = risk > 0 ? Math.round((reward / risk) * 100) / 100 : null;
      let confidence = 58;
      if (Number.isFinite(ind.adx14)) confidence += Math.min(9, Math.max(0, (ind.adx14 - 30) * 0.6));
      if (higher && higher.trend === (dir > 0 ? 'Alcista' : 'Bajista')) confidence += 5;
      if (Number.isFinite(ind.volumeRatio) && ind.volumeRatio > 1.15) confidence += 4;
      if (Number.isFinite(ind.rsi14)) {
        if (dir > 0 && ind.rsi14 >= 45 && ind.rsi14 <= 70) confidence += 4;
        if (dir < 0 && ind.rsi14 <= 60 && ind.rsi14 >= 30) confidence += 4;
      }
      confidence = Math.max(55, Math.min(86, Math.round(confidence)));
      const tendencyWord = dir > 0 ? 'alcista' : 'bajista';
      return {
        signal: vote,
        confidence,
        summary:
          `${vote} en ${timeframe}: la regla técnica de Pulso AI ve tendencia ${tendencyWord} alineada con ${higherTf}` +
          `${dir > 0 ? ' y un retroceso aprovechable' : ' y presión vendedora'}. Plan con stop a 1,5 ATR y objetivo a 2R.`,
        reasons,
        risks: [
          `Un cierre ${dir > 0 ? 'bajo' : 'sobre'} ${fmtPrice(stop, price)} invalidaría el escenario; el stop está a 1,5 ATR del precio.`,
        ],
        plan: { entry, target, stopLoss: stop, riskReward },
        horizon,
      };
    }
  }

  let confidence = 52;
  if (ind.adx14 !== null && ind.adx14 < 20) confidence += 5;
  if (!higher) confidence += 3;
  if (ind.rsi14 !== null && ind.rsi14 >= 45 && ind.rsi14 <= 55) confidence += 3;
  confidence = Math.max(40, Math.min(60, Math.round(confidence)));
  return {
    signal: 'ESPERAR',
    confidence,
    summary:
      `ESPERAR en ${timeframe}: la regla técnica de Pulso AI no encuentra una ventaja clara` +
      `${higher ? ` con la temporalidad mayor (${higherTf}) en ${higher.trend.toLowerCase()}` : ''}.`,
    reasons,
    risks: ['Sin señal clara: espera una ruptura con volumen o la alineación de la temporalidad mayor antes de operar.'],
    plan: null,
    horizon,
  };
}

export function extractJsonObject(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('La IA devolvió una respuesta vacía.');
  const cleaned = text
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) return direct;
  } catch {
    /* se intenta extraer el objeto */
  }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      /* formato no válido */
    }
  }
  throw new Error('La IA devolvió una respuesta que no se pudo interpretar.');
}

function stripAccents(text) {
  return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function positiveNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value.replace(/\s+/g, ''));
    return Number.isFinite(number) && number > 0 ? number : null;
  }
  return null;
}

function cleanText(value, maxLength = 400) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function cleanList(value, maxItems, maxLength = 280) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => cleanText(item, maxLength)).filter(Boolean).slice(0, maxItems);
}

function normalizeSignal(raw) {
  const text = stripAccents(raw).toUpperCase();
  const buy = /(COMPRAR|COMPRA|BUY|LONG|ALCISTA)/.test(text);
  const sell = /(VENDER|VENTA|SELL|SHORT|BAJISTA)/.test(text);
  const hold = /(ESPERAR|ESPERA|HOLD|NEUTRAL|WAIT)/.test(text);
  if (buy && !sell && !hold) return 'COMPRAR';
  if (sell && !buy && !hold) return 'VENDER';
  return 'ESPERAR';
}

/** Valida y normaliza la respuesta JSON de la IA (puerto de normalizeAnalysis). */
export function normalizeSignalAnalysis(raw, timeframe = '1h') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('La IA no devolvió un objeto de análisis válido.');
  }
  const signal = normalizeSignal(raw.senal ?? raw.signal ?? '');
  let confidence = Number(raw.confianza ?? raw.confidence ?? 50);
  if (!Number.isFinite(confidence)) confidence = 50;
  if (confidence > 0 && confidence <= 1) confidence *= 100;
  confidence = Math.min(99, Math.max(1, Math.round(confidence)));
  const summary = cleanText(raw.resumen ?? raw.summary, 600) || 'Sin resumen.';
  const reasons = cleanList(raw.motivos ?? raw.reasons, 5);
  const risks = cleanList(raw.riesgos ?? raw.risks, 3);
  const horizon = cleanText(raw.horizonte ?? raw.horizon, 80) || SIGNAL_HORIZONS[timeframe] || 'Variable';
  let plan = null;
  const rawPlan = raw.plan ?? raw.plan_operativo ?? null;
  if (signal !== 'ESPERAR' && rawPlan && typeof rawPlan === 'object') {
    const entry = positiveNumber(rawPlan.entrada ?? rawPlan.entry);
    const target = positiveNumber(rawPlan.objetivo ?? rawPlan.target ?? rawPlan.take_profit);
    const stopLoss = positiveNumber(rawPlan.stop_loss ?? rawPlan.stopLoss ?? rawPlan.stop);
    if (entry !== null && target !== null && stopLoss !== null) {
      const validDirection = signal === 'COMPRAR' ? stopLoss < entry && target > entry : stopLoss > entry && target < entry;
      if (validDirection) {
        const risk = Math.abs(entry - stopLoss);
        const reward = Math.abs(target - entry);
        const riskReward = risk > 0 ? reward / risk : null;
        if (riskReward !== null && riskReward >= 1 && riskReward <= 20) {
          plan = { entry, target, stopLoss, riskReward: Math.round(riskReward * 100) / 100 };
        }
      }
    }
  }
  return { signal, confidence, summary, reasons, plan, horizon, risks };
}

/** Ejecuta la señal con el proveedor configurado y cae al motor local si falla. */
export async function pulseSignal({ provider, snapshot, timeframe, local }) {
  if (!provider) return { analysis: local, source: 'local', model: null, notice: null };
  try {
    const { text, model } = await callProviderText({
      provider,
      system: SIGNAL_SYSTEM_PROMPT,
      user: JSON.stringify(snapshot),
      json: true,
      maxTokens: 900,
    });
    const analysis = normalizeSignalAnalysis(extractJsonObject(text), timeframe);
    return { analysis, source: provider.kind, model, notice: null };
  } catch {
    return {
      analysis: local,
      source: 'local',
      model: null,
      notice: 'No se pudo conectar con el modelo externo. La señal se calculó con el motor local de Pulso AI.',
    };
  }
}

/* ------------------------------------------------------------------ */
/* Backtest histórico de la regla (puerto de src/accuracy.js)           */
/* ------------------------------------------------------------------ */

function rateOf(wins, total) {
  return total > 0 ? Math.round((wins / total) * 1000) / 10 : null;
}

export function evaluateBacktest(candles, { timeframe = '1h', horizonCandles, higherCandles, profile = 'crypto' } = {}) {
  const horizon = Number.isInteger(horizonCandles) && horizonCandles > 0 ? horizonCandles : EVAL_HORIZONS[timeframe]?.candles || 24;
  const list = Array.isArray(candles) ? candles : [];
  const tfMs = TF_MS[timeframe] || 0;
  const higherTf = HIGHER_SIGNAL_TF[timeframe];
  const higherMs = TF_MS[higherTf] || 0;
  const first = list[0] || null;
  const last = list[list.length - 1] || null;
  const empty = {
    winRate: null,
    wins: 0,
    losses: 0,
    trades: 0,
    buy: { trades: 0, wins: 0, winRate: null },
    sell: { trades: 0, wins: 0, winRate: null },
    neutralSignals: 0,
    candlesEvaluated: 0,
    candlesTotal: list.length,
    horizonCandles: horizon,
    periodStart: first ? first.time * 1000 : null,
    periodEnd: last ? last.time * 1000 + tfMs : null,
  };
  const START_INDEX = 200;
  if (list.length < START_INDEX + 5 + horizon) return empty;

  const closes = list.map((candle) => candle.close);
  const ema20 = emaSeries(closes, 20);
  const ema50 = emaSeries(closes, 50);
  const ema200 = emaSeries(closes, 200);
  const adxValues = adxSeries(list, 14);
  const atrValues = atrSeries(list, 14);
  const rsiValues = rsiSeries(closes, 14);

  const higherList = Array.isArray(higherCandles) ? higherCandles : [];
  const higherTrendAt = new Array(list.length).fill(null);
  const higherRsiAt = new Array(list.length).fill(null);
  const higherAdxAt = new Array(list.length).fill(null);
  if (higherList.length >= 200 && higherMs > 0) {
    const hCloses = higherList.map((candle) => candle.close);
    const hEma20 = emaSeries(hCloses, 20);
    const hEma50 = emaSeries(hCloses, 50);
    const hEma200 = emaSeries(hCloses, 200);
    const hRsi = rsiSeries(hCloses, 14);
    const hAdx = adxSeries(higherList, 14);
    const hTrend = hCloses.map((close, index) => trendFromEma(close, hEma20[index], hEma50[index], hEma200[index]).label);
    let h = -1;
    for (let i = 0; i < list.length; i += 1) {
      const baseCloseTime = list[i].time * 1000 + tfMs;
      while (h + 1 < higherList.length && higherList[h + 1].time * 1000 + higherMs <= baseCloseTime) h += 1;
      if (h < 0) continue;
      const label = hTrend[h];
      if ((label === 'Alcista' || label === 'Bajista') && Number.isFinite(hRsi[h])) {
        higherTrendAt[i] = label;
        higherRsiAt[i] = hRsi[h];
        higherAdxAt[i] = Number.isFinite(hAdx[h]) ? hAdx[h] : null;
      }
    }
  }

  let wins = 0;
  let losses = 0;
  let trades = 0;
  let buyTrades = 0;
  let buyWins = 0;
  let sellTrades = 0;
  let sellWins = 0;
  let neutralSignals = 0;
  let evaluated = 0;
  const lastIndex = list.length - 1 - horizon;
  for (let i = START_INDEX; i <= lastIndex; i += 1) {
    const price = closes[i];
    if (!(price > 0)) continue;
    evaluated += 1;
    const candle = list[i];
    const rangePos = candle.high > candle.low ? (price - candle.low) / (candle.high - candle.low) : 0.5;
    const adxChange5 =
      i >= 5 && Number.isFinite(adxValues[i]) && Number.isFinite(adxValues[i - 5]) ? adxValues[i] - adxValues[i - 5] : null;
    const signal = technicalVote({
      price,
      ema20: ema20[i],
      ema50: ema50[i],
      ema200: ema200[i],
      adx: adxValues[i],
      atr: atrValues[i],
      higherTrend: higherTrendAt[i],
      higherRsi: higherRsiAt[i],
      higherAdx: higherAdxAt[i],
      rsi14: rsiValues[i],
      rangePos,
      adxChange5,
      ret5: i >= 5 ? (price / closes[i - 5] - 1) * 100 : null,
      prevClose: i > 0 ? closes[i - 1] : null,
      lastClose: price,
      profile,
      timeframe,
    });
    if (signal === 'ESPERAR') {
      neutralSignals += 1;
      continue;
    }
    const exit = closes[i + horizon];
    const win = signal === 'COMPRAR' ? exit > price : exit < price;
    trades += 1;
    if (win) wins += 1;
    else losses += 1;
    if (signal === 'COMPRAR') {
      buyTrades += 1;
      if (win) buyWins += 1;
    } else {
      sellTrades += 1;
      if (win) sellWins += 1;
    }
  }

  return {
    winRate: rateOf(wins, trades),
    wins,
    losses,
    trades,
    buy: { trades: buyTrades, wins: buyWins, winRate: rateOf(buyWins, buyTrades) },
    sell: { trades: sellTrades, wins: sellWins, winRate: rateOf(sellWins, sellTrades) },
    neutralSignals,
    candlesEvaluated: evaluated,
    candlesTotal: list.length,
    horizonCandles: horizon,
    periodStart: list[START_INDEX].time * 1000,
    periodEnd: list[list.length - 1].time * 1000 + tfMs,
  };
}

export function backtestHorizonLabel(timeframe) {
  return EVAL_HORIZONS[timeframe]?.label || null;
}
