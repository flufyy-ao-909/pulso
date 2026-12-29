import type { Candle } from '../types';
import { formatCompact, formatPrice } from './format';

export type IndicatorId =
  | 'volume'
  | 'volumeProfile'
  | 'ema20'
  | 'ema50'
  | 'ema200'
  | 'sma20'
  | 'bb'
  | 'vwap'
  | 'supertrend'
  | 'ichimoku'
  | 'psar'
  | 'donchian'
  | 'keltner'
  | 'pivots'
  | 'rsi'
  | 'macd'
  | 'stoch'
  | 'stochRsi'
  | 'atr'
  | 'adx'
  | 'cci'
  | 'williamsR'
  | 'obv'
  | 'mfi'
  | 'ao'
  | 'roc'
  | 'strategyEma'
  | 'strategyMacd'
  | 'strategyRsi';

export type IndicatorGroup = 'Tendencia' | 'Volumen' | 'Osciladores' | 'Estrategias';

export const INDICATOR_GROUPS: IndicatorGroup[] = ['Tendencia', 'Volumen', 'Osciladores', 'Estrategias'];

export interface IndicatorConfig {
  id: IndicatorId;
  period?: number;
  period2?: number;
  period3?: number;
  color?: string;
  variant?: string;
}

export interface IndicatorParam {
  key: 'period' | 'period2' | 'period3';
  label: string;
  min: number;
  max: number;
}

export interface IndicatorVariant {
  value: string;
  label: string;
}

export interface IndicatorDef {
  id: IndicatorId;
  name: string;
  shortName: string;
  description: string;
  pane: 'main' | 'sub';
  group: IndicatorGroup;
  color: string;
  defaults: { period?: number; period2?: number; period3?: number; variant?: string; color: string };
  params: IndicatorParam[];
  variants?: IndicatorVariant[];
}

export const INDICATOR_DEFS: IndicatorDef[] = [
  /* ----------------------------- Tendencia ----------------------------- */
  {
    id: 'ema20',
    name: 'EMA 20',
    shortName: 'EMA',
    description: 'Media móvil exponencial de 20 periodos.',
    pane: 'main',
    group: 'Tendencia',
    color: '#f5c451',
    defaults: { period: 20, color: '#f5c451' },
    params: [{ key: 'period', label: 'Periodo', min: 2, max: 400 }],
  },
  {
    id: 'ema50',
    name: 'EMA 50',
    shortName: 'EMA',
    description: 'Media móvil exponencial de 50 periodos.',
    pane: 'main',
    group: 'Tendencia',
    color: '#38bdf8',
    defaults: { period: 50, color: '#38bdf8' },
    params: [{ key: 'period', label: 'Periodo', min: 2, max: 400 }],
  },
  {
    id: 'ema200',
    name: 'EMA 200',
    shortName: 'EMA',
    description: 'Media móvil exponencial de 200 periodos.',
    pane: 'main',
    group: 'Tendencia',
    color: '#c084fc',
    defaults: { period: 200, color: '#c084fc' },
    params: [{ key: 'period', label: 'Periodo', min: 5, max: 600 }],
  },
  {
    id: 'sma20',
    name: 'SMA 20',
    shortName: 'SMA',
    description: 'Media móvil simple de 20 periodos.',
    pane: 'main',
    group: 'Tendencia',
    color: '#fb923c',
    defaults: { period: 20, color: '#fb923c' },
    params: [{ key: 'period', label: 'Periodo', min: 2, max: 400 }],
  },
  {
    id: 'bb',
    name: 'Bandas de Bollinger',
    shortName: 'BB',
    description: 'Bandas de desviación estándar alrededor de una SMA.',
    pane: 'main',
    group: 'Tendencia',
    color: '#8b9bb4',
    defaults: { period: 20, period2: 2, color: '#8b9bb4' },
    params: [
      { key: 'period', label: 'Periodo', min: 5, max: 200 },
      { key: 'period2', label: 'Desviaciones', min: 1, max: 5 },
    ],
  },
  {
    id: 'vwap',
    name: 'VWAP',
    shortName: 'VWAP',
    description: 'Precio medio ponderado por volumen (anclado a la sesión en intradía).',
    pane: 'main',
    group: 'Tendencia',
    color: '#f472b6',
    defaults: { color: '#f472b6' },
    params: [],
  },
  {
    id: 'supertrend',
    name: 'Supertrend',
    shortName: 'ST',
    description: 'Seguimiento de tendencia con ATR: línea verde en compras y roja en ventas.',
    pane: 'main',
    group: 'Tendencia',
    color: '#22c58b',
    defaults: { period: 10, period2: 3, color: '#22c58b' },
    params: [
      { key: 'period', label: 'Periodo ATR', min: 2, max: 50 },
      { key: 'period2', label: 'Multiplicador', min: 1, max: 10 },
    ],
  },
  {
    id: 'ichimoku',
    name: 'Nube de Ichimoku',
    shortName: 'Ichimoku',
    description: 'Tenkan, Kijun, Senkou A/B (nube en tiempo actual) y Chikou desplazado.',
    pane: 'main',
    group: 'Tendencia',
    color: '#60a5fa',
    defaults: { period: 9, period2: 26, period3: 52, color: '#60a5fa' },
    params: [
      { key: 'period', label: 'Conversión', min: 2, max: 60 },
      { key: 'period2', label: 'Base', min: 3, max: 120 },
      { key: 'period3', label: 'Span B', min: 5, max: 240 },
    ],
  },
  {
    id: 'psar',
    name: 'Parabolic SAR',
    shortName: 'PSAR',
    description: 'Puntos de giro y stop dinámico (paso 0,02; máximo 0,2).',
    pane: 'main',
    group: 'Tendencia',
    color: '#f59e0b',
    defaults: { color: '#f59e0b' },
    params: [],
  },
  {
    id: 'donchian',
    name: 'Canales de Donchian',
    shortName: 'DC',
    description: 'Máximo y mínimo de los últimos N periodos con línea media.',
    pane: 'main',
    group: 'Tendencia',
    color: '#a78bfa',
    defaults: { period: 20, color: '#a78bfa' },
    params: [{ key: 'period', label: 'Periodo', min: 5, max: 200 }],
  },
  {
    id: 'keltner',
    name: 'Canales de Keltner',
    shortName: 'KC',
    description: 'EMA con bandas a una distancia de ATR.',
    pane: 'main',
    group: 'Tendencia',
    color: '#38bdf8',
    defaults: { period: 20, period2: 2, color: '#38bdf8' },
    params: [
      { key: 'period', label: 'Periodo', min: 5, max: 200 },
      { key: 'period2', label: 'Multiplicador ATR', min: 1, max: 6 },
    ],
  },
  {
    id: 'pivots',
    name: 'Puntos pivote clásicos',
    shortName: 'Pivotes',
    description: 'P, R1–R3 y S1–S3 calculados con la sesión anterior (intradía) o la vela previa.',
    pane: 'main',
    group: 'Tendencia',
    color: '#f59e0b',
    defaults: { color: '#f59e0b' },
    params: [],
  },

  /* ----------------------------- Volumen ------------------------------- */
  {
    id: 'volume',
    name: 'Volumen',
    shortName: 'Vol',
    description: 'Volumen de cada vela en el panel principal.',
    pane: 'main',
    group: 'Volumen',
    color: '#64748b',
    defaults: { color: '#64748b' },
    params: [],
  },
  {
    id: 'volumeProfile',
    name: 'Perfil de volumen',
    shortName: 'VP',
    description: 'Histograma de volumen por precio con POC y área de valor (VAH/VAL).',
    pane: 'main',
    group: 'Volumen',
    color: '#38bdf8',
    defaults: { period: 150, period2: 24, period3: 70, variant: 'visible', color: '#38bdf8' },
    params: [
      { key: 'period', label: 'Velas (modo fijo)', min: 30, max: 500 },
      { key: 'period2', label: 'Filas', min: 8, max: 60 },
      { key: 'period3', label: 'Área de valor %', min: 50, max: 95 },
    ],
    variants: [
      { value: 'visible', label: 'Rango visible' },
      { value: 'fixed', label: 'Últimas N velas' },
    ],
  },
  {
    id: 'obv',
    name: 'OBV',
    shortName: 'OBV',
    description: 'On-Balance Volume: volumen acumulado según la dirección del cierre.',
    pane: 'sub',
    group: 'Volumen',
    color: '#38bdf8',
    defaults: { color: '#38bdf8' },
    params: [],
  },
  {
    id: 'mfi',
    name: 'MFI',
    shortName: 'MFI',
    description: 'Índice de flujo de dinero (volumen + precio) con guías en 80 y 20.',
    pane: 'sub',
    group: 'Volumen',
    color: '#f472b6',
    defaults: { period: 14, color: '#f472b6' },
    params: [{ key: 'period', label: 'Periodo', min: 2, max: 100 }],
  },

  /* ---------------------------- Osciladores ---------------------------- */
  {
    id: 'rsi',
    name: 'RSI',
    shortName: 'RSI',
    description: 'Índice de fuerza relativa con guías de sobrecompra y sobreventa.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#c084fc',
    defaults: { period: 14, color: '#c084fc' },
    params: [{ key: 'period', label: 'Periodo', min: 2, max: 100 }],
  },
  {
    id: 'macd',
    name: 'MACD',
    shortName: 'MACD',
    description: 'Convergencia/divergencia de medias móviles con señal e histograma.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#60a5fa',
    defaults: { period: 12, period2: 26, period3: 9, color: '#60a5fa' },
    params: [
      { key: 'period', label: 'Rápida', min: 2, max: 60 },
      { key: 'period2', label: 'Lenta', min: 3, max: 120 },
      { key: 'period3', label: 'Señal', min: 2, max: 40 },
    ],
  },
  {
    id: 'stoch',
    name: 'Estocástico',
    shortName: 'Estoc.',
    description: 'Oscilador estocástico lento %K y %D.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#60a5fa',
    defaults: { period: 14, period2: 3, color: '#60a5fa' },
    params: [
      { key: 'period', label: 'Periodo %K', min: 2, max: 100 },
      { key: 'period2', label: 'Suavizado', min: 1, max: 20 },
    ],
  },
  {
    id: 'stochRsi',
    name: 'Estocástico del RSI',
    shortName: 'Stoch RSI',
    description: 'Estocástico aplicado al RSI, con %K y %D entre 0 y 100.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#a78bfa',
    defaults: { period: 14, period2: 14, period3: 3, color: '#a78bfa' },
    params: [
      { key: 'period', label: 'Periodo RSI', min: 2, max: 60 },
      { key: 'period2', label: 'Periodo estocástico', min: 2, max: 60 },
      { key: 'period3', label: 'Suavizado %K', min: 1, max: 10 },
    ],
  },
  {
    id: 'adx',
    name: 'ADX / DMI',
    shortName: 'ADX',
    description: 'Fuerza de la tendencia (ADX) con líneas +DI y −DI.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#22c58b',
    defaults: { period: 14, color: '#22c58b' },
    params: [{ key: 'period', label: 'Periodo', min: 2, max: 100 }],
  },
  {
    id: 'atr',
    name: 'ATR',
    shortName: 'ATR',
    description: 'Average True Range: mide la volatilidad del activo.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#f59e0b',
    defaults: { period: 14, color: '#f59e0b' },
    params: [{ key: 'period', label: 'Periodo', min: 2, max: 100 }],
  },
  {
    id: 'cci',
    name: 'CCI',
    shortName: 'CCI',
    description: 'Índice de canal de materias primas con guías en +100 y −100.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#f472b6',
    defaults: { period: 20, color: '#f472b6' },
    params: [{ key: 'period', label: 'Periodo', min: 5, max: 100 }],
  },
  {
    id: 'williamsR',
    name: 'Williams %R',
    shortName: '%R',
    description: 'Oscilador de Williams entre 0 y −100 con guías en −20 y −80.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#34d399',
    defaults: { period: 14, color: '#34d399' },
    params: [{ key: 'period', label: 'Periodo', min: 2, max: 100 }],
  },
  {
    id: 'ao',
    name: 'Awesome Oscillator',
    shortName: 'AO',
    description: 'Diferencia entre SMA(5) y SMA(34) del precio medio (máximo + mínimo) / 2.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#22c58b',
    defaults: { color: '#22c58b' },
    params: [],
  },
  {
    id: 'roc',
    name: 'ROC',
    shortName: 'ROC',
    description: 'Tasa de cambio porcentual respecto a N periodos atrás.',
    pane: 'sub',
    group: 'Osciladores',
    color: '#38bdf8',
    defaults: { period: 12, color: '#38bdf8' },
    params: [{ key: 'period', label: 'Periodo', min: 1, max: 100 }],
  },

  /* ---------------------------- Estrategias ---------------------------- */
  {
    id: 'strategyEma',
    name: 'Estrategia: cruce de EMAs',
    shortName: 'Cruce EMA',
    description: 'Compra (C) cuando la EMA rápida cruza sobre la lenta; venta (V) cuando cruza por debajo.',
    pane: 'main',
    group: 'Estrategias',
    color: '#22c58b',
    defaults: { period: 9, period2: 21, color: '#22c58b' },
    params: [
      { key: 'period', label: 'EMA rápida', min: 2, max: 200 },
      { key: 'period2', label: 'EMA lenta', min: 3, max: 400 },
    ],
  },
  {
    id: 'strategyMacd',
    name: 'Estrategia: cruce MACD',
    shortName: 'Cruce MACD',
    description: 'Compra (C) cuando el MACD cruza sobre su señal; venta (V) en el cruce contrario.',
    pane: 'main',
    group: 'Estrategias',
    color: '#60a5fa',
    defaults: { period: 12, period2: 26, period3: 9, color: '#60a5fa' },
    params: [
      { key: 'period', label: 'Rápida', min: 2, max: 60 },
      { key: 'period2', label: 'Lenta', min: 3, max: 120 },
      { key: 'period3', label: 'Señal', min: 2, max: 40 },
    ],
  },
  {
    id: 'strategyRsi',
    name: 'Estrategia: reversión RSI',
    shortName: 'Reversión RSI',
    description: 'Compra (C) cuando el RSI sale de sobreventa (cruza 30 al alza); venta (V) cuando sale de sobrecompra (cruza 70 a la baja).',
    pane: 'main',
    group: 'Estrategias',
    color: '#c084fc',
    defaults: { period: 14, color: '#c084fc' },
    params: [{ key: 'period', label: 'Periodo RSI', min: 2, max: 100 }],
  },
];

export const INDICATOR_DEF_MAP: Record<IndicatorId, IndicatorDef> = INDICATOR_DEFS.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<IndicatorId, IndicatorDef>,
);

export const DEFAULT_INDICATORS: IndicatorConfig[] = [
  { id: 'volume' },
  { id: 'ema20' },
  { id: 'ema50' },
];

export interface ResolvedIndicator {
  id: IndicatorId;
  period: number;
  period2: number;
  period3: number;
  color: string;
  variant: string;
}

export function resolveIndicator(config: IndicatorConfig): ResolvedIndicator {
  const def = INDICATOR_DEF_MAP[config.id];
  return {
    id: config.id,
    period: config.period ?? def?.defaults.period ?? 0,
    period2: config.period2 ?? def?.defaults.period2 ?? 0,
    period3: config.period3 ?? def?.defaults.period3 ?? 0,
    color: config.color ?? def?.defaults.color ?? '#38bdf8',
    variant: config.variant ?? def?.defaults.variant ?? '',
  };
}

export function indicatorLabel(config: IndicatorConfig): string {
  const r = resolveIndicator(config);
  switch (r.id) {
    case 'volume':
      return 'Volumen';
    case 'volumeProfile':
      return `Perfil de volumen (${r.variant === 'fixed' ? `${r.period} velas` : 'visible'})`;
    case 'ema20':
    case 'ema50':
    case 'ema200':
      return `EMA ${r.period}`;
    case 'sma20':
      return `SMA ${r.period}`;
    case 'bb':
      return `BB ${r.period}, ${r.period2}`;
    case 'vwap':
      return 'VWAP';
    case 'supertrend':
      return `Supertrend ${r.period}, ${r.period2}`;
    case 'ichimoku':
      return `Ichimoku ${r.period}, ${r.period2}, ${r.period3}`;
    case 'psar':
      return 'Parabolic SAR';
    case 'donchian':
      return `Donchian ${r.period}`;
    case 'keltner':
      return `Keltner ${r.period}, ${r.period2}`;
    case 'pivots':
      return 'Puntos pivote';
    case 'rsi':
      return `RSI ${r.period}`;
    case 'macd':
      return `MACD ${r.period}, ${r.period2}, ${r.period3}`;
    case 'stoch':
      return `Estocástico ${r.period}, ${r.period2}`;
    case 'stochRsi':
      return `Estoc. RSI ${r.period}, ${r.period2}, ${r.period3}`;
    case 'atr':
      return `ATR ${r.period}`;
    case 'adx':
      return `ADX ${r.period}`;
    case 'cci':
      return `CCI ${r.period}`;
    case 'williamsR':
      return `Williams %R ${r.period}`;
    case 'obv':
      return 'OBV';
    case 'mfi':
      return `MFI ${r.period}`;
    case 'ao':
      return 'Awesome Oscillator';
    case 'roc':
      return `ROC ${r.period}`;
    case 'strategyEma':
      return `Cruce EMA ${r.period}/${r.period2}`;
    case 'strategyMacd':
      return `Cruce MACD ${r.period}, ${r.period2}, ${r.period3}`;
    case 'strategyRsi':
      return `Reversión RSI ${r.period}`;
    default:
      return config.id;
  }
}

export function indicatorSignature(configs: IndicatorConfig[]): string {
  return configs
    .map((c) => {
      const r = resolveIndicator(c);
      return `${r.id}:${r.period}:${r.period2}:${r.period3}:${r.color}:${r.variant}`;
    })
    .join('|');
}

/* ------------------------------------------------------------------ */
/* Math                                                                */
/* ------------------------------------------------------------------ */

export function sma(values: number[], period: number): Array<number | null> {
  const out = new Array<number | null>(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): Array<number | null> {
  const out = new Array<number | null>(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(values: number[], period = 14): Array<number | null> {
  const out = new Array<number | null>(values.length).fill(null);
  if (period <= 0 || values.length < period + 1) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i += 1) {
    const diff = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function macd(
  values: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9,
): { macd: Array<number | null>; signal: Array<number | null>; hist: Array<number | null> } {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const macdLine: Array<number | null> = values.map((_, i) => {
    const f = fastEma[i];
    const s = slowEma[i];
    return f !== null && s !== null ? f - s : null;
  });
  const firstIndex = macdLine.findIndex((v) => v !== null);
  const signalLine: Array<number | null> = new Array(values.length).fill(null);
  if (firstIndex >= 0) {
    const compact = macdLine.slice(firstIndex).map((v) => v as number);
    const signalCompact = ema(compact, signalPeriod);
    for (let i = 0; i < signalCompact.length; i += 1) {
      signalLine[firstIndex + i] = signalCompact[i];
    }
  }
  const hist: Array<number | null> = macdLine.map((v, i) => {
    const s = signalLine[i];
    return v !== null && s !== null ? v - s : null;
  });
  return { macd: macdLine, signal: signalLine, hist };
}

export function bollinger(
  values: number[],
  period = 20,
  mult = 2,
): { upper: Array<number | null>; middle: Array<number | null>; lower: Array<number | null> } {
  const middle = sma(values, period);
  const upper = new Array<number | null>(values.length).fill(null);
  const lower = new Array<number | null>(values.length).fill(null);
  if (period <= 0) return { upper, middle, lower };
  for (let i = period - 1; i < values.length; i += 1) {
    const mean = middle[i] as number;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const d = values[j] - mean;
      variance += d * d;
    }
    const std = Math.sqrt(variance / period);
    upper[i] = mean + std * mult;
    lower[i] = mean - std * mult;
  }
  return { upper, middle, lower };
}

export function atr(candles: Candle[], period = 14): Array<number | null> {
  const out = new Array<number | null>(candles.length).fill(null);
  if (period <= 0 || candles.length < period + 1) return out;
  const trs: number[] = [0];
  for (let i = 1; i < candles.length; i += 1) {
    const c = candles[i];
    const prev = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev)));
  }
  let prevAtr = trs.slice(1, period + 1).reduce((a, b) => a + b, 0) / period;
  out[period] = prevAtr;
  for (let i = period + 1; i < candles.length; i += 1) {
    prevAtr = (prevAtr * (period - 1) + trs[i]) / period;
    out[i] = prevAtr;
  }
  return out;
}

export function stochastic(
  candles: Candle[],
  period = 14,
  smooth = 3,
): { k: Array<number | null>; d: Array<number | null>; rawK: Array<number | null> } {
  const rawK = new Array<number | null>(candles.length).fill(null);
  for (let i = period - 1; i < candles.length; i += 1) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      hh = Math.max(hh, candles[j].high);
      ll = Math.min(ll, candles[j].low);
    }
    rawK[i] = hh === ll ? 50 : ((candles[i].close - ll) / (hh - ll)) * 100;
  }
  const firstIdx = rawK.findIndex((v) => v !== null);
  const k: Array<number | null> = new Array(candles.length).fill(null);
  if (firstIdx >= 0) {
    const compact = rawK.slice(firstIdx).map((v) => v as number);
    const smoothed = sma(compact, smooth);
    for (let i = 0; i < smoothed.length; i += 1) k[firstIdx + i] = smoothed[i];
  }
  const firstK = k.findIndex((v) => v !== null);
  const d: Array<number | null> = new Array(candles.length).fill(null);
  if (firstK >= 0) {
    const compact = k.slice(firstK).map((v) => v as number);
    const dCompact = sma(compact, 3);
    for (let i = 0; i < dCompact.length; i += 1) d[firstK + i] = dCompact[i];
  }
  return { k, d, rawK };
}

export function vwap(candles: Candle[], anchored = true): Array<number | null> {
  const out = new Array<number | null>(candles.length).fill(null);
  if (!candles.length) return out;
  if (anchored) {
    let day = -1;
    let cumPV = 0;
    let cumV = 0;
    let sumTP = 0;
    let count = 0;
    for (let i = 0; i < candles.length; i += 1) {
      const c = candles[i];
      const currentDay = Math.floor(c.time / 86400);
      if (currentDay !== day) {
        day = currentDay;
        cumPV = 0;
        cumV = 0;
        sumTP = 0;
        count = 0;
      }
      const tp = (c.high + c.low + c.close) / 3;
      sumTP += tp;
      count += 1;
      if (c.volume > 0) {
        cumPV += tp * c.volume;
        cumV += c.volume;
      }
      out[i] = cumV > 0 ? cumPV / cumV : sumTP / count;
    }
    return out;
  }
  let cumPV = 0;
  let cumV = 0;
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const tp = (c.high + c.low + c.close) / 3;
    cumPV += tp * c.volume;
    cumV += c.volume;
    if (i >= 20) {
      const old = candles[i - 20];
      const oldTp = (old.high + old.low + old.close) / 3;
      cumPV -= oldTp * old.volume;
      cumV -= old.volume;
    }
    if (c.volume > 0 && cumV > 0) {
      out[i] = cumPV / cumV;
    } else {
      const start = Math.max(0, i - 19);
      let s = 0;
      let n = 0;
      for (let j = start; j <= i; j += 1) {
        const cc = candles[j];
        s += (cc.high + cc.low + cc.close) / 3;
        n += 1;
      }
      out[i] = s / n;
    }
  }
  return out;
}

export function supertrend(
  candles: Candle[],
  period = 10,
  multiplier = 3,
): { line: Array<number | null>; dir: number[] } {
  const n = candles.length;
  const line = new Array<number | null>(n).fill(null);
  const dir: number[] = new Array(n).fill(1);
  const atrValues = atr(candles, period);
  let prevUpper = Infinity;
  let prevLower = -Infinity;
  let trend = 1;
  let started = false;
  let prevClose = 0;
  for (let i = 0; i < n; i += 1) {
    const a = atrValues[i];
    if (a === null) continue;
    const c = candles[i];
    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + multiplier * a;
    const basicLower = hl2 - multiplier * a;
    if (!started) {
      prevUpper = basicUpper;
      prevLower = basicLower;
      trend = c.close >= hl2 ? 1 : -1;
      started = true;
    } else {
      const finalUpper = basicUpper < prevUpper || prevClose > prevUpper ? basicUpper : prevUpper;
      const finalLower = basicLower > prevLower || prevClose < prevLower ? basicLower : prevLower;
      if (trend === 1 && c.close < finalLower) trend = -1;
      else if (trend === -1 && c.close > finalUpper) trend = 1;
      prevUpper = finalUpper;
      prevLower = finalLower;
    }
    dir[i] = trend;
    line[i] = trend === 1 ? prevLower : prevUpper;
    prevClose = c.close;
  }
  return { line, dir };
}

export function ichimoku(
  candles: Candle[],
  conversion = 9,
  base = 26,
  spanBPeriod = 52,
): {
  tenkan: Array<number | null>;
  kijun: Array<number | null>;
  spanA: Array<number | null>;
  spanB: Array<number | null>;
  chikou: Array<number | null>;
} {
  const n = candles.length;
  const mid = (period: number): Array<number | null> => {
    const out = new Array<number | null>(n).fill(null);
    for (let i = period - 1; i < n; i += 1) {
      let hh = -Infinity;
      let ll = Infinity;
      for (let j = i - period + 1; j <= i; j += 1) {
        hh = Math.max(hh, candles[j].high);
        ll = Math.min(ll, candles[j].low);
      }
      out[i] = (hh + ll) / 2;
    }
    return out;
  };
  const tenkan = mid(conversion);
  const kijun = mid(base);
  const spanBRaw = mid(spanBPeriod);
  const spanA: Array<number | null> = new Array(n).fill(null);
  const spanB: Array<number | null> = new Array(n).fill(null);
  const chikou: Array<number | null> = new Array(n).fill(null);
  for (let i = 0; i < n; i += 1) {
    if (tenkan[i] !== null && kijun[i] !== null) spanA[i] = ((tenkan[i] as number) + (kijun[i] as number)) / 2;
    spanB[i] = spanBRaw[i];
    if (i - base >= 0) chikou[i - base] = candles[i].close;
  }
  return { tenkan, kijun, spanA, spanB, chikou };
}

export function psar(candles: Candle[], step = 0.02, max = 0.2): Array<number | null> {
  const n = candles.length;
  const out = new Array<number | null>(n).fill(null);
  if (n < 2) return out;
  let bull = candles[1].close >= candles[0].close;
  let af = step;
  let ep = bull ? Math.max(candles[0].high, candles[1].high) : Math.min(candles[0].low, candles[1].low);
  let value = bull ? Math.min(candles[0].low, candles[1].low) : Math.max(candles[0].high, candles[1].high);
  out[0] = value;
  for (let i = 1; i < n; i += 1) {
    const c = candles[i];
    value += af * (ep - value);
    if (bull) {
      value = Math.min(value, candles[i - 1].low, i >= 2 ? candles[i - 2].low : candles[i - 1].low);
      if (c.low < value) {
        bull = false;
        value = ep;
        ep = c.low;
        af = step;
      } else if (c.high > ep) {
        ep = c.high;
        af = Math.min(max, af + step);
      }
    } else {
      value = Math.max(value, candles[i - 1].high, i >= 2 ? candles[i - 2].high : candles[i - 1].high);
      if (c.high > value) {
        bull = true;
        value = ep;
        ep = c.high;
        af = step;
      } else if (c.low < ep) {
        ep = c.low;
        af = Math.min(max, af + step);
      }
    }
    out[i] = value;
  }
  return out;
}

export function donchian(
  candles: Candle[],
  period = 20,
): { upper: Array<number | null>; middle: Array<number | null>; lower: Array<number | null> } {
  const n = candles.length;
  const upper = new Array<number | null>(n).fill(null);
  const lower = new Array<number | null>(n).fill(null);
  const middle = new Array<number | null>(n).fill(null);
  for (let i = period - 1; i < n; i += 1) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      hh = Math.max(hh, candles[j].high);
      ll = Math.min(ll, candles[j].low);
    }
    upper[i] = hh;
    lower[i] = ll;
    middle[i] = (hh + ll) / 2;
  }
  return { upper, middle, lower };
}

export function keltner(
  candles: Candle[],
  period = 20,
  mult = 2,
): { upper: Array<number | null>; middle: Array<number | null>; lower: Array<number | null> } {
  const closes = candles.map((c) => c.close);
  const middle = ema(closes, period);
  const atrValues = atr(candles, period);
  const n = candles.length;
  const upper = new Array<number | null>(n).fill(null);
  const lower = new Array<number | null>(n).fill(null);
  for (let i = 0; i < n; i += 1) {
    const m = middle[i];
    const a = atrValues[i];
    if (m !== null && a !== null) {
      upper[i] = m + a * mult;
      lower[i] = m - a * mult;
    }
  }
  return { upper, middle, lower };
}

export interface PivotSet {
  p: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
}

/** Pivotes clásicos: sesión UTC anterior en intradía; vela previa en diario o superior. */
export function pivotPoints(candles: Candle[], intraday: boolean): PivotSet | null {
  if (!candles.length) return null;
  let h = -Infinity;
  let l = Infinity;
  let c = 0;
  if (intraday) {
    const last = candles[candles.length - 1];
    const day = Math.floor(last.time / 86400);
    let i = candles.length - 1;
    while (i >= 0 && Math.floor(candles[i].time / 86400) === day) i -= 1;
    if (i < 0) return null;
    const prevDay = Math.floor(candles[i].time / 86400);
    c = candles[i].close;
    let j = i;
    while (j >= 0 && Math.floor(candles[j].time / 86400) === prevDay) {
      h = Math.max(h, candles[j].high);
      l = Math.min(l, candles[j].low);
      j -= 1;
    }
  } else {
    if (candles.length < 2) return null;
    const prev = candles[candles.length - 2];
    h = prev.high;
    l = prev.low;
    c = prev.close;
  }
  if (![h, l, c].every((v) => Number.isFinite(v)) || h <= l) return null;
  const p = (h + l + c) / 3;
  return {
    p,
    r1: 2 * p - l,
    s1: 2 * p - h,
    r2: p + (h - l),
    s2: p - (h - l),
    r3: h + 2 * (p - l),
    s3: l - 2 * (h - p),
  };
}

export function stochRsi(
  closes: number[],
  rsiPeriod = 14,
  stochPeriod = 14,
  smoothK = 3,
): { k: Array<number | null>; d: Array<number | null> } {
  const n = closes.length;
  const rsiValues = rsi(closes, rsiPeriod);
  const rawK = new Array<number | null>(n).fill(null);
  for (let i = 0; i < n; i += 1) {
    if (i < rsiPeriod + stochPeriod - 1) continue;
    let hh = -Infinity;
    let ll = Infinity;
    let valid = true;
    for (let j = i - stochPeriod + 1; j <= i; j += 1) {
      const v = rsiValues[j];
      if (v === null) {
        valid = false;
        break;
      }
      hh = Math.max(hh, v);
      ll = Math.min(ll, v);
    }
    if (!valid) continue;
    rawK[i] = hh === ll ? 50 : ((rsiValues[i] as number) - ll) / (hh - ll) * 100;
  }
  const k = new Array<number | null>(n).fill(null);
  const first = rawK.findIndex((v) => v !== null);
  if (first >= 0) {
    const compact = rawK.slice(first).map((v) => v as number);
    const smoothed = sma(compact, smoothK);
    for (let i = 0; i < smoothed.length; i += 1) k[first + i] = smoothed[i];
  }
  const d = new Array<number | null>(n).fill(null);
  const firstK = k.findIndex((v) => v !== null);
  if (firstK >= 0) {
    const compact = k.slice(firstK).map((v) => v as number);
    const dCompact = sma(compact, 3);
    for (let i = 0; i < dCompact.length; i += 1) d[firstK + i] = dCompact[i];
  }
  return { k, d };
}

export function adxFull(
  candles: Candle[],
  period = 14,
): { adx: Array<number | null>; plusDi: Array<number | null>; minusDi: Array<number | null> } {
  const n = candles.length;
  const adxOut = new Array<number | null>(n).fill(null);
  const plusOut = new Array<number | null>(n).fill(null);
  const minusOut = new Array<number | null>(n).fill(null);
  if (n < 2 * period + 1) return { adx: adxOut, plusDi: plusOut, minusDi: minusOut };
  let trSmooth = 0;
  let plusSmooth = 0;
  let minusSmooth = 0;
  const dxValues: number[] = [];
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
      plusOut[i] = plusDi;
      minusOut[i] = minusDi;
      const sum = plusDi + minusDi;
      const dx = sum === 0 ? 0 : (100 * Math.abs(plusDi - minusDi)) / sum;
      dxValues.push(dx);
      if (dxValues.length === period) adxOut[i] = dxValues.reduce((a, b) => a + b, 0) / period;
      else if (dxValues.length > period) {
        adxOut[i] = ((adxOut[i - 1] ?? (adxOut[i - 2] as number)) * (period - 1) + dx) / period;
      }
    }
  }
  return { adx: adxOut, plusDi: plusOut, minusDi: minusOut };
}

export function cci(candles: Candle[], period = 20): Array<number | null> {
  const n = candles.length;
  const out = new Array<number | null>(n).fill(null);
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  for (let i = period - 1; i < n; i += 1) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j += 1) sum += tp[j];
    const mean = sum / period;
    let dev = 0;
    for (let j = i - period + 1; j <= i; j += 1) dev += Math.abs(tp[j] - mean);
    const meanDev = dev / period;
    out[i] = meanDev === 0 ? 0 : (tp[i] - mean) / (0.015 * meanDev);
  }
  return out;
}

export function williamsR(candles: Candle[], period = 14): Array<number | null> {
  const n = candles.length;
  const out = new Array<number | null>(n).fill(null);
  for (let i = period - 1; i < n; i += 1) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      hh = Math.max(hh, candles[j].high);
      ll = Math.min(ll, candles[j].low);
    }
    out[i] = hh === ll ? -50 : ((hh - candles[i].close) / (hh - ll)) * -100;
  }
  return out;
}

export function obv(candles: Candle[]): Array<number | null> {
  const out = new Array<number | null>(candles.length).fill(null);
  let value = 0;
  for (let i = 0; i < candles.length; i += 1) {
    if (i > 0) {
      if (candles[i].close > candles[i - 1].close) value += candles[i].volume;
      else if (candles[i].close < candles[i - 1].close) value -= candles[i].volume;
    }
    out[i] = value;
  }
  return out;
}

export function mfi(candles: Candle[], period = 14): Array<number | null> {
  const n = candles.length;
  const out = new Array<number | null>(n).fill(null);
  if (n < period + 1) return out;
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  for (let i = period; i < n; i += 1) {
    let pos = 0;
    let neg = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const money = tp[j] * candles[j].volume;
      if (tp[j] > tp[j - 1]) pos += money;
      else if (tp[j] < tp[j - 1]) neg += money;
    }
    if (neg === 0) out[i] = pos === 0 ? 50 : 100;
    else out[i] = 100 - 100 / (1 + pos / neg);
  }
  return out;
}

export function awesomeOscillator(candles: Candle[]): Array<number | null> {
  const median = candles.map((c) => (c.high + c.low) / 2);
  const fast = sma(median, 5);
  const slow = sma(median, 34);
  return median.map((_, i) => {
    const f = fast[i];
    const s = slow[i];
    return f !== null && s !== null ? f - s : null;
  });
}

export function roc(values: number[], period = 12): Array<number | null> {
  const out = new Array<number | null>(values.length).fill(null);
  for (let i = period; i < values.length; i += 1) {
    const prev = values[i - period];
    out[i] = prev > 0 ? ((values[i] - prev) / prev) * 100 : null;
  }
  return out;
}

export function lastValue(values: Array<number | null>): number | null {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    if (values[i] !== null && Number.isFinite(values[i] as number)) return values[i] as number;
  }
  return null;
}

export function valueAtIndex(values: Array<number | null>, index: number): number | null {
  if (index < 0 || index >= values.length) return null;
  const v = values[index];
  return v !== null && Number.isFinite(v) ? v : null;
}

/* ------------------------------------------------------------------ */
/* Estrategias: marcadores de compra/venta                             */
/* ------------------------------------------------------------------ */

export interface ChartMarker {
  time: number;
  position: 'aboveBar' | 'belowBar';
  color: string;
  shape: 'arrowUp' | 'arrowDown';
  text: string;
}

function crossSeries(
  candles: Candle[],
  first: Array<number | null>,
  second: Array<number | null>,
  startIndex: number,
): ChartMarker[] {
  const markers: ChartMarker[] = [];
  for (let i = Math.max(1, startIndex); i < candles.length; i += 1) {
    const a0 = first[i - 1];
    const b0 = second[i - 1];
    const a1 = first[i];
    const b1 = second[i];
    if (a0 === null || b0 === null || a1 === null || b1 === null) continue;
    if (a0 <= b0 && a1 > b1) {
      markers.push({ time: candles[i].time, position: 'belowBar', color: '#22c58b', shape: 'arrowUp', text: 'C' });
    } else if (a0 >= b0 && a1 < b1) {
      markers.push({ time: candles[i].time, position: 'aboveBar', color: '#f2545b', shape: 'arrowDown', text: 'V' });
    }
  }
  return markers;
}

export function computeStrategyMarkers(configs: IndicatorConfig[], candles: Candle[]): ChartMarker[] {
  if (!candles.length) return [];
  const closes = candles.map((c) => c.close);
  const startIndex = Math.max(0, candles.length - 400);
  const markers: ChartMarker[] = [];
  for (const config of configs) {
    const r = resolveIndicator(config);
    if (r.id === 'strategyEma') {
      const fast = ema(closes, r.period);
      const slow = ema(closes, r.period2);
      markers.push(...crossSeries(candles, fast, slow, startIndex));
    } else if (r.id === 'strategyMacd') {
      const m = macd(closes, r.period, r.period2, r.period3);
      markers.push(...crossSeries(candles, m.macd, m.signal, startIndex));
    } else if (r.id === 'strategyRsi') {
      const values = rsi(closes, r.period);
      for (let i = Math.max(1, startIndex); i < candles.length; i += 1) {
        const prev = values[i - 1];
        const curr = values[i];
        if (prev === null || curr === null) continue;
        if (prev <= 30 && curr > 30) {
          markers.push({ time: candles[i].time, position: 'belowBar', color: '#22c58b', shape: 'arrowUp', text: 'C' });
        } else if (prev >= 70 && curr < 70) {
          markers.push({ time: candles[i].time, position: 'aboveBar', color: '#f2545b', shape: 'arrowDown', text: 'V' });
        }
      }
    }
  }
  markers.sort((a, b) => a.time - b.time);
  return markers.slice(-250);
}

/* ------------------------------------------------------------------ */
/* Leyenda                                                             */
/* ------------------------------------------------------------------ */

export interface IndicatorLegendRow {
  key: string;
  color: string;
  text: string;
}

function fmtOsc(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '—';
  const digits = Math.abs(v) >= 100 ? 2 : 4;
  return v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: digits });
}

export function indicatorLegendRows(
  configs: IndicatorConfig[],
  candles: Candle[],
  index: number,
): IndicatorLegendRow[] {
  const rows: IndicatorLegendRow[] = [];
  if (!candles.length) return rows;
  const i = Math.max(0, Math.min(candles.length - 1, index));
  const closes = candles.map((c) => c.close);
  for (const config of configs) {
    const r = resolveIndicator(config);
    let text = '';
    switch (r.id) {
      case 'volume':
        text = `Vol ${formatCompact(candles[i].volume)}`;
        break;
      case 'volumeProfile':
        text = `Perfil vol. · ${r.variant === 'fixed' ? `${r.period} velas` : 'visible'} · ${r.period2} filas · VA ${r.period3} %`;
        break;
      case 'ema20':
      case 'ema50':
      case 'ema200':
        text = `EMA ${r.period} ${formatPrice(valueAtIndex(ema(closes, r.period), i))}`;
        break;
      case 'sma20':
        text = `SMA ${r.period} ${formatPrice(valueAtIndex(sma(closes, r.period), i))}`;
        break;
      case 'bb': {
        const b = bollinger(closes, r.period, r.period2);
        text = `BB ${r.period} ${r.period2} ${formatPrice(valueAtIndex(b.upper, i))} ${formatPrice(valueAtIndex(b.middle, i))} ${formatPrice(valueAtIndex(b.lower, i))}`;
        break;
      }
      case 'vwap':
        text = `VWAP ${formatPrice(valueAtIndex(vwap(candles, true), i))}`;
        break;
      case 'supertrend': {
        const st = supertrend(candles, r.period, r.period2);
        text = `Supertrend ${r.period}, ${r.period2} ${formatPrice(valueAtIndex(st.line, i))}`;
        break;
      }
      case 'ichimoku': {
        const ich = ichimoku(candles, r.period, r.period2, r.period3);
        text = `Ichimoku ${formatPrice(valueAtIndex(ich.tenkan, i))} ${formatPrice(valueAtIndex(ich.kijun, i))} ${formatPrice(valueAtIndex(ich.spanA, i))} ${formatPrice(valueAtIndex(ich.spanB, i))}`;
        break;
      }
      case 'psar':
        text = `PSAR ${formatPrice(valueAtIndex(psar(candles), i))}`;
        break;
      case 'donchian': {
        const dc = donchian(candles, r.period);
        text = `Donchian ${r.period} ${formatPrice(valueAtIndex(dc.upper, i))} ${formatPrice(valueAtIndex(dc.middle, i))} ${formatPrice(valueAtIndex(dc.lower, i))}`;
        break;
      }
      case 'keltner': {
        const kc = keltner(candles, r.period, r.period2);
        text = `Keltner ${r.period}, ${r.period2} ${formatPrice(valueAtIndex(kc.upper, i))} ${formatPrice(valueAtIndex(kc.middle, i))} ${formatPrice(valueAtIndex(kc.lower, i))}`;
        break;
      }
      case 'pivots': {
        const pv = pivotPoints(candles.slice(0, i + 1), true) ?? pivotPoints(candles.slice(0, i + 1), false);
        text = pv
          ? `Pivotes P ${formatPrice(pv.p)} · R1 ${formatPrice(pv.r1)} · S1 ${formatPrice(pv.s1)}`
          : 'Pivotes —';
        break;
      }
      case 'rsi':
        text = `RSI ${r.period} ${fmtOsc(valueAtIndex(rsi(closes, r.period), i))}`;
        break;
      case 'macd': {
        const m = macd(closes, r.period, r.period2, r.period3);
        text = `MACD ${r.period} ${r.period2} ${r.period3} ${fmtOsc(valueAtIndex(m.macd, i))} ${fmtOsc(valueAtIndex(m.signal, i))} ${fmtOsc(valueAtIndex(m.hist, i))}`;
        break;
      }
      case 'stoch': {
        const st = stochastic(candles, r.period, r.period2);
        text = `Estoc ${r.period} ${r.period2} K ${fmtOsc(valueAtIndex(st.k, i))} D ${fmtOsc(valueAtIndex(st.d, i))}`;
        break;
      }
      case 'stochRsi': {
        const sr = stochRsi(closes, r.period, r.period2, r.period3);
        text = `Estoc. RSI ${r.period} ${r.period2} K ${fmtOsc(valueAtIndex(sr.k, i))} D ${fmtOsc(valueAtIndex(sr.d, i))}`;
        break;
      }
      case 'atr':
        text = `ATR ${r.period} ${formatPrice(valueAtIndex(atr(candles, r.period), i))}`;
        break;
      case 'adx': {
        const a = adxFull(candles, r.period);
        text = `ADX ${r.period} ${fmtOsc(valueAtIndex(a.adx, i))} +DI ${fmtOsc(valueAtIndex(a.plusDi, i))} −DI ${fmtOsc(valueAtIndex(a.minusDi, i))}`;
        break;
      }
      case 'cci':
        text = `CCI ${r.period} ${fmtOsc(valueAtIndex(cci(candles, r.period), i))}`;
        break;
      case 'williamsR':
        text = `%R ${r.period} ${fmtOsc(valueAtIndex(williamsR(candles, r.period), i))}`;
        break;
      case 'obv':
        text = `OBV ${formatCompact(valueAtIndex(obv(candles), i))}`;
        break;
      case 'mfi':
        text = `MFI ${r.period} ${fmtOsc(valueAtIndex(mfi(candles, r.period), i))}`;
        break;
      case 'ao':
        text = `AO ${fmtOsc(valueAtIndex(awesomeOscillator(candles), i))}`;
        break;
      case 'roc':
        text = `ROC ${r.period} ${fmtOsc(valueAtIndex(roc(closes, r.period), i))} %`;
        break;
      case 'strategyEma':
      case 'strategyMacd':
      case 'strategyRsi':
        text = `${indicatorLabel(config)} · señales C/V en el gráfico`;
        break;
      default:
        text = indicatorLabel(config);
    }
    rows.push({ key: config.id, color: r.color, text });
  }
  return rows;
}
