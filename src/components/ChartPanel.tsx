import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Camera,
  CandlestickChart,
  ChartCandlestick,
  Check,
  ChevronDown,
  GitCompareArrows,
  History,
  LineChart,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  Star,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  Candle,
  ChartSettings,
  ChartType,
  Drawing,
  MarketData,
  PulseSignal,
  Quote,
  ReplayState,
  SearchResult,
  Timeframe,
  Toast,
  Tool,
} from '../types';
import { TIMEFRAMES, TIMEFRAME_LABELS, isIntraday } from '../types';
import type { IndicatorConfig } from '../lib/indicators';
import { indicatorLegendRows } from '../lib/indicators';
import {
  clamp,
  cn,
  formatDateUTC,
  formatPercent,
  formatPrice,
  formatSymbol,
  shortSymbol,
  symbolHue,
  symbolInitials,
} from '../lib/format';
import PriceChart, { type CompareOverlay, type DrawingApi } from './PriceChart';
import DrawingLayer from './DrawingLayer';

interface ChartPanelProps {
  symbol: string;
  market: MarketData | null;
  candles: Candle[];
  displayQuote: Quote | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  timeframe: Timeframe;
  onTimeframeChange: (timeframe: Timeframe) => void;
  chartType: ChartType;
  onChartTypeChange: (type: ChartType) => void;
  indicators: IndicatorConfig[];
  onOpenIndicators: () => void;
  settings: ChartSettings;
  tool: Tool;
  magnet: boolean;
  drawingsVisible: boolean;
  drawings: Drawing[];
  onDrawingsChange: (drawings: Drawing[]) => void;
  onToolComplete: () => void;
  onCancelTool: () => void;
  onOpenAlert: () => void;
  replay: ReplayState;
  onToggleReplay: () => void;
  inWatchlist: boolean;
  onToggleWatchlist: () => void;
  compare: CompareOverlay | null;
  onSetCompare: (symbol: string | null) => void;
  /** Señal vigente de Pulse AI para el activo y temporalidad visibles. */
  pulseSignal: PulseSignal | null;
  onToast: (title: string, message?: string, kind?: Toast['kind']) => void;
}

const DRAW_HINTS: Record<Tool, string> = {
  cursor: '',
  trend: 'Línea de tendencia: haz clic en el primer punto y luego en el segundo.',
  ray: 'Rayo: fija el origen y después un punto de dirección.',
  hline: 'Línea horizontal: haz clic en el precio que quieras marcar.',
  vline: 'Línea vertical: haz clic en la vela que quieras marcar.',
  rect: 'Rectángulo: haz dos clics para definir la zona.',
  channel: 'Canal paralelo: dos clics para la línea base y un tercero para la paralela.',
  fib: 'Retroceso de Fibonacci: fija el inicio y el final del impulso.',
  longPos: 'Posición larga: primer clic en la entrada y segundo en el stop. El objetivo se dibuja a 2R.',
  shortPos: 'Posición corta: primer clic en la entrada y segundo en el stop. El objetivo se dibuja a 2R.',
  text: 'Nota de texto: haz clic en el punto donde quieras colocarla.',
  measure: 'Medición: fija el inicio y el final para ver variación y número de velas.',
};

const CHART_TYPE_OPTIONS: Array<{ id: ChartType; label: string; Icon: typeof CandlestickChart }> = [
  { id: 'candles', label: 'Velas', Icon: CandlestickChart },
  { id: 'heikin', label: 'Heikin Ashi', Icon: ChartCandlestick },
  { id: 'bars', label: 'Barras OHLC', Icon: BarChart3 },
  { id: 'line', label: 'Línea', Icon: LineChart },
  { id: 'area', label: 'Área', Icon: TrendingUp },
];

export default function ChartPanel({
  symbol,
  market,
  candles,
  displayQuote,
  loading,
  error,
  onRetry,
  timeframe,
  onTimeframeChange,
  chartType,
  onChartTypeChange,
  indicators,
  onOpenIndicators,
  settings,
  tool,
  magnet,
  drawingsVisible,
  drawings,
  onDrawingsChange,
  onToolComplete,
  onCancelTool,
  onOpenAlert,
  replay,
  onToggleReplay,
  inWatchlist,
  onToggleWatchlist,
  compare,
  onSetCompare,
  pulseSignal,
  onToast,
}: ChartPanelProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [drawingApi, setDrawingApi] = useState<DrawingApi | null>(null);
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareQuery, setCompareQuery] = useState('');
  const [compareResults, setCompareResults] = useState<SearchResult[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const typeMenuRef = useRef<HTMLDivElement>(null);
  const compareMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!typeMenuOpen && !compareOpen) return;
    const onDown = (event: MouseEvent) => {
      if (typeMenuRef.current && !typeMenuRef.current.contains(event.target as Node)) setTypeMenuOpen(false);
      if (compareMenuRef.current && !compareMenuRef.current.contains(event.target as Node)) setCompareOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [typeMenuOpen, compareOpen]);

  useEffect(() => {
    if (!compareOpen) return;
    let cancelled = false;
    const query = compareQuery.trim();
    setCompareLoading(true);
    const timer = window.setTimeout(
      () => {
        fetch(query ? `/api/search?q=${encodeURIComponent(query)}` : '/api/search')
          .then((response) => (response.ok ? response.json() : { results: [] }))
          .then((data) => {
            if (cancelled) return;
            setCompareResults(Array.isArray(data.results) ? data.results : []);
            setCompareLoading(false);
          })
          .catch(() => {
            if (cancelled) return;
            setCompareResults([]);
            setCompareLoading(false);
          });
      },
      query ? 260 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [compareOpen, compareQuery]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(panelRef.current && document.fullscreenElement === panelRef.current));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    setHoverIndex(null);
    setTypeMenuOpen(false);
    setCompareOpen(false);
  }, [symbol, timeframe]);

  const safeIndex = candles.length ? clamp(hoverIndex ?? candles.length - 1, 0, candles.length - 1) : -1;
  const activeCandle = safeIndex >= 0 ? candles[safeIndex] : null;
  const prevClose = safeIndex > 0 ? candles[safeIndex - 1].close : activeCandle?.open ?? 0;
  const legendRows = useMemo(
    () => (candles.length ? indicatorLegendRows(indicators, candles, safeIndex) : []),
    [indicators, candles, safeIndex],
  );

  /* Rentabilidad relativa del activo comparado frente al principal, desde el
     primer precio común (la misma base que usa la línea normalizada). */
  const compareChangePct = useMemo(() => {
    if (!compare || compare.candles.length < 2 || !candles.length) return null;
    const firstMainTime = candles[0].time;
    const lastMainTime = candles[candles.length - 1].time;
    const start = compare.candles.find((c) => c.time >= firstMainTime) ?? compare.candles[0];
    const mainBase = candles.find((c) => c.time >= start.time) ?? candles[0];
    const cmpEnd = [...compare.candles].reverse().find((c) => c.time <= lastMainTime) ?? compare.candles[compare.candles.length - 1];
    const mainEnd = candles[candles.length - 1];
    if (!(start.close > 0) || !(mainBase.close > 0) || !(mainEnd.close > 0) || !(cmpEnd.close > 0)) return null;
    const relative = (cmpEnd.close / start.close) / (mainEnd.close / mainBase.close) - 1;
    return Number.isFinite(relative) ? relative * 100 : null;
  }, [compare, candles]);

  const dataVersion = `${symbol}|${timeframe}|${candles.length}|${activeCandle?.time ?? 0}|${activeCandle?.close ?? 0}`;
  const fitKey = `${symbol}|${timeframe}`;
  const hue = symbolHue(symbol);
  const intraday = isIntraday(timeframe);
  const compareOptions = compareResults.filter((item) => item.symbol !== symbol);

  const handleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await panelRef.current?.requestFullscreen();
    } catch {
      onToast('Pantalla completa no disponible', 'El navegador bloqueó la solicitud.', 'error');
    }
  };

  const handleScreenshot = () => {
    if (!drawingApi || !candles.length) {
      onToast('No hay gráfico para capturar', undefined, 'error');
      return;
    }
    try {
      const canvas = drawingApi.chart.takeScreenshot();
      canvas.toBlob((blob) => {
        if (!blob) {
          onToast('No se pudo generar la captura', undefined, 'error');
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `pulso-${symbol.replace(/[^a-zA-Z0-9]/g, '_')}-${timeframe}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        onToast('Captura descargada', `${shortSymbol(symbol)} · ${timeframe}`, 'success');
      }, 'image/png');
    } catch {
      onToast('No se pudo generar la captura', undefined, 'error');
    }
  };

  const upCandle = activeCandle ? activeCandle.close >= activeCandle.open : true;
  const candleChangePct = activeCandle && prevClose ? ((activeCandle.close - prevClose) / prevClose) * 100 : 0;
  const CurrentTypeIcon = CHART_TYPE_OPTIONS.find((o) => o.id === chartType)?.Icon ?? CandlestickChart;

  return (
    <section className="chart-panel" ref={panelRef}>
      <div className="chart-toolbar">
        <div className="chart-symbol-block">
          <div
            className="symbol-avatar"
            style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 46%), hsl(${(hue + 48) % 360} 72% 32%))` }}
          >
            {symbolInitials(symbol)}
          </div>
          <div className="symbol-titles">
            <div className="symbol-name-line">
              <span className="symbol-name" title={market?.name ?? symbol}>
                {loading && !market ? shortSymbol(symbol) : market?.name ?? shortSymbol(symbol)}
              </span>
              <button
                type="button"
                className={cn('star-btn', inWatchlist && 'active')}
                onClick={onToggleWatchlist}
                title={inWatchlist ? 'Quitar de la lista de seguimiento' : 'Añadir a la lista de seguimiento'}
                aria-pressed={inWatchlist}
              >
                <Star size={14} fill={inWatchlist ? 'currentColor' : 'none'} />
              </button>
            </div>
            <div className="symbol-subline">
              <span>{formatSymbol(symbol)}</span>
              <span className="dot">·</span>
              <span>{market?.exchange ?? '—'}</span>
              <span className="dot">·</span>
              <span>{market?.currency ?? 'USD'}</span>
            </div>
          </div>
        </div>

        <div className="tf-group" role="tablist" aria-label="Temporalidad">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              role="tab"
              aria-selected={tf === timeframe}
              className={cn('tf-btn', tf === timeframe && 'active')}
              onClick={() => onTimeframeChange(tf)}
              title={TIMEFRAME_LABELS[tf]}
            >
              {tf}
            </button>
          ))}
        </div>

        <div className="chart-toolbar-spacer" />

        <div className="chart-actions">
          <div className="menu-anchor" ref={typeMenuRef}>
            <button
              type="button"
              className={cn('tb-btn', typeMenuOpen && 'active-soft')}
              onClick={() => setTypeMenuOpen((v) => !v)}
              title="Tipo de gráfico"
            >
              <CurrentTypeIcon size={16} />
              <span className="tb-label">Gráfico</span>
              <ChevronDown size={13} className="chev" />
            </button>
            {typeMenuOpen ? (
              <div className="dropdown-menu chart-type-menu">
                {CHART_TYPE_OPTIONS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={cn('dropdown-item', id === chartType && 'active')}
                    onClick={() => {
                      onChartTypeChange(id);
                      setTypeMenuOpen(false);
                    }}
                  >
                    <Icon size={15} />
                    <span>{label}</span>
                    {id === chartType ? <Check size={14} className="dropdown-check" /> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <button type="button" className="tb-btn" onClick={onOpenIndicators} title="Indicadores y estudios">
            <Activity size={16} />
            <span className="tb-label">Indicadores</span>
            {indicators.length > 0 ? <span className="count-pill">{indicators.length}</span> : null}
          </button>

          <div className="menu-anchor" ref={compareMenuRef}>
            <button
              type="button"
              className={cn('tb-btn', (compareOpen || compare) && 'active-soft')}
              onClick={() => setCompareOpen((v) => !v)}
              title="Comparar con otro activo"
            >
              <GitCompareArrows size={16} />
              <span className="tb-label">Comparar</span>
            </button>
            {compare ? (
              <button
                type="button"
                className="compare-chip"
                onClick={() => onSetCompare(null)}
                title={`Quitar comparación con ${shortSymbol(compare.symbol)}`}
              >
                <span className="compare-chip-dot" style={{ background: compare.color }} />
                {shortSymbol(compare.symbol)}
                <X size={11} />
              </button>
            ) : null}
            {compareOpen ? (
              <div className="dropdown-menu compare-menu">
                <div className="compare-search">
                  <Search size={13} />
                  <input
                    autoFocus
                    value={compareQuery}
                    onChange={(event) => setCompareQuery(event.target.value)}
                    placeholder="Buscar activo para comparar…"
                    aria-label="Buscar activo para comparar"
                  />
                </div>
                {compare ? (
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      onSetCompare(null);
                      setCompareOpen(false);
                    }}
                  >
                    <X size={14} />
                    <span>Quitar comparación ({shortSymbol(compare.symbol)})</span>
                  </button>
                ) : null}
                <div className="compare-results">
                  {compareLoading ? <div className="compare-empty">Buscando…</div> : null}
                  {!compareLoading
                    ? compareOptions.slice(0, 8).map((item) => (
                        <button
                          key={item.symbol}
                          type="button"
                          className={cn('dropdown-item compare-item', compare?.symbol === item.symbol && 'active')}
                          onClick={() => {
                            onSetCompare(item.symbol);
                            setCompareOpen(false);
                            setCompareQuery('');
                          }}
                        >
                          <span className="compare-item-sym">{shortSymbol(item.symbol)}</span>
                          <span className="compare-item-name">{item.name}</span>
                        </button>
                      ))
                    : null}
                  {!compareLoading && !compareOptions.length ? <div className="compare-empty">Sin resultados.</div> : null}
                </div>
              </div>
            ) : null}
          </div>

          <span className="toolbar-divider" />

          <button type="button" className="tb-btn icon-only" onClick={onOpenAlert} title="Crear alerta de precio">
            <Bell size={16} />
          </button>
          <button
            type="button"
            className={cn('tb-btn icon-only', replay.active && 'active-soft')}
            onClick={onToggleReplay}
            title={replay.active ? 'Salir del replay' : 'Replay de velas'}
          >
            <History size={16} />
          </button>
          <button type="button" className="tb-btn icon-only hide-xs" onClick={handleScreenshot} title="Descargar captura del gráfico">
            <Camera size={16} />
          </button>
          <button
            type="button"
            className="tb-btn icon-only hide-xs"
            onClick={handleFullscreen}
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>

      <div className="chart-stage">
        <PriceChart
          candles={candles}
          timeframe={timeframe}
          chartType={chartType}
          indicators={indicators}
          settings={settings}
          fitKey={fitKey}
          replayActive={replay.active}
          compare={compare}
          projection={pulseSignal}
          onHover={setHoverIndex}
          onDrawingReady={setDrawingApi}
        />

        {settings.watermark ? (
          <div className="chart-watermark" aria-hidden="true">
            <span>{shortSymbol(symbol)}</span>
            <small>{timeframe}</small>
          </div>
        ) : null}

        {!loading && !error && market && activeCandle ? (
          <div className="chart-legend">
            <div className="legend-main">
              <span className="legend-symbol">
                {shortSymbol(symbol)} · {timeframe} · {market.exchange}
              </span>
              <span className={upCandle ? 'up-text' : 'down-text'}>
                O <b>{formatPrice(activeCandle.open)}</b>
              </span>
              <span className={upCandle ? 'up-text' : 'down-text'}>
                H <b>{formatPrice(activeCandle.high)}</b>
              </span>
              <span className={upCandle ? 'up-text' : 'down-text'}>
                L <b>{formatPrice(activeCandle.low)}</b>
              </span>
              <span className={upCandle ? 'up-text' : 'down-text'}>
                C <b>{formatPrice(activeCandle.close)}</b>
              </span>
              <span className={candleChangePct >= 0 ? 'up-text' : 'down-text'}>
                <b>{formatPercent(candleChangePct)}</b>
              </span>
            </div>
            {legendRows.length || compare ? (
              <div className="legend-indicators">
                {compare ? (
                  <span
                    className="legend-ind legend-compare"
                    style={{ color: compare.color }}
                    title="Rentabilidad relativa del activo comparado frente al principal desde el inicio de los datos cargados"
                  >
                    <i style={{ background: compare.color }} />
                    {shortSymbol(compare.symbol)} vs {shortSymbol(symbol)}
                    {compareChangePct !== null ? ` ${formatPercent(compareChangePct)}` : ''}
                  </span>
                ) : null}
                {legendRows.map((row) => (
                  <span key={row.key} className="legend-ind" style={{ color: row.color }}>
                    {row.text}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <DrawingLayer
          api={drawingApi}
          symbol={symbol}
          timeframe={timeframe}
          tool={tool}
          magnet={magnet}
          visible={drawingsVisible}
          drawings={drawings}
          dataVersion={dataVersion}
          onChange={onDrawingsChange}
          onToolComplete={onToolComplete}
          onCancelTool={onCancelTool}
        />

        {tool !== 'cursor' && !loading && !error ? (
          <div className="drawing-hint">
            <span>{DRAW_HINTS[tool]}</span>
            <kbd>Esc</kbd>
          </div>
        ) : null}

        {replay.active && activeCandle ? (
          <div className="replay-badge">
            <History size={12} />
            <span>
              REPLAY · {formatDateUTC(activeCandle.time, intraday)}
              {replay.playing ? ' · reproduciendo' : ' · en pausa'}
            </span>
          </div>
        ) : null}

        {!loading && !error && market && activeCandle ? (
          <div className="chart-source" title="Fuente de los datos y zona horaria">
            Datos: {market.source} · Hora UTC
          </div>
        ) : null}

        {loading ? (
          <div className="chart-overlay">
            <div className="loader-ring" />
            <p>
              Cargando {shortSymbol(symbol)} · {timeframe}…
            </p>
          </div>
        ) : null}

        {error && !loading ? (
          <div className="chart-overlay error">
            <div className="overlay-icon">
              <AlertTriangle size={24} />
            </div>
            <h3>No se pudo cargar el gráfico</h3>
            <p>{error}</p>
            <button type="button" className="btn primary" onClick={onRetry}>
              <RefreshCw size={14} /> Reintentar
            </button>
          </div>
        ) : null}

        {!loading && !error && !replay.active && displayQuote && activeCandle ? (
          <div className="chart-price-chip" title="Último precio">
            <span className="price">{formatPrice(displayQuote.price)}</span>
            <span className={displayQuote.changePercent >= 0 ? 'up-text' : 'down-text'}>
              {formatPercent(displayQuote.changePercent)}
            </span>
          </div>
        ) : null}
      </div>
    </section>
  );
}
