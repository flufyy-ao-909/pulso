import type { Candle, PulseContext, Timeframe } from '../types';
import {
  atr as atrCalc,
  bollinger,
  ema,
  lastValue,
  macd,
  rsi,
  sma,
  stochastic,
} from './indicators';
import { formatPercent, formatPrice } from './format';

export interface MarketAnalysis {
  trend: 'Alcista' | 'Bajista' | 'Lateral';
  trendStrength: number;
  bias: 'Alcista' | 'Bajista' | 'Neutral';
  score: number;
  rating: 'Compra fuerte' | 'Compra' | 'Neutral' | 'Venta' | 'Venta fuerte';
  rsi: number | null;
  macd: { line: number | null; signal: number | null; hist: number | null; prevHist: number | null; state: string };
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  sma20: number | null;
  atr: number | null;
  atrPct: number | null;
  volumeRatio: number;
  support: number[];
  resistance: number[];
  highPeriod: number;
  lowPeriod: number;
  rangePosition: number;
  bb: { upper: number | null; lower: number | null; middle: number | null; state: string | null };
  stoch: { k: number | null; d: number | null };
  signals: string[];
  summary: string;
}

function clusterLevels(levels: number[], tolerance: number): number[] {
  if (!levels.length) return [];
  const sorted = [...levels].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const current = clusters[clusters.length - 1];
    const mean = current.reduce((a, b) => a + b, 0) / current.length;
    if (Math.abs(sorted[i] - mean) <= tolerance) current.push(sorted[i]);
    else clusters.push([sorted[i]]);
  }
  return clusters.map((c) => c.reduce((a, b) => a + b, 0) / c.length);
}

export function computeAnalysis(candles: Candle[]): MarketAnalysis {
  const empty: MarketAnalysis = {
    trend: 'Lateral',
    trendStrength: 0,
    bias: 'Neutral',
    score: 50,
    rating: 'Neutral',
    rsi: null,
    macd: { line: null, signal: null, hist: null, prevHist: null, state: 'Sin datos suficientes' },
    ema20: null,
    ema50: null,
    ema200: null,
    sma20: null,
    atr: null,
    atrPct: null,
    volumeRatio: 1,
    support: [],
    resistance: [],
    highPeriod: 0,
    lowPeriod: 0,
    rangePosition: 0.5,
    bb: { upper: null, lower: null, middle: null, state: null },
    stoch: { k: null, d: null },
    signals: [],
    summary: 'Sin datos suficientes para un análisis.',
  };
  if (candles.length < 5) return empty;

  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1];
  const price = last.close;
  const ema20Arr = ema(closes, 20);
  const ema50Arr = ema(closes, 50);
  const ema200Arr = ema(closes, 200);
  const sma20Arr = sma(closes, 20);
  const rsiArr = rsi(closes, 14);
  const macdRes = macd(closes, 12, 26, 9);
  const bbRes = bollinger(closes, 20, 2);
  const atrArr = atrCalc(candles, 14);
  const stochRes = stochastic(candles, 14, 3);

  const ema20 = lastValue(ema20Arr);
  const ema50 = lastValue(ema50Arr);
  const ema200 = lastValue(ema200Arr);
  const sma20 = lastValue(sma20Arr);
  const rsiVal = lastValue(rsiArr);
  const atrVal = lastValue(atrArr);
  const macdLine = lastValue(macdRes.macd);
  const macdSignal = lastValue(macdRes.signal);
  const macdHist = lastValue(macdRes.hist);
  const n = macdRes.hist.length;
  const prevHist =
    n >= 2 && macdRes.hist[n - 2] !== null && Number.isFinite(macdRes.hist[n - 2] as number)
      ? (macdRes.hist[n - 2] as number)
      : null;

  // Trend
  let trend: MarketAnalysis['trend'] = 'Lateral';
  const longRef = ema50 ?? sma20;
  if (ema20 !== null && ema50 !== null) {
    if (price > ema20 && ema20 > ema50) trend = 'Alcista';
    else if (price < ema20 && ema20 < ema50) trend = 'Bajista';
  } else if (ema20 !== null) {
    if (price > ema20) trend = 'Alcista';
    else if (price < ema20) trend = 'Bajista';
  }

  // EMA20 slope (last 5 bars)
  let emaSlopeUp: boolean | null = null;
  if (ema20 !== null) {
    for (let i = candles.length - 6; i >= 0; i -= 1) {
      const v = ema20Arr[i];
      if (v !== null) {
        emaSlopeUp = ema20 > v;
        break;
      }
    }
  }

  // Trend strength: proportion of recent closes on the trend side of EMA20.
  let trendStrength = 50;
  if (ema20 !== null) {
    const window = Math.min(30, candles.length);
    let above = 0;
    let count = 0;
    for (let i = candles.length - window; i < candles.length; i += 1) {
      const e = ema20Arr[i];
      if (e === null) continue;
      count += 1;
      if (closes[i] > e) above += 1;
    }
    if (count > 0) {
      if (trend === 'Alcista') trendStrength = Math.round((above / count) * 100);
      else if (trend === 'Bajista') trendStrength = Math.round(((count - above) / count) * 100);
      else trendStrength = Math.round(50 - Math.abs(above / count - 0.5) * 60);
    }
  }
  trendStrength = Math.max(0, Math.min(100, trendStrength));

  // MACD state
  let macdState = 'Sin datos suficientes';
  if (macdHist !== null) {
    if (macdHist > 0) {
      macdState =
        prevHist !== null && macdHist > prevHist ? 'Impulso alcista en aumento' : 'Impulso alcista perdiendo fuerza';
    } else {
      macdState =
        prevHist !== null && macdHist < prevHist ? 'Impulso bajista en aumento' : 'Impulso bajista perdiendo fuerza';
    }
  }

  // Volume ratio (last vs mean of previous 20)
  const prevVols = candles.slice(-21, -1).map((c) => c.volume).filter((v) => v > 0);
  const avgVol = prevVols.length ? prevVols.reduce((a, b) => a + b, 0) / prevVols.length : 0;
  let volumeRatio = avgVol > 0 ? last.volume / avgVol : 1;
  if (!Number.isFinite(volumeRatio)) volumeRatio = 1;
  volumeRatio = Math.max(0, Math.min(50, volumeRatio));

  // Period high / low
  const recent = candles.slice(-Math.min(candles.length, 180));
  const highPeriod = Math.max(...recent.map((c) => c.high));
  const lowPeriod = Math.min(...recent.map((c) => c.low));
  const rangePosition = highPeriod > lowPeriod ? Math.max(0, Math.min(1, (price - lowPeriod) / (highPeriod - lowPeriod))) : 0.5;

  // Swing-based support / resistance
  const swingWindow = candles.slice(-Math.min(candles.length, 160));
  const offset = candles.length - swingWindow.length;
  const pivotHighs: number[] = [];
  const pivotLows: number[] = [];
  const pivotLook = 3;
  for (let i = pivotLook; i < swingWindow.length - pivotLook; i += 1) {
    const c = swingWindow[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - pivotLook; j <= i + pivotLook; j += 1) {
      if (j === i) continue;
      if (swingWindow[j].high >= c.high) isHigh = false;
      if (swingWindow[j].low <= c.low) isLow = false;
    }
    if (isHigh) pivotHighs.push(c.high);
    if (isLow) pivotLows.push(c.low);
  }
  // Ensure offset is used implicitly through slices above.
  void offset;
  const atrValue = atrVal ?? price * 0.02;
  const tolerance = Math.max(price * 0.003, atrValue * 0.6);
  const highLevels = clusterLevels(pivotHighs, tolerance);
  const lowLevels = clusterLevels(pivotLows, tolerance);
  const near = price * 0.0015;
  const resistances = highLevels
    .filter((l) => l > price + near)
    .sort((a, b) => a - b)
    .slice(0, 3);
  const supports = lowLevels
    .filter((l) => l < price - near)
    .sort((a, b) => b - a)
    .slice(0, 3);
  if (!resistances.length) resistances.push(highPeriod > price + near ? highPeriod : price + atrValue * 1.5);
  if (!supports.length) supports.push(lowPeriod < price - near ? lowPeriod : Math.max(price - atrValue * 1.5, 0));
  if (resistances.length === 1) resistances.push(resistances[0] + atrValue * 1.5);
  if (supports.length === 1) supports.push(Math.max(supports[0] - atrValue * 1.5, 0));

  // Bollinger
  const bbUpper = lastValue(bbRes.upper);
  const bbLower = lastValue(bbRes.lower);
  const bbMiddle = lastValue(bbRes.middle);
  let bbState: string | null = null;
  if (bbUpper !== null && bbLower !== null) {
    if (price > bbUpper) bbState = 'banda superior';
    else if (price < bbLower) bbState = 'banda inferior';
    else if (bbMiddle !== null && price >= bbMiddle) bbState = 'mitad superior';
    else bbState = 'mitad inferior';
  }
  const stochK = lastValue(stochRes.k);
  const stochD = lastValue(stochRes.d);

  // Score
  let score = 50;
  if (ema20 !== null && ema50 !== null) {
    if (price > ema20 && ema20 > ema50) score += 22;
    else if (price < ema20 && ema20 < ema50) score -= 22;
    else if (price > ema20) score += 8;
    else score -= 8;
  } else if (ema20 !== null) {
    score += price > ema20 ? 12 : -12;
  }
  if (emaSlopeUp === true) score += 6;
  else if (emaSlopeUp === false) score -= 6;
  if (rsiVal !== null) {
    if (rsiVal >= 55 && rsiVal <= 70) score += 12;
    else if (rsiVal > 70) score += 4;
    else if (rsiVal >= 50) score += 6;
    else if (rsiVal >= 40) score -= 6;
    else if (rsiVal >= 30) score -= 10;
    else score -= 14;
  }
  if (macdHist !== null) {
    if (macdHist > 0) score += prevHist !== null && macdHist > prevHist ? 10 : 5;
    else score += prevHist !== null && macdHist < prevHist ? -10 : -5;
  }
  if (rangePosition > 0.75) score += 5;
  else if (rangePosition < 0.25) score -= 5;
  if (volumeRatio > 1.3) score += last.close >= last.open ? 5 : -5;
  if (ema200 !== null) score += price > ema200 ? 4 : -4;
  score = Math.max(2, Math.min(98, Math.round(score)));

  let bias: MarketAnalysis['bias'] = 'Neutral';
  if (score >= 58) bias = 'Alcista';
  else if (score <= 42) bias = 'Bajista';

  let rating: MarketAnalysis['rating'] = 'Neutral';
  if (score >= 75) rating = 'Compra fuerte';
  else if (score >= 60) rating = 'Compra';
  else if (score <= 25) rating = 'Venta fuerte';
  else if (score <= 40) rating = 'Venta';

  // Signals list
  const signals: string[] = [];
  if (ema20 !== null && ema50 !== null) {
    if (price > ema20 && ema20 > ema50) {
      signals.push(`Precio sobre EMA 20 (${formatPrice(ema20)}) y EMA 50 (${formatPrice(ema50)}): estructura alcista.`);
    } else if (price < ema20 && ema20 < ema50) {
      signals.push(`Precio bajo EMA 20 (${formatPrice(ema20)}) y EMA 50 (${formatPrice(ema50)}): estructura bajista.`);
    } else {
      signals.push('Medias móviles entrelazadas: estructura sin dirección clara.');
    }
  } else if (ema20 !== null) {
    signals.push(`Precio ${price >= ema20 ? 'sobre' : 'bajo'} la EMA 20 (${formatPrice(ema20)}).`);
  }
  if (rsiVal !== null) {
    const zone =
      rsiVal >= 70
        ? 'zona de sobrecompra'
        : rsiVal <= 30
          ? 'zona de sobreventa'
          : rsiVal >= 55
            ? 'impulso comprador moderado'
            : rsiVal <= 45
              ? 'impulso vendedor moderado'
              : 'zona neutral';
    signals.push(`RSI(14) en ${rsiVal.toFixed(1)}: ${zone}.`);
  }
  if (macdHist !== null) signals.push(`MACD: ${macdState.toLowerCase()} (histograma ${macdHist.toFixed(4)}).`);
  signals.push(
    `Volumen ${volumeRatio.toFixed(2)}x la media de 20 velas: ${volumeRatio > 1.3 ? 'participación elevada' : volumeRatio < 0.7 ? 'participación baja' : 'participación normal'}.`,
  );
  if (bbState !== null) {
    signals.push(`Bollinger(20, 2): precio en la ${bbState} de las bandas.`);
  }

  // Summary
  const biasWord = bias === 'Alcista' ? 'alcista' : bias === 'Bajista' ? 'bajista' : 'neutral';
  const levelWord =
    bias === 'Bajista'
      ? `una pérdida de ${formatPrice(supports[0])}`
      : bias === 'Alcista'
        ? `una ruptura de ${formatPrice(resistances[0])}`
        : `una salida de ${formatPrice(supports[0])} – ${formatPrice(resistances[0])}`;
  const summary =
    `${trend === 'Lateral' ? 'Rango lateral' : 'Tendencia ' + trend.toLowerCase()} con sesgo ${biasWord} ` +
    `(score ${score}/100). ${rsiVal !== null ? `RSI en ${rsiVal.toFixed(1)}.` : ''} ` +
    `La confirmación llegaría con ${levelWord} acompañada de volumen.`;

  // Reference longRef to avoid unused warnings (and for possible future use)
  void longRef;

  return {
    trend,
    trendStrength,
    bias,
    score,
    rating,
    rsi: rsiVal,
    macd: { line: macdLine, signal: macdSignal, hist: macdHist, prevHist, state: macdState },
    ema20,
    ema50,
    ema200,
    sma20,
    atr: atrVal,
    atrPct: atrVal !== null && price ? (atrVal / price) * 100 : null,
    volumeRatio,
    support: supports,
    resistance: resistances,
    highPeriod,
    lowPeriod,
    rangePosition,
    bb: { upper: bbUpper, lower: bbLower, middle: bbMiddle, state: bbState },
    stoch: { k: stochK, d: stochD },
    signals,
    summary,
  };
}

export function buildPulseContext(
  meta: { symbol: string; name: string; timeframe: Timeframe; currency: string },
  price: number,
  changePercent: number,
  analysis: MarketAnalysis,
): PulseContext {
  return {
    symbol: meta.symbol,
    name: meta.name,
    timeframe: meta.timeframe,
    currency: meta.currency,
    price,
    changePercent,
    trend: analysis.trend,
    trendStrength: analysis.trendStrength,
    bias: analysis.bias,
    score: analysis.score,
    rating: analysis.rating,
    rsi: analysis.rsi,
    macdState: analysis.macd.state,
    macdHist: analysis.macd.hist,
    ema20: analysis.ema20,
    ema50: analysis.ema50,
    ema200: analysis.ema200,
    atr: analysis.atr,
    atrPct: analysis.atrPct,
    volumeRatio: analysis.volumeRatio,
    support: analysis.support,
    resistance: analysis.resistance,
    highPeriod: analysis.highPeriod,
    lowPeriod: analysis.lowPeriod,
    rangePosition: analysis.rangePosition,
    bbState: analysis.bb.state,
    bbUpper: analysis.bb.upper,
    bbLower: analysis.bb.lower,
    stochK: analysis.stoch.k,
    stochD: analysis.stoch.d,
    signals: analysis.signals,
    summary: analysis.summary,
  };
}

export function buildBriefMessage(
  name: string,
  symbol: string,
  timeframe: string,
  price: number,
  changePercent: number,
  analysis: MarketAnalysis,
): string {
  const trendWord = analysis.trend.toLowerCase();
  const lines: string[] = [];
  lines.push(
    `He cargado **${name} (${symbol})** en ${timeframe}. Precio **${formatPrice(price)}** (${formatPercent(changePercent)}).`,
  );
  lines.push('');
  lines.push(
    `Mi lectura rápida: sesgo **${analysis.bias.toLowerCase()}** con score **${analysis.score}/100** (${analysis.rating.toLowerCase()}). La estructura es ${trendWord}${
      analysis.rsi !== null ? ` y el RSI(14) está en ${analysis.rsi.toFixed(1)}` : ''
    }.`,
  );
  lines.push('');
  lines.push(`- **Soporte cercano:** ${formatPrice(analysis.support[0])}`);
  lines.push(`- **Resistencia cercana:** ${formatPrice(analysis.resistance[0])}`);
  lines.push(`- **Volatilidad (ATR 14):** ${analysis.atrPct !== null ? analysis.atrPct.toFixed(2) + ' %' : '—'}`);
  lines.push('');
  lines.push('Pregúntame por niveles, escenarios de entrada, riesgo o noticias. También puedes usar los accesos rápidos.');
  return lines.join('\n');
}
