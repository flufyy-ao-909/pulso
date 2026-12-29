import type { PulseSignal, SignalRecord, Timeframe } from '../types';
import { loadJSON, saveJSON, STORAGE_KEYS } from './storage';

export const SIGNAL_EVENT = 'pulso:signals';

const EVAL_HORIZONS: Partial<Record<Timeframe, { candles: number; label: string }>> = {
  '15m': { candles: 16, label: '4 horas' },
  '1h': { candles: 24, label: '1 día' },
  '4h': { candles: 12, label: '2 días' },
  '1D': { candles: 7, label: '7 días' },
};

const TF_MS: Partial<Record<Timeframe, number>> = {
  '15m': 15 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '4h': 4 * 60 * 60 * 1000,
  '1D': 24 * 60 * 60 * 1000,
};

const MAX_SIGNALS = 200;

function isValidRecord(record: unknown): record is SignalRecord {
  if (!record || typeof record !== 'object') return false;
  const r = record as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.symbol === 'string' &&
    typeof r.timeframe === 'string' &&
    (r.signal === 'COMPRAR' || r.signal === 'VENDER') &&
    Number.isFinite(Number(r.createdAt)) &&
    Number.isFinite(Number(r.dueAt)) &&
    Number(r.entryPrice) > 0 &&
    ['pendiente', 'acierto', 'fallo', 'descartada'].includes(String(r.status))
  );
}

function emitChange(): void {
  try {
    window.dispatchEvent(new Event(SIGNAL_EVENT));
  } catch {
    /* entorno sin window */
  }
}

export function loadSignals(): SignalRecord[] {
  const raw = loadJSON<unknown>(STORAGE_KEYS.signals, []);
  return Array.isArray(raw) ? raw.filter(isValidRecord) : [];
}

function saveSignals(records: SignalRecord[]): void {
  saveJSON(STORAGE_KEYS.signals, records.slice(0, MAX_SIGNALS));
  emitChange();
}

/**
 * Registra una señal COMPRAR/VENDER de Pulse AI para medir su acierto futuro.
 * Evita duplicar señales pendientes del mismo activo y temporalidad.
 */
export function registerSignal(signal: PulseSignal | null): SignalRecord | null {
  if (!signal || (signal.signal !== 'COMPRAR' && signal.signal !== 'VENDER')) return null;
  const horizon = EVAL_HORIZONS[signal.timeframe];
  const tfMs = TF_MS[signal.timeframe];
  if (!horizon || !tfMs) return null;
  if (!(signal.price > 0) || !signal.symbol) return null;
  const records = loadSignals();
  const analyzedAt = Number.isFinite(signal.analyzedAt) ? signal.analyzedAt : Date.now();
  const id = `${signal.symbol}|${signal.timeframe}|${analyzedAt}`;
  if (records.some((item) => item.id === id)) return null;
  const pendingSame = records.some(
    (item) => item.status === 'pendiente' && item.symbol === signal.symbol && item.timeframe === signal.timeframe,
  );
  const veryRecent = records.some(
    (item) =>
      item.symbol === signal.symbol &&
      item.timeframe === signal.timeframe &&
      Math.abs(Number(item.createdAt) - analyzedAt) < 60000,
  );
  if (pendingSame || veryRecent) return null;
  const record: SignalRecord = {
    id,
    symbol: signal.symbol,
    name: signal.name || signal.symbol,
    timeframe: signal.timeframe,
    signal: signal.signal,
    confidence: Math.round(Number(signal.confidence) || 0),
    entryPrice: Number(signal.price),
    createdAt: analyzedAt,
    dueAt: analyzedAt + horizon.candles * tfMs,
    horizonCandles: horizon.candles,
    horizonLabel: horizon.label,
    provider: {
      kind: signal.source || 'local',
      model: signal.model || '',
    },
    status: 'pendiente',
    exitPrice: null,
    resolvedAt: null,
    changePct: null,
  };
  saveSignals([record, ...records]);
  return record;
}

/**
 * Pide al servidor que resuelva las señales pendientes cuyo horizonte ya venció,
 * usando velas reales de Binance o Yahoo Finance.
 */
export async function resolvePendingSignals(): Promise<SignalRecord[]> {
  const records = loadSignals();
  const now = Date.now();
  const due = records.filter((item) => item.status === 'pendiente' && now >= Number(item.dueAt));
  if (!due.length) return records;
  try {
    const response = await fetch('/api/signals/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records }),
    });
    if (!response.ok) return records;
    const data = await response.json().catch(() => ({}));
    const updated = Array.isArray(data.records) ? data.records.filter(isValidRecord) : null;
    if (!updated) return records;
    if (updated.length) {
      saveSignals(updated);
      return updated;
    }
  } catch {
    /* sin conexión: las señales siguen pendientes */
  }
  return records;
}

export interface SignalSummary {
  total: number;
  resolved: number;
  wins: number;
  losses: number;
  pending: number;
  discarded: number;
  rate: number | null;
  buy: { resolved: number; wins: number; rate: number | null };
  sell: { resolved: number; wins: number; rate: number | null };
  byProvider: Array<{ kind: string; model: string; resolved: number; wins: number; losses: number; rate: number | null }>;
  recent: SignalRecord[];
}

function rateOf(wins: number, total: number): number | null {
  return total > 0 ? Math.round((wins / total) * 1000) / 10 : null;
}

export function summarizeSignals(records: SignalRecord[]): SignalSummary {
  const list = records.filter(isValidRecord);
  const resolved = list.filter((item) => item.status === 'acierto' || item.status === 'fallo');
  const wins = resolved.filter((item) => item.status === 'acierto').length;
  const losses = resolved.length - wins;
  const bySignal = (signal: 'COMPRAR' | 'VENDER') => {
    const items = resolved.filter((item) => item.signal === signal);
    const signalWins = items.filter((item) => item.status === 'acierto').length;
    return { resolved: items.length, wins: signalWins, rate: rateOf(signalWins, items.length) };
  };
  const providerMap = new Map<string, { kind: string; model: string; resolved: number; wins: number; losses: number }>();
  for (const item of resolved) {
    const kind = item.provider?.kind || 'desconocido';
    const model = item.provider?.model || '';
    const key = `${kind}|${model}`;
    const entry = providerMap.get(key) || { kind, model, resolved: 0, wins: 0, losses: 0 };
    entry.resolved += 1;
    if (item.status === 'acierto') entry.wins += 1;
    else entry.losses += 1;
    providerMap.set(key, entry);
  }
  const byProvider = Array.from(providerMap.values())
    .map((entry) => ({ ...entry, rate: rateOf(entry.wins, entry.resolved) }))
    .sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0) || b.resolved - a.resolved || a.kind.localeCompare(b.kind));
  return {
    total: list.length,
    resolved: resolved.length,
    wins,
    losses,
    pending: list.filter((item) => item.status === 'pendiente').length,
    discarded: list.filter((item) => item.status === 'descartada').length,
    rate: rateOf(wins, resolved.length),
    buy: bySignal('COMPRAR'),
    sell: bySignal('VENDER'),
    byProvider,
    recent: list.slice(0, 8),
  };
}
