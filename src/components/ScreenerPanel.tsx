import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { CATEGORY_LABELS, CATEGORY_ORDER, type Category, type ScreenerRow } from '../types';
import {
  cn,
  formatCompact,
  formatPercent,
  formatPrice,
  formatRelativeTime,
  formatSymbol,
  shortSymbol,
  symbolHue,
  symbolInitials,
} from '../lib/format';
import Sparkline from './Sparkline';

interface ScreenerPanelProps {
  onSelectSymbol: (symbol: string) => void;
  onAskPulse: (question: string, symbol: string) => void;
  activeSymbol: string;
}

type SortKey = 'symbol' | 'price' | 'changePercent' | 'trend' | 'rsi' | 'relVol' | 'signal' | 'score';
type SignalFilter = 'all' | 'great' | 'buy' | 'neutral' | 'sell';

function signalClass(signal: string): string {
  switch (signal) {
    case 'Compra fuerte':
      return 'sig-strong-buy';
    case 'Compra':
      return 'sig-buy';
    case 'Venta fuerte':
      return 'sig-strong-sell';
    case 'Venta':
      return 'sig-sell';
    default:
      return 'sig-neutral';
  }
}

const SIGNAL_FILTERS: Array<{ id: SignalFilter; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'great', label: 'Oportunidad' },
  { id: 'buy', label: 'Compra' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'sell', label: 'Venta' },
];
const AUTO_REFRESH_MS = 60000;

export default function ScreenerPanel({ onSelectSymbol, onAskPulse, activeSymbol }: ScreenerPanelProps) {
  const [rows, setRows] = useState<ScreenerRow[]>([]);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<'all' | Category>('all');
  const [signalFilter, setSignalFilter] = useState<SignalFilter>('all');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const requestRef = useRef(0);
  const mountedRef = useRef(true);

  /** silent=true refresca en segundo plano sin tapar la tabla. */
  const load = useCallback(async (silent = false) => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (!silent) setLoading(true);
    if (!silent) setError(null);
    try {
      const response = await fetch('/api/screener');
      const data = await response.json().catch(() => ({}));
      if (requestRef.current !== requestId) return;
      if (!response.ok) throw new Error(data?.error || 'No se pudo calcular el screener');
      setRows(Array.isArray(data.rows) ? data.rows : []);
      setUpdatedAt(data.updatedAt ?? Date.now());
      setError(null);
    } catch (err) {
      if (requestRef.current !== requestId) return;
      if (!silent) setError(err instanceof Error ? err.message : 'No se pudo calcular el screener');
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    /* El screener se recalcula solo cada minuto para que los precios no queden viejos. */
    const timer = window.setInterval(() => {
      if (mountedRef.current && !document.hidden) void load(true);
    }, AUTO_REFRESH_MS);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      requestRef.current += 1;
    };
  }, [load]);

  const onSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'symbol' || key === 'trend' ? 'asc' : 'desc');
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (category !== 'all' && row.category !== category) return false;
      if (signalFilter === 'great' && !row.greatBuy) return false;
      if (signalFilter === 'buy' && row.signal !== 'Compra' && row.signal !== 'Compra fuerte') return false;
      if (signalFilter === 'sell' && row.signal !== 'Venta' && row.signal !== 'Venta fuerte') return false;
      if (signalFilter === 'neutral' && row.signal !== 'Neutral') return false;
      if (q && !`${row.symbol} ${row.name} ${shortSymbol(row.symbol)}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === 'symbol') return a.symbol.localeCompare(b.symbol) * dir;
      if (sortKey === 'trend') return a.trend.localeCompare(b.trend) * dir;
      if (sortKey === 'signal') {
        const rank = (row: ScreenerRow) => (row.greatBuy ? 2 : row.signal === 'Compra fuerte' ? 1.5 : row.signal === 'Compra' ? 1 : row.signal === 'Neutral' ? 0 : row.signal === 'Venta' ? -1 : -1.5);
        return (rank(a) - rank(b) || a.score - b.score) * dir;
      }
      return (Number(a[sortKey]) - Number(b[sortKey])) * dir;
    });
  }, [rows, category, signalFilter, query, sortKey, sortDir]);

  const greatCount = useMemo(() => rows.filter((row) => row.greatBuy).length, [rows]);

  const SortHead = ({ label, col, align = 'left' }: { label: string; col: SortKey; align?: 'left' | 'right' }) => (
    <button
      type="button"
      className={cn('th-sort', sortKey === col && 'active', align === 'right' && 'right')}
      onClick={() => onSort(col)}
      title={`Ordenar por ${label}`}
    >
      <span>{label}</span>
      {sortKey === col ? (
        sortDir === 'asc' ? (
          <ArrowUp size={12} />
        ) : (
          <ArrowDown size={12} />
        )
      ) : (
        <ArrowUpDown size={12} className="sort-idle" />
      )}
    </button>
  );

  return (
    <div className="screener-panel">
      <div className="screener-top">
        <div className="screener-filters">
          <div className="mini-search screener-search">
            <Search size={13} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filtrar activo…"
              aria-label="Filtrar activos del screener"
            />
          </div>
          <div className="filter-pills compact">
            <button type="button" className={cn('pill', category === 'all' && 'active')} onClick={() => setCategory('all')}>
              Todos
            </button>
            {CATEGORY_ORDER.filter((c) => rows.some((r) => r.category === c) || rows.length === 0).map((cat) => (
              <button
                key={cat}
                type="button"
                className={cn('pill', category === cat && 'active')}
                onClick={() => setCategory(cat)}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
          <div className="signal-filter">
            {SIGNAL_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={cn('seg-btn', signalFilter === item.id && 'active')}
                onClick={() => setSignalFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="screener-meta">
          <span className="screener-updated">
            {loading
              ? 'Calculando señales…'
              : updatedAt
                ? `${filtered.length} de ${rows.length} activos · ${formatRelativeTime(new Date(updatedAt).toISOString())}`
                : `${filtered.length} activos`}
          </span>
          {greatCount > 0 ? (
            <span className="scr-great-chip" title="Estos activos cumplen todos los filtros de compra fuerte. El porcentaje es el acierto estimado (score técnico + historial del patrón). Si los avisos están encendidos, recibirás una notificación.">
              <Star size={12} /> {greatCount} para comprar
            </span>
          ) : null}
          <button type="button" className="btn ghost sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> Actualizar
          </button>
        </div>
      </div>

      <div className="screener-body">
        {error && !loading ? (
          <div className="panel-state">
            <AlertTriangle size={22} />
            <strong>No se pudo cargar el screener</strong>
            <span>{error}</span>
            <button type="button" className="btn primary sm" onClick={() => void load()}>
              <RefreshCw size={13} /> Reintentar
            </button>
          </div>
        ) : null}

        {loading && !rows.length ? (
          <div className="panel-state">
            <Loader2 size={22} className="spin" />
            <strong>Calculando señales de todo el mercado…</strong>
            <span>Estamos leyendo velas diarias de acciones, ETF, cripto, índices, divisas y materias primas. Suele tardar unos segundos.</span>
          </div>
        ) : null}

        {!error && (rows.length > 0 || !loading) ? (
          <div className="screener-table-wrap">
            <table className="screener-table">
              <thead>
                <tr>
                  <th>
                    <SortHead label="Símbolo" col="symbol" />
                  </th>
                  <th className="num">
                    <SortHead label="Último" col="price" align="right" />
                  </th>
                  <th className="num">
                    <SortHead label="Var. %" col="changePercent" align="right" />
                  </th>
                  <th>
                    <SortHead label="Tendencia" col="trend" />
                  </th>
                  <th className="num">
                    <SortHead label="RSI" col="rsi" align="right" />
                  </th>
                  <th className="num">
                    <SortHead label="Vol. rel." col="relVol" align="right" />
                  </th>
                  <th>
                    <SortHead label="Señal" col="signal" />
                  </th>
                  <th className="num">
                    <SortHead label="Score" col="score" align="right" />
                  </th>
                  <th className="spark-col">40 velas</th>
                  <th aria-label="Acciones" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const hue = symbolHue(row.symbol);
                  const up = row.changePercent >= 0;
                  return (
                    <tr
                      key={row.symbol}
                      className={cn(row.symbol === activeSymbol && 'active-row')}
                      onClick={() => onSelectSymbol(row.symbol)}
                    >
                      <td>
                        <div className="scr-symbol">
                          <span
                            className="symbol-avatar xs"
                            style={{ background: `linear-gradient(135deg, hsl(${hue} 68% 44%), hsl(${(hue + 48) % 360} 70% 30%))` }}
                          >
                            {symbolInitials(row.symbol)}
                          </span>
                          <div>
                            <strong>
                              {row.greatBuy ? <Star size={11} className="scr-great-star" aria-label="Oportunidad de compra" /> : null}
                              {shortSymbol(row.symbol)}
                            </strong>
                            <span>{row.name}</span>
                          </div>
                        </div>
                      </td>
                      <td className="num mono">{formatPrice(row.price)}</td>
                      <td className={cn('num mono', up ? 'up-text' : 'down-text')}>{formatPercent(row.changePercent)}</td>
                      <td>
                        <span className={cn('trend-tag', row.trend.toLowerCase())}>
                          {row.trend === 'Alcista' ? (
                            <TrendingUp size={13} />
                          ) : row.trend === 'Bajista' ? (
                            <TrendingDown size={13} />
                          ) : (
                            <span className="flat-dash">→</span>
                          )}
                          {row.trend}
                        </span>
                      </td>
                      <td
                        className={cn(
                          'num mono',
                          row.rsi >= 70 ? 'down-text' : row.rsi <= 30 ? 'up-text' : '',
                        )}
                      >
                        {row.rsi.toFixed(1)}
                      </td>
                      <td className="num mono">{row.relVol > 0 ? `${row.relVol.toFixed(2)}x` : '—'}</td>
                      <td>
                        <span
                          className={cn('signal-pill', signalClass(row.signal), row.greatBuy && 'great')}
                          title={
                            row.greatBuy
                              ? [
                                  ...(row.reasons || []),
                                  ...(row.plan ? [`${row.plan.action}: ${row.plan.moment}`] : []),
                                  ...(row.backtest && row.backtest.samples >= 4
                                    ? [`Historial: ${row.backtest.wins} de ${row.backtest.samples} aciertos (${row.backtest.winRate} %).`]
                                    : []),
                                ].join(' ')
                              : undefined
                          }
                        >
                          {row.greatBuy ? <Star size={11} /> : null}
                          {row.greatBuy && row.confidence != null ? `Comprar · ${row.confidence} %` : row.signal}
                        </span>
                      </td>
                      <td className="num">
                        <span className="score-cell">
                          <span className="score-track">
                            <span
                              className="score-fill"
                              style={{ width: `${row.score}%`, background: row.score >= 60 ? '#22c58b' : row.score <= 40 ? '#f2545b' : '#f59e0b' }}
                            />
                          </span>
                          <strong className="mono">{row.score}</strong>
                        </span>
                      </td>
                      <td className="spark-col">
                        <Sparkline data={row.spark} width={72} height={24} fill />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="pulse-row-btn"
                          title={`Analizar ${row.symbol} con Pulse AI`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onAskPulse(
                              `Analiza ${row.symbol} en ${row.name}: tendencia, niveles clave y escenario operativo.`,
                              row.symbol,
                            );
                          }}
                        >
                          <Sparkles size={13} />
                          <span>Pulse</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filtered.length && !loading ? (
              <div className="panel-state compact">
                <strong>Sin activos con estos filtros</strong>
                <span>Prueba a cambiar la categoría, la señal o la búsqueda.</span>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    setCategory('all');
                    setSignalFilter('all');
                    setQuery('');
                  }}
                >
                  Limpiar filtros
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
