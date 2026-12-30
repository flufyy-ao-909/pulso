export type Category = 'crypto' | 'stock' | 'etf' | 'index' | 'forex' | 'commodity';

export interface Instrument {
  symbol: string;
  name: string;
  exchange: string;
  category: Category;
  currency?: string;
  binance?: boolean;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Quote {
  symbol: string;
  name?: string;
  category?: Category;
  exchange?: string;
  currency?: string;
  source?: string;
  price: number;
  change: number;
  changePercent: number;
  open?: number;
  high?: number;
  low?: number;
  prevClose?: number;
  volume?: number;
  quoteVolume?: number;
  high52?: number | null;
  low52?: number | null;
  /** Instante (segundos) del último precio de mercado; sirve para saber a qué vela pertenece. */
  quoteTime?: number;
  updatedAt?: number;
}

export interface MarketData {
  symbol: string;
  name: string;
  displaySymbol?: string;
  exchange: string;
  category: Category;
  currency: string;
  source: string;
  candles: Candle[];
  quote: Quote;
  updatedAt: number;
}

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D' | '1W' | '1M';

export const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'];

export type ChartType = 'candles' | 'heikin' | 'line' | 'area' | 'bars';

export type Tool =
  | 'cursor'
  | 'trend'
  | 'ray'
  | 'hline'
  | 'vline'
  | 'rect'
  | 'channel'
  | 'fib'
  | 'longPos'
  | 'shortPos'
  | 'text'
  | 'measure';

export type DrawTool = Exclude<Tool, 'cursor'>;

export interface DrawingPoint {
  time: number;
  price: number;
}

export interface Drawing {
  id: string;
  symbol: string;
  type: DrawTool;
  points: DrawingPoint[];
  text?: string;
  color: string;
}

export interface Alert {
  id: string;
  symbol: string;
  name: string;
  condition: 'above' | 'below';
  price: number;
  createdAt: number;
  triggeredAt?: number;
  triggeredPrice?: number;
}

export interface ChartSettings {
  grid: boolean;
  watermark: boolean;
  logScale: boolean;
  lastPriceLine: boolean;
}

export interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  category: Category;
  currency?: string;
}

export interface NewsItem {
  id: string;
  title: string;
  link: string;
  summary: string;
  source: string;
  symbol: string;
  publishedAt: string;
}

export interface SetupBacktest {
  samples: number;
  wins: number;
  winRate: number;
  avgReturnPct: number;
  avgMaxGainPct: number;
  horizon: number;
}

export interface TradePlan {
  action: string;
  moment: string;
  entryLow: number;
  entryHigh: number;
  stop: number;
  target1: number;
  target2: number;
  riskReward: number;
  horizon: string;
  invalidation: string;
}

export interface ScreenerRow {
  symbol: string;
  name: string;
  category: Category;
  exchange: string;
  price: number;
  changePercent: number;
  volume: number;
  rsi: number;
  trend: string;
  signal: string;
  score: number;
  relVol: number;
  atr: number;
  high: number;
  low: number;
  spark: number[];
  updatedAt: number;
  /** True cuando el activo cumple todos los filtros de compra fuerte. */
  greatBuy?: boolean;
  reasons?: string[];
  /** Acierto estimado (5-95): score técnico + historial del patrón. */
  confidence?: number;
  /** Resultado histórico del patrón de compra en los últimos 2 años. */
  backtest?: SetupBacktest | null;
  /** Plan de entrada (qué hacer y en qué momento) cuando greatBuy es true. */
  plan?: TradePlan | null;
}

export interface PortfolioPosition {
  symbol: string;
  name: string;
  qty: number;
  avgPrice: number;
  openedAt: number;
}

export interface PortfolioTrade {
  id: string;
  symbol: string;
  name: string;
  side: 'buy' | 'sell';
  qty: number;
  price: number;
  total: number;
  /** Beneficio o pérdida realizada (solo en ventas). */
  pnl?: number;
  at: number;
}

export interface PortfolioState {
  cash: number;
  initialCash: number;
  positions: PortfolioPosition[];
  trades: PortfolioTrade[];
}

export interface PortfolioContext {
  cash: number;
  initialCash: number;
  equity: number;
  invested: number;
  pnl: number;
  pnlPct: number;
  positions: Array<{
    symbol: string;
    name: string;
    qty: number;
    avgPrice: number;
    price: number;
    value: number;
    pnl: number;
    pnlPct: number;
    weight: number;
  }>;
}

export interface BuyOpportunity {
  symbol: string;
  name: string;
  category: Category;
  price: number;
  changePercent: number;
  rsi: number;
  trend: string;
  signal: string;
  score: number;
  confidence?: number;
  reasons: string[];
  plan?: TradePlan | null;
  backtest?: SetupBacktest | null;
  updatedAt: number;
}

export interface Idea {
  id: string;
  symbol: string;
  name: string;
  category: Category;
  direction: 'long' | 'short';
  title: string;
  thesis: string;
  timeframe: string;
  entry: number;
  stop: number;
  target: number;
  confidence: number;
  score: number;
  rsi: number;
  spark: number[];
  likes: number;
  author: string;
  createdAt: number;
}

export interface PulseContext {
  symbol: string;
  name: string;
  timeframe: Timeframe;
  currency: string;
  price: number;
  changePercent: number;
  trend: string;
  trendStrength: number;
  bias: string;
  score: number;
  rating: string;
  rsi: number | null;
  macdState: string;
  macdHist: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  atr: number | null;
  atrPct: number | null;
  volumeRatio: number;
  support: number[];
  resistance: number[];
  highPeriod: number;
  lowPeriod: number;
  rangePosition: number;
  bbState: string | null;
  bbUpper: number | null;
  bbLower: number | null;
  stochK: number | null;
  stochD: number | null;
  signals: string[];
  summary: string;
  /** Señal estructurada de la regla Pulso AI que acompaña al contexto. */
  signal?: {
    signal: 'COMPRAR' | 'VENDER' | 'ESPERAR';
    confidence: number;
    summary: string;
    plan: { entry: number; target: number; stopLoss: number; riskReward: number | null } | null;
    horizon: string;
    reasons: string[];
  } | null;
}

export type PulseRole = 'user' | 'assistant';

export type AiSource = 'local' | 'byteplus' | 'gemini' | 'groq' | 'openrouter';

export const AI_SOURCE_LABELS: Record<AiSource, string> = {
  local: 'Motor local',
  byteplus: 'BytePlus ModelArk',
  gemini: 'Google Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
};

export interface SignalPlan {
  entry: number;
  target: number;
  stopLoss: number;
  riskReward: number | null;
}

export interface PulseSignal {
  signal: 'COMPRAR' | 'VENDER' | 'ESPERAR';
  confidence: number;
  summary: string;
  reasons: string[];
  risks: string[];
  plan: SignalPlan | null;
  horizon: string;
  symbol: string;
  name: string;
  timeframe: Timeframe;
  price: number;
  profile: 'crypto' | 'equity';
  vote: string;
  higher: { tf: string; trend: string; rsi: number | null; adx: number | null } | null;
  source: AiSource;
  model: string | null;
  notice: string | null;
  analyzedAt: number;
}

export interface BacktestBreakdown {
  trades: number;
  wins: number;
  winRate: number | null;
}

export interface BacktestResult {
  symbol: string;
  name: string;
  timeframe: Timeframe;
  profile: 'crypto' | 'equity';
  higherTimeframe: string | null;
  horizonLabel: string | null;
  winRate: number | null;
  wins: number;
  losses: number;
  trades: number;
  buy: BacktestBreakdown;
  sell: BacktestBreakdown;
  neutralSignals: number;
  candlesEvaluated: number;
  candlesTotal: number;
  horizonCandles: number;
  periodStart: number | null;
  periodEnd: number | null;
  higherCandles: number;
  source: string;
  updatedAt: number;
}

export interface SignalRecord {
  id: string;
  symbol: string;
  name: string;
  timeframe: Timeframe;
  signal: 'COMPRAR' | 'VENDER';
  confidence: number;
  entryPrice: number;
  createdAt: number;
  dueAt: number;
  horizonCandles: number;
  horizonLabel: string;
  provider: { kind: string; model: string };
  status: 'pendiente' | 'acierto' | 'fallo' | 'descartada';
  exitPrice: number | null;
  resolvedAt: number | null;
  changePct: number | null;
}

export interface PulseMessage {
  id: string;
  role: PulseRole;
  content: string;
  source?: AiSource;
  notice?: string | null;
  model?: string | null;
  pending?: boolean;
  animating?: boolean;
}

export interface Toast {
  id: string;
  kind: 'success' | 'info' | 'error' | 'alert';
  title: string;
  message?: string;
}

export interface NotificationItem {
  id: string;
  kind: Toast['kind'];
  title: string;
  message?: string;
  at: number;
  read: boolean;
}

export interface ReplayState {
  active: boolean;
  index: number;
  playing: boolean;
  speed: number;
}

export const CATEGORY_LABELS: Record<Category, string> = {
  crypto: 'Cripto',
  stock: 'Acciones',
  etf: 'ETF',
  index: 'Índices',
  forex: 'Divisas',
  commodity: 'Materias primas',
};

export const CATEGORY_ORDER: Category[] = ['crypto', 'stock', 'etf', 'index', 'forex', 'commodity'];

export const TIMEFRAME_LABELS: Record<Timeframe, string> = {
  '1m': '1 min',
  '5m': '5 min',
  '15m': '15 min',
  '30m': '30 min',
  '1h': '1 hora',
  '4h': '4 horas',
  '1D': '1 día',
  '1W': '1 semana',
  '1M': '1 mes',
};

export function timeframeToSeconds(tf: Timeframe): number {
  switch (tf) {
    case '1m':
      return 60;
    case '5m':
      return 300;
    case '15m':
      return 900;
    case '30m':
      return 1800;
    case '1h':
      return 3600;
    case '4h':
      return 14400;
    case '1D':
      return 86400;
    case '1W':
      return 604800;
    case '1M':
      return 2592000;
  }
}

export function isIntraday(tf: Timeframe): boolean {
  return tf === '1m' || tf === '5m' || tf === '15m' || tf === '30m' || tf === '1h' || tf === '4h';
}
