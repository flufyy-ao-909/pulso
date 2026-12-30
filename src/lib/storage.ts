import catalog from '../../shared/catalog.json';
import {
  CATEGORY_ORDER,
  TIMEFRAMES,
  type Alert,
  type Category,
  type ChartSettings,
  type ChartType,
  type Drawing,
  type NotificationItem,
  type PortfolioPosition,
  type PortfolioState,
  type PortfolioTrade,
  type Timeframe,
} from '../types';
import { DEFAULT_INDICATORS, INDICATOR_DEF_MAP, type IndicatorConfig, type IndicatorId } from './indicators';

export const STORAGE_KEYS = {
  layout: 'pulso.layout.v2',
  alerts: 'pulso.alerts.v1',
  signals: 'pulso.signals.v1',
  portfolio: 'pulso.portfolio.v1',
  buyAlerts: 'pulso.buyAlerts.v1',
  buyNotified: 'pulso.buyNotified.v1',
  notifications: 'pulso.notifications.v1',
};

export const PORTFOLIO_START_CASH = 100000;

export type RightTab = 'watchlist' | 'alerts';
export type DockTabId = 'pulse' | 'screener' | 'news' | 'ideas' | 'replay' | 'aciertos';

export interface SavedLayout {
  version: 1;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  indicators: IndicatorConfig[];
  settings: ChartSettings;
  watchlist: string[];
  drawings: Drawing[];
  rightOpen: boolean;
  rightTab: RightTab;
  dockOpen: boolean;
  dockTab: DockTabId;
}

const CHART_TYPES: ChartType[] = ['candles', 'heikin', 'bars', 'line', 'area'];
const DRAW_TYPES = [
  'trend',
  'ray',
  'hline',
  'vline',
  'rect',
  'channel',
  'fib',
  'longPos',
  'shortPos',
  'text',
  'measure',
];
const DOCK_TABS: DockTabId[] = ['pulse', 'screener', 'news', 'ideas', 'replay', 'aciertos'];
const CATEGORIES = new Set(CATEGORY_ORDER as string[]);

export function defaultSettings(): ChartSettings {
  return { grid: true, watermark: true, logScale: false, lastPriceLine: true };
}

export function defaultLayout(): SavedLayout {
  return {
    version: 1,
    symbol: 'BTCUSDT',
    timeframe: '1h',
    chartType: 'candles',
    indicators: DEFAULT_INDICATORS.map((c) => ({ ...c })),
    settings: defaultSettings(),
    watchlist: [...catalog.defaultWatchlist],
    drawings: [],
    rightOpen: true,
    rightTab: 'watchlist',
    dockOpen: true,
    dockTab: 'pulse',
  };
}

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveJSON(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage can be unavailable in private mode */
  }
}

function sanitizeIndicators(input: unknown): IndicatorConfig[] {
  if (!Array.isArray(input)) return DEFAULT_INDICATORS.map((c) => ({ ...c }));
  const seen = new Set<string>();
  const list: IndicatorConfig[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const id = String(raw.id || '') as IndicatorId;
    if (!INDICATOR_DEF_MAP[id] || seen.has(id)) continue;
    seen.add(id);
    const config: IndicatorConfig = { id };
    for (const key of ['period', 'period2', 'period3'] as const) {
      const value = Number(raw[key]);
      if (Number.isFinite(value) && value > 0) config[key] = value;
    }
    if (typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)) config.color = raw.color;
    if (typeof raw.variant === 'string' && raw.variant) {
      const variants = INDICATOR_DEF_MAP[id].variants;
      if (variants?.some((v) => v.value === raw.variant)) config.variant = raw.variant;
    }
    list.push(config);
  }
  return list;
}

function sanitizeDrawings(input: unknown): Drawing[] {
  if (!Array.isArray(input)) return [];
  const list: Drawing[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.id !== 'string' || typeof raw.symbol !== 'string') continue;
    if (!DRAW_TYPES.includes(String(raw.type))) continue;
    if (!Array.isArray(raw.points)) continue;
    const points = raw.points
      .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === 'object')
      .map((p) => ({ time: Number(p.time), price: Number(p.price) }))
      .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.price));
    if (!points.length) continue;
    list.push({
      id: raw.id,
      symbol: raw.symbol,
      type: raw.type as Drawing['type'],
      points,
      text: typeof raw.text === 'string' ? raw.text : undefined,
      color: typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : '#38bdf8',
    });
  }
  return list.slice(-400);
}

export function normalizeLayout(input: unknown): SavedLayout {
  const base = defaultLayout();
  if (!input || typeof input !== 'object') return base;
  const raw = input as Record<string, unknown>;
  const out: SavedLayout = { ...base };

  if (typeof raw.symbol === 'string' && raw.symbol.trim()) out.symbol = raw.symbol.trim().slice(0, 24);
  if (typeof raw.timeframe === 'string' && TIMEFRAMES.includes(raw.timeframe as Timeframe)) out.timeframe = raw.timeframe as Timeframe;
  if (typeof raw.chartType === 'string' && CHART_TYPES.includes(raw.chartType as ChartType)) out.chartType = raw.chartType as ChartType;
  out.indicators = sanitizeIndicators(raw.indicators);
  if (raw.settings && typeof raw.settings === 'object') {
    const s = raw.settings as Record<string, unknown>;
    out.settings = {
      grid: typeof s.grid === 'boolean' ? s.grid : base.settings.grid,
      watermark: typeof s.watermark === 'boolean' ? s.watermark : base.settings.watermark,
      logScale: typeof s.logScale === 'boolean' ? s.logScale : base.settings.logScale,
      lastPriceLine: typeof s.lastPriceLine === 'boolean' ? s.lastPriceLine : base.settings.lastPriceLine,
    };
  }
  if (Array.isArray(raw.watchlist)) {
    const seen = new Set<string>();
    out.watchlist = raw.watchlist
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim().slice(0, 24))
      .filter((s) => {
        if (seen.has(s)) return false;
        seen.add(s);
        return true;
      })
      .slice(0, 40);
  }
  out.drawings = sanitizeDrawings(raw.drawings);
  if (typeof raw.rightOpen === 'boolean') out.rightOpen = raw.rightOpen;
  if (raw.rightTab === 'watchlist' || raw.rightTab === 'alerts') out.rightTab = raw.rightTab;
  if (typeof raw.dockOpen === 'boolean') out.dockOpen = raw.dockOpen;
  if (typeof raw.dockTab === 'string' && DOCK_TABS.includes(raw.dockTab as DockTabId)) out.dockTab = raw.dockTab as DockTabId;
  return out;
}

export function loadStoredLayout(): SavedLayout {
  return normalizeLayout(loadJSON<unknown>(STORAGE_KEYS.layout, null));
}

export function saveStoredLayout(layout: SavedLayout): void {
  saveJSON(STORAGE_KEYS.layout, layout);
}

export function sanitizeAlerts(input: unknown): Alert[] {
  if (!Array.isArray(input)) return [];
  const list: Alert[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const price = Number(raw.price);
    if (typeof raw.id !== 'string' || typeof raw.symbol !== 'string' || !Number.isFinite(price) || price <= 0) continue;
    if (raw.condition !== 'above' && raw.condition !== 'below') continue;
    const alert: Alert = {
      id: raw.id,
      symbol: raw.symbol,
      name: typeof raw.name === 'string' ? raw.name : raw.symbol,
      condition: raw.condition,
      price,
      createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
    };
    if (raw.triggeredAt != null && Number.isFinite(Number(raw.triggeredAt))) alert.triggeredAt = Number(raw.triggeredAt);
    if (raw.triggeredPrice != null && Number.isFinite(Number(raw.triggeredPrice))) alert.triggeredPrice = Number(raw.triggeredPrice);
    list.push(alert);
  }
  return list.slice(0, 100);
}

export function loadStoredAlerts(): Alert[] {
  return sanitizeAlerts(loadJSON<unknown>(STORAGE_KEYS.alerts, []));
}

export function saveStoredAlerts(alerts: Alert[]): void {
  saveJSON(STORAGE_KEYS.alerts, alerts);
}

/* ------------------------------------------------------------------ */
/* Portafolio con dinero ficticio                                      */
/* ------------------------------------------------------------------ */

export function defaultPortfolio(): PortfolioState {
  return { cash: PORTFOLIO_START_CASH, initialCash: PORTFOLIO_START_CASH, positions: [], trades: [] };
}

function sanitizePortfolio(input: unknown): PortfolioState {
  const base = defaultPortfolio();
  if (!input || typeof input !== 'object') return base;
  const raw = input as Record<string, unknown>;
  const initialCash = Number(raw.initialCash) > 0 ? Number(raw.initialCash) : PORTFOLIO_START_CASH;
  const cash = Number.isFinite(Number(raw.cash)) && Number(raw.cash) >= 0 ? Number(raw.cash) : initialCash;
  const positions: PortfolioPosition[] = [];
  if (Array.isArray(raw.positions)) {
    for (const item of raw.positions) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Record<string, unknown>;
      const qty = Number(p.qty);
      const avgPrice = Number(p.avgPrice);
      if (typeof p.symbol !== 'string' || !p.symbol.trim() || !(qty > 0) || !(avgPrice > 0)) continue;
      if (positions.some((x) => x.symbol === p.symbol)) continue;
      positions.push({
        symbol: p.symbol.trim().slice(0, 24),
        name: typeof p.name === 'string' ? p.name.slice(0, 80) : p.symbol,
        qty,
        avgPrice,
        openedAt: Number.isFinite(Number(p.openedAt)) ? Number(p.openedAt) : Date.now(),
      });
    }
  }
  const trades: PortfolioTrade[] = [];
  if (Array.isArray(raw.trades)) {
    for (const item of raw.trades) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Record<string, unknown>;
      const qty = Number(t.qty);
      const price = Number(t.price);
      if (typeof t.id !== 'string' || typeof t.symbol !== 'string' || (t.side !== 'buy' && t.side !== 'sell')) continue;
      if (!(qty > 0) || !(price > 0)) continue;
      trades.push({
        id: t.id,
        symbol: t.symbol,
        name: typeof t.name === 'string' ? t.name.slice(0, 80) : t.symbol,
        side: t.side,
        qty,
        price,
        total: Number.isFinite(Number(t.total)) ? Number(t.total) : qty * price,
        ...(t.pnl != null && Number.isFinite(Number(t.pnl)) ? { pnl: Number(t.pnl) } : {}),
        at: Number.isFinite(Number(t.at)) ? Number(t.at) : Date.now(),
      });
    }
  }
  return { cash, initialCash, positions, trades: trades.slice(0, 200) };
}

export function loadStoredPortfolio(): PortfolioState {
  return sanitizePortfolio(loadJSON<unknown>(STORAGE_KEYS.portfolio, null));
}

export function saveStoredPortfolio(portfolio: PortfolioState): void {
  saveJSON(STORAGE_KEYS.portfolio, portfolio);
}

export function loadBuyAlertsEnabled(): boolean {
  return loadJSON<boolean>(STORAGE_KEYS.buyAlerts, true);
}

export function saveBuyAlertsEnabled(enabled: boolean): void {
  saveJSON(STORAGE_KEYS.buyAlerts, enabled);
}

export function loadBuyNotified(): Record<string, number> {
  const raw = loadJSON<unknown>(STORAGE_KEYS.buyNotified, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const at = Number(value);
    if (Number.isFinite(at)) out[key] = at;
  }
  return out;
}

export function saveBuyNotified(map: Record<string, number>): void {
  saveJSON(STORAGE_KEYS.buyNotified, map);
}

const NOTIFICATION_KINDS = new Set(['success', 'info', 'error', 'alert']);

/** Historial de avisos guardado en este navegador (máximo 80, el más reciente primero). */
export function loadNotifications(): NotificationItem[] {
  const raw = loadJSON<unknown>(STORAGE_KEYS.notifications, []);
  if (!Array.isArray(raw)) return [];
  const out: NotificationItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const at = Number(row.at);
    if (typeof row.title !== 'string' || !row.title.trim() || !Number.isFinite(at)) continue;
    out.push({
      id: typeof row.id === 'string' && row.id ? row.id : `notif-${at}-${out.length}`,
      kind: NOTIFICATION_KINDS.has(String(row.kind)) ? (row.kind as NotificationItem['kind']) : 'info',
      title: row.title.slice(0, 200),
      ...(typeof row.message === 'string' && row.message ? { message: row.message.slice(0, 600) } : {}),
      at,
      read: Boolean(row.read),
    });
  }
  return out.slice(0, 80);
}

export function saveNotifications(list: NotificationItem[]): void {
  saveJSON(STORAGE_KEYS.notifications, list.slice(0, 80));
}

export function categoryForSymbol(symbol: string): Category {
  const found = catalog.instruments.find((item) => item.symbol === symbol);
  if (found) return found.category as Category;
  if (symbol.startsWith('^')) return 'index';
  if (symbol.endsWith('=X')) return 'forex';
  if (symbol.endsWith('=F')) return 'commodity';
  if (/-USD$/i.test(symbol)) return 'crypto';
  if (symbol.endsWith('USDT')) return 'crypto';
  return CATEGORIES.has('stock') ? 'stock' : 'stock';
}

export function inferCategoryClient(symbol: string, fallback?: string): Category {
  if (fallback && CATEGORIES.has(fallback)) return fallback as Category;
  return categoryForSymbol(symbol);
}
