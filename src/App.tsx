import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  Info,
  X,
} from 'lucide-react';
import TopBar from './components/TopBar';
import HomeScreen from './components/HomeScreen';
import PortfolioScreen from './components/PortfolioScreen';
import ToolRail from './components/ToolRail';
import ChartPanel from './components/ChartPanel';
import WatchlistPanel from './components/WatchlistPanel';
import BottomDock, { type DockTab } from './components/BottomDock';
import PulsePanel, { type PulseRequest } from './components/PulsePanel';
import ScreenerPanel from './components/ScreenerPanel';
import NewsPanel from './components/NewsPanel';
import IdeasPanel from './components/IdeasPanel';
import ReplayPanel from './components/ReplayPanel';
import AciertosPanel from './components/AciertosPanel';
import type { CompareOverlay } from './components/PriceChart';
import SearchModal from './components/SearchModal';
import IndicatorModal from './components/IndicatorModal';
import AlertModal from './components/AlertModal';
import SettingsModal from './components/SettingsModal';
import { timeframeToSeconds } from './types';
import type {
  AiSource,
  Alert,
  BuyOpportunity,
  Candle,
  ChartSettings,
  ChartType,
  Drawing,
  MarketData,
  NotificationItem,
  PortfolioContext,
  PortfolioState,
  PortfolioTrade,
  PulseSignal,
  Quote,
  ReplayState,
  SearchResult,
  Timeframe,
  Toast,
  Tool,
} from './types';
import { clamp, formatPrice, shortSymbol, uid } from './lib/format';
import { buildPulseContext, computeAnalysis } from './lib/analysis';
import type { IndicatorConfig } from './lib/indicators';
import {
  defaultLayout,
  defaultPortfolio,
  loadBuyAlertsEnabled,
  loadBuyNotified,
  loadNotifications,
  loadStoredAlerts,
  loadStoredLayout,
  loadStoredPortfolio,
  normalizeLayout,
  saveBuyAlertsEnabled,
  saveBuyNotified,
  saveNotifications,
  saveStoredAlerts,
  saveStoredLayout,
  saveStoredPortfolio,
  type DockTabId,
  type RightTab,
  type SavedLayout,
} from './lib/storage';

interface LiveBase {
  symbol: string;
  prevClose: number;
  name: string;
  high?: number;
  low?: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Error inesperado';
}

const COMPARE_COLORS = ['#f59e0b', '#c084fc', '#22d3ee', '#fb7185', '#a3e635', '#f97316'];

function compareColor(symbol: string): string {
  let hash = 0;
  for (let i = 0; i < symbol.length; i += 1) hash = (hash * 33 + symbol.charCodeAt(i)) % 9973;
  return COMPARE_COLORS[hash % COMPARE_COLORS.length];
}

/** Último precio en vivo recibido para el activo del gráfico. */
interface LiveQuote {
  symbol: string;
  timeframe: Timeframe;
  price: number;
  quoteTime: number;
  at: number;
}

/** True si el precio ya pertenece a una vela posterior a lastTime. */
function priceRolledToNextCandle(lastTime: number, quoteTime: number, timeframe: Timeframe): boolean {
  if (!quoteTime || quoteTime <= 0) return false;
  if (timeframe === '1M') {
    const a = new Date(lastTime * 1000);
    const b = new Date(quoteTime * 1000);
    return b.getUTCFullYear() * 12 + b.getUTCMonth() > a.getUTCFullYear() * 12 + a.getUTCMonth();
  }
  return quoteTime >= lastTime + timeframeToSeconds(timeframe);
}

/** Actualiza la vela en curso con el último precio. Devuelve el mismo array si no cambia nada. */
function applyLivePrice(candles: Candle[], price: number, quoteTime: number, timeframe: Timeframe): Candle[] {
  if (!candles.length || !Number.isFinite(price) || price <= 0 || !quoteTime || quoteTime <= 0) return candles;
  const last = candles[candles.length - 1];
  if (quoteTime < last.time || priceRolledToNextCandle(last.time, quoteTime, timeframe)) return candles;
  const high = Math.max(last.high, price);
  const low = Math.min(last.low, price);
  if (last.close === price && last.high === high && last.low === low) return candles;
  const next = candles.slice();
  next[next.length - 1] = { ...last, close: price, high, low };
  return next;
}

/** Mezcla una recarga de velas con el estado actual sin perder el precio en vivo. */
function mergeFreshMarket(prev: MarketData, fresh: MarketData, live: LiveQuote | null, timeframe: Timeframe): MarketData {
  const wsDriven = fresh.source === 'Binance' && fresh.category === 'crypto';
  const prevLast = prev.candles[prev.candles.length - 1];
  const freshLast = fresh.candles[fresh.candles.length - 1];
  let candles = fresh.candles;
  if (prevLast && freshLast && freshLast.time < prevLast.time) {
    /* Respuesta más antigua que lo ya pintado: conserva las velas actuales. */
    candles = prev.candles;
  }
  let quote =
    (fresh.quote.updatedAt ?? 0) >= (prev.quote.updatedAt ?? 0) ? fresh.quote : { ...prev.quote, ...fresh.quote };
  if (!wsDriven && live && live.symbol === fresh.symbol && live.timeframe === timeframe) {
    candles = applyLivePrice(candles, live.price, live.quoteTime, timeframe);
    if (live.quoteTime >= (quote.quoteTime ?? 0)) {
      const prevClose = quote.prevClose ?? quote.price - quote.change;
      const change = live.price - prevClose;
      quote = {
        ...quote,
        price: live.price,
        change,
        changePercent: prevClose ? (change / prevClose) * 100 : 0,
        quoteTime: live.quoteTime,
        updatedAt: Math.max(quote.updatedAt ?? 0, live.at),
      };
    }
  }
  return { ...fresh, candles, quote, updatedAt: Math.max(fresh.updatedAt, prev.updatedAt) };
}

export default function App() {
  const [initial] = useState<SavedLayout>(() => loadStoredLayout());
  const [narrow, setNarrow] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 1180 : false));

  const [symbol, setSymbol] = useState(initial.symbol);
  const [timeframe, setTimeframe] = useState<Timeframe>(initial.timeframe);
  const [chartType, setChartType] = useState<ChartType>(initial.chartType);
  const [indicators, setIndicators] = useState<IndicatorConfig[]>(initial.indicators);
  const [settings, setSettings] = useState<ChartSettings>(initial.settings);
  const [watchlist, setWatchlist] = useState<string[]>(initial.watchlist);
  const [drawings, setDrawings] = useState<Drawing[]>(initial.drawings);
  const [rightOpen, setRightOpen] = useState(() => (narrow ? false : initial.rightOpen));
  const [rightTab, setRightTab] = useState<RightTab>(initial.rightTab);
  const [dockOpen, setDockOpen] = useState(initial.dockOpen);
  const [dockTab, setDockTab] = useState<DockTabId>(initial.dockTab);
  const [view, setView] = useState<'home' | 'terminal' | 'portfolio'>('home');
  const [portfolio, setPortfolio] = useState<PortfolioState>(() => loadStoredPortfolio());
  const [buyAlertsEnabled, setBuyAlertsEnabled] = useState<boolean>(() => loadBuyAlertsEnabled());
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => loadNotifications());

  const [market, setMarket] = useState<MarketData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});

  const [tool, setTool] = useState<Tool>('cursor');
  const [magnet, setMagnet] = useState(false);
  const [drawingsVisible, setDrawingsVisible] = useState(true);
  const [replay, setReplay] = useState<ReplayState>({ active: false, index: 0, playing: false, speed: 1 });

  const [alerts, setAlerts] = useState<Alert[]>(() => loadStoredAlerts());
  const [searchOpen, setSearchOpen] = useState(false);
  const [indicatorModalOpen, setIndicatorModalOpen] = useState(false);
  const [alertModalOpen, setAlertModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [pulseRequest, setPulseRequest] = useState<PulseRequest | null>(null);
  const [pulseSignal, setPulseSignal] = useState<PulseSignal | null>(null);
  const [aiMode, setAiMode] = useState<AiSource | null>(null);
  const [compareSymbol, setCompareSymbol] = useState<string | null>(null);
  const [compareSeries, setCompareSeries] = useState<{ symbol: string; candles: Candle[] } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const liveBaseRef = useRef<LiveBase | null>(null);
  const liveQuoteRef = useRef<LiveQuote | null>(null);
  const marketRef = useRef<MarketData | null>(null);
  const timeframeRef = useRef<Timeframe>(timeframe);
  const replayActiveRef = useRef(replay.active);
  const forcedRefreshRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  marketRef.current = market;
  timeframeRef.current = timeframe;
  replayActiveRef.current = replay.active;

  const notify = useCallback((kind: Toast['kind'], title: string, message?: string) => {
    const id = uid('toast');
    const at = Date.now();
    setToasts((prev) => [...prev.slice(-3), { id, kind, title, message }]);
    /* Todo aviso queda también en el historial de la campana. */
    setNotifications((prev) => [{ id: uid('notif'), kind, title, message, at, read: false }, ...prev].slice(0, 80));
    /* Los avisos de oportunidad duran 13 s; el resto, 8 s. */
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, kind === 'alert' ? 13000 : 8000);
  }, []);

  useEffect(() => {
    saveNotifications(notifications);
  }, [notifications]);

  const markNotificationsRead = useCallback(() => {
    setNotifications((prev) =>
      prev.some((item) => !item.read) ? prev.map((item) => (item.read ? item : { ...item, read: true })) : prev,
    );
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  /* ------------------------------------------------------------------ */
  /* Responsive + health                                                 */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 1180);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (narrow) setRightOpen(false);
  }, [narrow]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setAiMode(
          data.ai === 'byteplus' || data.ai === 'gemini' || data.ai === 'groq' || data.ai === 'openrouter'
            ? data.ai
            : 'local',
        );
      })
      .catch(() => {
        if (!cancelled) setAiMode('local');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* ------------------------------------------------------------------ */
  /* Market data: candles + live updates                                 */
  /* ------------------------------------------------------------------ */

  /** Recarga las velas del activo actual. Con force=true salta la caché del servidor
      (se usa al empezar una vela nueva, para que aparezca en cuanto el mercado la publica). */
  const refreshCandles = useCallback(async (force = false) => {
    const current = marketRef.current;
    if (!current || replayActiveRef.current) return;
    const activeSymbol = current.symbol;
    const tf = timeframeRef.current;
    const key = `${activeSymbol}:${tf}`;
    if (force) {
      const nowMs = Date.now();
      if (forcedRefreshRef.current.key === key && nowMs - forcedRefreshRef.current.at < 12000) return;
      forcedRefreshRef.current = { key, at: nowMs };
    }
    try {
      const response = await fetch(
        `/api/candles?symbol=${encodeURIComponent(activeSymbol)}&timeframe=${encodeURIComponent(tf)}${force ? '&fresh=1' : ''}`,
      );
      if (!response.ok) return;
      const data = (await response.json()) as MarketData;
      if (data.symbol !== activeSymbol) return;
      setMarket((prev) => {
        if (!prev || prev.symbol !== activeSymbol) return prev;
        return mergeFreshMarket(prev, data, liveQuoteRef.current, tf);
      });
      liveBaseRef.current = {
        symbol: data.symbol,
        prevClose: data.quote.prevClose ?? data.quote.price - data.quote.change,
        name: data.name,
        high: data.quote.high,
        low: data.quote.low,
      };
    } catch {
      /* reintento en el siguiente ciclo */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setMarket(null);
    liveQuoteRef.current = null;
    setReplay({ active: false, index: 0, playing: false, speed: 1 });
    fetch(`/api/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error || 'No se pudieron cargar los datos del gráfico');
        return data as MarketData;
      })
      .then((data) => {
        if (cancelled) return;
        setMarket(data);
        setLoading(false);
        liveBaseRef.current = {
          symbol: data.symbol,
          prevClose: data.quote.prevClose ?? data.quote.price - data.quote.change,
          name: data.name,
          high: data.quote.high,
          low: data.quote.low,
        };
        setQuotes((prev) => ({
          ...prev,
          [data.symbol]: { ...prev[data.symbol], ...data.quote, name: data.name, category: data.category, exchange: data.exchange },
        }));
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setError(errorMessage(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [symbol, timeframe, reloadNonce]);

  /* Poll quotes for watchlist + active symbol + positions of the paper portfolio */
  const pollSymbols = useMemo(
    () => Array.from(new Set([...watchlist, symbol, ...portfolio.positions.map((position) => position.symbol)])),
    [watchlist, symbol, portfolio.positions],
  );
  const pollKey = pollSymbols.join(',');

  useEffect(() => {
    if (!pollKey) return;
    let cancelled = false;
    const loadQuotes = async () => {
      try {
        const response = await fetch(`/api/quotes?symbols=${encodeURIComponent(pollKey)}`);
        if (!response.ok) return;
        const data = await response.json().catch(() => ({}));
        const list: Quote[] = Array.isArray(data.quotes) ? data.quotes : [];
        if (cancelled || !list.length) return;
        const nowMs = Date.now();

        /* Precio en vivo para la vela en curso (acciones, ETF, índices, divisas y cripto de respaldo).
           Las cripto de Binance ya se actualizan por WebSocket. */
        const current = marketRef.current;
        if (current && current.symbol === symbol && !(current.source === 'Binance' && current.category === 'crypto')) {
          const liveQuote = list.find((item) => item.symbol === symbol && Number.isFinite(item.price) && item.price > 0);
          const lastCandle = current.candles[current.candles.length - 1];
          if (liveQuote && lastCandle) {
            const tf = timeframeRef.current;
            const quoteTime =
              liveQuote.quoteTime && liveQuote.quoteTime > 0 ? liveQuote.quoteTime : Math.floor(nowMs / 1000);
            liveQuoteRef.current = { symbol, timeframe: tf, price: liveQuote.price, quoteTime, at: nowMs };
            if (priceRolledToNextCandle(lastCandle.time, quoteTime, tf)) {
              /* El precio ya es de la vela siguiente: pide las velas nuevas sin esperar. */
              void refreshCandles(true);
            }
          }
        }

        setQuotes((prev) => {
          const next = { ...prev };
          for (const quote of list) {
            next[quote.symbol] = { ...prev[quote.symbol], ...quote };
          }
          return next;
        });
        setMarket((prev) => {
          if (!prev) return prev;
          const quote = list.find((item) => item.symbol === prev.symbol);
          if (!quote) return prev;
          const prevUpdated = prev.quote.updatedAt ?? 0;
          if ((quote.updatedAt ?? 0) < prevUpdated) return prev;
          const nextQuote: Quote = {
            ...prev.quote,
            ...quote,
            open: quote.open ?? prev.quote.open,
            high: quote.high ?? prev.quote.high,
            low: quote.low ?? prev.quote.low,
            volume: quote.volume ?? prev.quote.volume,
            high52: quote.high52 ?? prev.quote.high52,
            low52: quote.low52 ?? prev.quote.low52,
          };
          const wsDriven = prev.source === 'Binance' && prev.category === 'crypto';
          if (wsDriven) return { ...prev, quote: nextQuote };
          const tf = timeframeRef.current;
          const quoteTime =
            quote.quoteTime && quote.quoteTime > 0 ? quote.quoteTime : Math.floor(nowMs / 1000);
          const candles = applyLivePrice(prev.candles, quote.price, quoteTime, tf);
          return {
            ...prev,
            candles,
            quote: { ...nextQuote, quoteTime },
            updatedAt: candles === prev.candles ? prev.updatedAt : Math.max(prev.updatedAt, nowMs),
          };
        });
      } catch {
        /* silent: the next tick will retry */
      }
    };
    void loadQuotes();
    const timer = window.setInterval(loadQuotes, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollKey, symbol, refreshCandles]);

  /* Recarga las velas cada 45 s: corrige huecos, volumen y añade la vela nueva si el mercado ya la publicó. */
  useEffect(() => {
    if (!market || replay.active) return;
    if (market.source === 'Binance') return;
    const timer = window.setInterval(() => {
      void refreshCandles(false);
    }, 45000);
    return () => window.clearInterval(timer);
  }, [market?.symbol, market?.source, timeframe, replay.active, refreshCandles]);

  /* Binance WebSocket for live crypto candles */
  const wsSymbol = market?.source === 'Binance' && market?.category === 'crypto' ? market.symbol : null;
  const wsInterval =
    timeframe === '1D' ? '1d' : timeframe === '1W' ? '1w' : timeframe === '1M' ? '1M' : timeframe;

  useEffect(() => {
    if (!wsSymbol || replay.active) return;
    let stopped = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    const currentSymbol = wsSymbol;

    const handleMessage = (event: MessageEvent) => {
      try {
        const message = JSON.parse(String(event.data));
        const k = message?.k;
        if (!k) return;
        const base = liveBaseRef.current;
        if (!base || base.symbol !== currentSymbol) return;
        const bar: Candle = {
          time: Math.floor(Number(k.t) / 1000),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v),
        };
        if (!Number.isFinite(bar.close) || !Number.isFinite(bar.time)) return;
        const price = bar.close;
        const change = price - base.prevClose;
        const changePercent = base.prevClose ? (change / base.prevClose) * 100 : 0;
        const now = Date.now();
        setMarket((prev) => {
          if (!prev || prev.symbol !== currentSymbol) return prev;
          const lastCandle = prev.candles[prev.candles.length - 1];
          let nextCandles: Candle[];
          if (lastCandle && bar.time === lastCandle.time) {
            nextCandles = prev.candles.slice();
            nextCandles[nextCandles.length - 1] = bar;
          } else if (!lastCandle || bar.time > lastCandle.time) {
            nextCandles = [...prev.candles, bar];
            if (nextCandles.length > 1100) nextCandles.splice(0, nextCandles.length - 1100);
          } else {
            return prev;
          }
          return {
            ...prev,
            candles: nextCandles,
            quote: { ...prev.quote, price, change, changePercent, updatedAt: now },
            updatedAt: now,
          };
        });
        setQuotes((prev) => ({
          ...prev,
          [currentSymbol]: {
            ...(prev[currentSymbol] || {
              symbol: currentSymbol,
              price,
              change: 0,
              changePercent: 0,
            }),
            name: base.name,
            category: 'crypto',
            exchange: 'Binance',
            currency: 'USD',
            price,
            change,
            changePercent,
            updatedAt: now,
          },
        }));
      } catch {
        /* ignore malformed frames */
      }
    };

    const connect = () => {
      try {
        socket = new WebSocket(`wss://stream.binance.com:9443/ws/${currentSymbol.toLowerCase()}@kline_${wsInterval}`);
        socket.onmessage = handleMessage;
        socket.onclose = () => {
          if (stopped) return;
          reconnectTimer = window.setTimeout(connect, 4000);
        };
        socket.onerror = () => {
          try {
            socket?.close();
          } catch {
            /* noop */
          }
        };
      } catch {
        reconnectTimer = window.setTimeout(connect, 5000);
      }
    };
    connect();

    return () => {
      stopped = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (socket) {
        socket.onmessage = null;
        socket.onclose = null;
        socket.onerror = null;
        try {
          socket.close();
        } catch {
          /* noop */
        }
      }
    };
  }, [wsSymbol, wsInterval, replay.active]);

  /* Activo de comparación: mismas velas y temporalidad que el gráfico */
  useEffect(() => {
    if (!compareSymbol) {
      setCompareSeries(null);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    fetch(`/api/candles?symbol=${encodeURIComponent(compareSymbol)}&timeframe=${encodeURIComponent(timeframe)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error || 'Sin datos');
        return data as MarketData;
      })
      .then((data) => {
        if (!cancelled) setCompareSeries({ symbol: compareSymbol, candles: data.candles });
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setCompareSymbol(null);
        setCompareSeries(null);
        notify('error', 'No se pudo comparar', `${shortSymbol(compareSymbol)} no está disponible en ${timeframe}.`);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [compareSymbol, timeframe, notify]);

  /* ------------------------------------------------------------------ */
  /* Derived chart data                                                  */
  /* ------------------------------------------------------------------ */

  const baseCandles = market?.candles ?? [];
  const displayedCandles = useMemo(() => {
    if (!replay.active) return baseCandles;
    const lastIndex = clamp(replay.index, 0, Math.max(0, baseCandles.length - 1));
    return baseCandles.slice(0, lastIndex + 1);
  }, [baseCandles, replay.active, replay.index]);

  const displayQuote = useMemo<Quote | null>(() => {
    if (!market) return null;
    if (!replay.active) return market.quote;
    if (!displayedCandles.length) return market.quote;
    const last = displayedCandles[displayedCandles.length - 1];
    const prev = displayedCandles.length > 1 ? displayedCandles[displayedCandles.length - 2] : last;
    const change = last.close - prev.close;
    const changePercent = prev.close ? (change / prev.close) * 100 : 0;
    return {
      ...market.quote,
      price: last.close,
      change,
      changePercent,
      open: last.open,
      high: last.high,
      low: last.low,
      volume: last.volume,
      updatedAt: undefined,
    };
  }, [market, replay.active, displayedCandles]);

  const analysis = useMemo(() => computeAnalysis(displayedCandles), [displayedCandles]);

  const pulseContext = useMemo(() => {
    if (!market || !displayQuote || !displayedCandles.length) return null;
    return buildPulseContext(
      { symbol: market.symbol, name: market.name, timeframe, currency: market.currency },
      displayQuote.price,
      displayQuote.changePercent,
      analysis,
    );
  }, [market, displayQuote, timeframe, analysis, displayedCandles.length]);

  const activeHigh52 = useMemo(() => {
    if (market?.quote.high52) return market.quote.high52;
    if (!baseCandles.length) return null;
    if (timeframe === '1D' && baseCandles.length >= 30) {
      return Math.max(...baseCandles.slice(-365).map((c) => c.high));
    }
    if (timeframe === '1W' && baseCandles.length >= 20) {
      return Math.max(...baseCandles.slice(-52).map((c) => c.high));
    }
    return null;
  }, [market?.quote.high52, baseCandles, timeframe]);

  const activeLow52 = useMemo(() => {
    if (market?.quote.low52) return market.quote.low52;
    if (!baseCandles.length) return null;
    if (timeframe === '1D' && baseCandles.length >= 30) {
      return Math.min(...baseCandles.slice(-365).map((c) => c.low));
    }
    if (timeframe === '1W' && baseCandles.length >= 20) {
      return Math.min(...baseCandles.slice(-52).map((c) => c.low));
    }
    return null;
  }, [market?.quote.low52, baseCandles, timeframe]);

  /* Cartera virtual valorada con los últimos precios disponibles. */
  const portfolioContext = useMemo<PortfolioContext>(() => {
    const positions = portfolio.positions.map((position) => {
      const live = market?.symbol === position.symbol ? market.quote.price : quotes[position.symbol]?.price;
      const price = Number.isFinite(live) && (live as number) > 0 ? (live as number) : position.avgPrice;
      const value = price * position.qty;
      const pnl = (price - position.avgPrice) * position.qty;
      const pnlPct = position.avgPrice > 0 ? (price / position.avgPrice - 1) * 100 : 0;
      return {
        symbol: position.symbol,
        name: position.name,
        qty: position.qty,
        avgPrice: position.avgPrice,
        price,
        value,
        pnl,
        pnlPct,
      };
    });
    const invested = positions.reduce((sum, item) => sum + item.value, 0);
    const equity = portfolio.cash + invested;
    return {
      cash: portfolio.cash,
      initialCash: portfolio.initialCash,
      equity,
      invested,
      pnl: equity - portfolio.initialCash,
      pnlPct: portfolio.initialCash > 0 ? (equity / portfolio.initialCash - 1) * 100 : 0,
      positions: positions.map((item) => ({ ...item, weight: equity > 0 ? (item.value / equity) * 100 : 0 })),
    };
  }, [portfolio, quotes, market]);

  const symbolDrawings = useMemo(() => drawings.filter((d) => d.symbol === symbol), [drawings, symbol]);

  /* Señal vigente solo si coincide con el activo y la temporalidad del gráfico. */
  const chartSignal = useMemo<PulseSignal | null>(() => {
    if (replay.active || !pulseSignal) return null;
    if (pulseSignal.symbol !== symbol || pulseSignal.timeframe !== timeframe) return null;
    return pulseSignal;
  }, [pulseSignal, symbol, timeframe, replay.active]);

  const compareOverlay = useMemo<CompareOverlay | null>(() => {
    if (!compareSymbol || !compareSeries || compareSeries.symbol !== compareSymbol) return null;
    return {
      symbol: compareSeries.symbol,
      candles: compareSeries.candles,
      color: compareColor(compareSeries.symbol),
    };
  }, [compareSymbol, compareSeries]);

  const handleSetCompare = useCallback(
    (next: string | null) => {
      if (next === null) {
        setCompareSymbol(null);
        setCompareSeries(null);
        return;
      }
      if (!next || next === symbol) return;
      setCompareSymbol(next);
      if (next !== compareSymbol) setCompareSeries(null);
    },
    [symbol, compareSymbol],
  );

  /* ------------------------------------------------------------------ */
  /* Persistence + layout                                                */
  /* ------------------------------------------------------------------ */

  const currentLayout = useCallback(
    (): SavedLayout => ({
      version: 1,
      symbol,
      timeframe,
      chartType,
      indicators,
      settings,
      watchlist,
      drawings,
      rightOpen,
      rightTab,
      dockOpen,
      dockTab,
    }),
    [symbol, timeframe, chartType, indicators, settings, watchlist, drawings, rightOpen, rightTab, dockOpen, dockTab],
  );

  useEffect(() => {
    saveStoredLayout(currentLayout());
  }, [currentLayout]);

  useEffect(() => {
    saveStoredAlerts(alerts);
  }, [alerts]);

  useEffect(() => {
    saveStoredPortfolio(portfolio);
  }, [portfolio]);

  const applyLayout = useCallback(
    (layout: SavedLayout) => {
      setPulseRequest(null);
      setTool('cursor');
      setReplay({ active: false, index: 0, playing: false, speed: 1 });
      setSymbol(layout.symbol);
      setTimeframe(layout.timeframe);
      setChartType(layout.chartType);
      setIndicators(layout.indicators);
      setSettings(layout.settings);
      setWatchlist(layout.watchlist);
      setDrawings(layout.drawings);
      setRightOpen(narrow ? false : layout.rightOpen);
      setRightTab(layout.rightTab);
      setDockOpen(layout.dockOpen);
      setDockTab(layout.dockTab);
    },
    [narrow],
  );

  const handleSaveLayout = useCallback(() => {
    saveStoredLayout(currentLayout());
    notify('success', 'Diseño guardado', 'Se guardó en este navegador.');
  }, [currentLayout, notify]);

  const handleExportLayout = useCallback(() => {
    try {
      const blob = new Blob([JSON.stringify(currentLayout(), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `pulso-diseno-${symbol.replace(/[^a-zA-Z0-9]/g, '_')}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      notify('success', 'Diseño exportado', 'Archivo JSON descargado.');
    } catch {
      notify('error', 'No se pudo exportar el diseño');
    }
  }, [currentLayout, symbol, notify]);

  const handleImportLayout = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const layout = normalizeLayout(parsed);
        applyLayout(layout);
        notify('success', 'Diseño importado', `${layout.symbol} · ${layout.timeframe}`);
      } catch {
        notify('error', 'Archivo no válido', 'El archivo no es un diseño JSON de Pulso.');
      }
    },
    [applyLayout, notify],
  );

  const handleResetLayout = useCallback(() => {
    applyLayout(defaultLayout());
    notify('info', 'Diseño restablecido', 'Se restauró la configuración inicial.');
  }, [applyLayout, notify]);

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */

  const selectSymbol = useCallback(
    (next: string) => {
      if (!next) return;
      setSymbol(next);
      setView('terminal');
      setTool('cursor');
      if (compareSymbol === next) {
        setCompareSymbol(null);
        setCompareSeries(null);
      }
      if (narrow) setRightOpen(false);
    },
    [narrow, compareSymbol],
  );

  const handleSearchSelect = useCallback(
    (result: SearchResult) => {
      selectSymbol(result.symbol);
    },
    [selectSymbol],
  );

  const toggleWatchlist = useCallback(
    (target: string) => {
      const exists = watchlist.includes(target);
      if (exists) {
        setWatchlist((prev) => prev.filter((item) => item !== target));
        notify('info', 'Quitado de la lista', shortSymbol(target));
      } else {
        setWatchlist((prev) => (prev.includes(target) ? prev : [...prev, target]));
        notify('success', 'Añadido a la lista', shortSymbol(target));
      }
    },
    [watchlist, notify],
  );

  const toggleCurrentWatchlist = useCallback(() => toggleWatchlist(symbol), [toggleWatchlist, symbol]);

  const handleRemoveAlertRow = useCallback((target: string) => {
    setWatchlist((prev) => prev.filter((item) => item !== target));
  }, []);

  const handleDrawingsChange = useCallback(
    (nextForSymbol: Drawing[]) => {
      setDrawings((prev) => [...prev.filter((d) => d.symbol !== symbol), ...nextForSymbol]);
    },
    [symbol],
  );

  const handleUndoDrawing = useCallback(() => {
    setDrawings((prev) => {
      const current = prev.filter((d) => d.symbol === symbol);
      const last = current[current.length - 1];
      if (!last) return prev;
      return prev.filter((d) => d.id !== last.id);
    });
    notify('info', 'Último dibujo eliminado');
  }, [symbol, notify]);

  const handleClearDrawings = useCallback(() => {
    setDrawings((prev) => prev.filter((d) => d.symbol !== symbol));
    notify('info', 'Dibujos eliminados', shortSymbol(symbol));
  }, [symbol, notify]);

  const handleToolChange = useCallback(
    (next: Tool) => {
      if (next !== 'cursor' && !drawingsVisible) setDrawingsVisible(true);
      setTool(next);
    },
    [drawingsVisible],
  );

  const handleToggleDrawingsVisible = useCallback(() => {
    const next = !drawingsVisible;
    setDrawingsVisible(next);
    if (!next && tool !== 'cursor') setTool('cursor');
  }, [drawingsVisible, tool]);

  const handleGoPortfolio = useCallback(() => {
    setView('portfolio');
    setTool('cursor');
    setReplay({ active: false, index: 0, playing: false, speed: 1 });
  }, []);

  const handleGoHome = useCallback(() => {
    setView('home');
    setTool('cursor');
    setReplay({ active: false, index: 0, playing: false, speed: 1 });
  }, []);

  const handleOpenTerminal = useCallback(() => setView('terminal'), []);

  const handleAskPulse = useCallback(
    (question: string, targetSymbol?: string) => {
      const target = targetSymbol || symbol;
      setView('terminal');
      setDockOpen(true);
      setDockTab('pulse');
      setPulseRequest({ question, symbol: target, nonce: Date.now() });
      if (narrow) setRightOpen(false);
      if (target !== symbol) {
        setSymbol(target);
        setTool('cursor');
      }
    },
    [symbol, narrow],
  );

  const handleRequestHandled = useCallback(() => setPulseRequest(null), []);

  const handleSelectDockTab = useCallback((tab: DockTab) => {
    setDockTab(tab);
    setDockOpen(true);
  }, []);

  /* Alerts */
  const createAlert = useCallback(
    (input: { symbol: string; name: string; condition: 'above' | 'below'; price: number }) => {
      const alert: Alert = {
        id: uid('alert'),
        symbol: input.symbol,
        name: input.name,
        condition: input.condition,
        price: input.price,
        createdAt: Date.now(),
      };
      setAlerts((prev) => [alert, ...prev]);
      setRightOpen(true);
      setRightTab('alerts');
      notify(
        'success',
        'Alerta creada',
        `${shortSymbol(input.symbol)} ${input.condition === 'above' ? '≥' : '≤'} ${formatPrice(input.price)}`,
      );
    },
    [notify],
  );

  const deleteAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((alert) => alert.id !== id));
  }, []);

  const clearTriggeredAlerts = useCallback(() => {
    setAlerts((prev) => prev.filter((alert) => !alert.triggeredAt));
  }, []);

  useEffect(() => {
    if (replay.active) return;
    const active = alerts.filter((alert) => !alert.triggeredAt);
    if (!active.length) return;
    const priceOf = (sym: string): number | undefined => {
      if (market && market.symbol === sym) return market.quote.price;
      return quotes[sym]?.price;
    };
    const hits: Array<{ alert: Alert; price: number }> = [];
    for (const alert of active) {
      const price = priceOf(alert.symbol);
      if (price === undefined || !Number.isFinite(price)) continue;
      const hit = alert.condition === 'above' ? price >= alert.price : price <= alert.price;
      if (hit) hits.push({ alert, price });
    }
    if (!hits.length) return;
    const now = Date.now();
    const hitMap = new Map(hits.map((hit) => [hit.alert.id, hit.price]));
    setAlerts((prev) =>
      prev.map((alert) =>
        hitMap.has(alert.id) && !alert.triggeredAt
          ? { ...alert, triggeredAt: now, triggeredPrice: hitMap.get(alert.id) }
          : alert,
      ),
    );
    for (const hit of hits) {
      const title = `Alerta activada: ${shortSymbol(hit.alert.symbol)}`;
      const message = `${hit.alert.condition === 'above' ? 'Cruzó por encima de' : 'Cayó por debajo de'} ${formatPrice(hit.alert.price)} · Precio ${formatPrice(hit.price)}`;
      notify('alert', title, message);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(title, { body: message, tag: hit.alert.id });
        } catch {
          /* notifications can fail silently */
        }
      }
    }
  }, [alerts, quotes, market, replay.active, notify]);

  /* Portafolio con dinero ficticio */
  const portfolioBuy = useCallback(
    (targetSymbol: string, name: string, qty: number, price: number) => {
      if (!targetSymbol || !(qty > 0) || !(price > 0)) return;
      const total = qty * price;
      if (total > portfolio.cash + 1e-6) {
        notify('error', 'Saldo insuficiente', `Necesitas ${formatPrice(total)} $ y tienes ${formatPrice(portfolio.cash)} $.`);
        return;
      }
      const existing = portfolio.positions.find((position) => position.symbol === targetSymbol);
      const nextPositions = existing
        ? portfolio.positions.map((position) =>
            position.symbol === targetSymbol
              ? {
                  ...position,
                  name: name || position.name,
                  qty: position.qty + qty,
                  avgPrice: (position.qty * position.avgPrice + qty * price) / (position.qty + qty),
                }
              : position,
          )
        : [
            ...portfolio.positions,
            { symbol: targetSymbol, name: name || targetSymbol, qty, avgPrice: price, openedAt: Date.now() },
          ];
      const trade: PortfolioTrade = {
        id: uid('trade'),
        symbol: targetSymbol,
        name: name || targetSymbol,
        side: 'buy',
        qty,
        price,
        total,
        at: Date.now(),
      };
      setPortfolio({
        ...portfolio,
        cash: portfolio.cash - total,
        positions: nextPositions,
        trades: [trade, ...portfolio.trades].slice(0, 200),
      });
      notify('success', 'Compra virtual ejecutada', `${qty} × ${shortSymbol(targetSymbol)} a ${formatPrice(price)} $`);
    },
    [portfolio, notify],
  );

  const portfolioSell = useCallback(
    (targetSymbol: string, qty: number, price: number) => {
      const existing = portfolio.positions.find((position) => position.symbol === targetSymbol);
      if (!existing || !(qty > 0) || !(price > 0)) return;
      if (qty > existing.qty + 1e-9) {
        notify('error', 'Cantidad no disponible', `Solo tienes ${existing.qty} unidades de ${shortSymbol(targetSymbol)}.`);
        return;
      }
      const total = qty * price;
      const pnl = (price - existing.avgPrice) * qty;
      const remaining = existing.qty - qty;
      const nextPositions =
        remaining > 1e-9
          ? portfolio.positions.map((position) => (position.symbol === targetSymbol ? { ...position, qty: remaining } : position))
          : portfolio.positions.filter((position) => position.symbol !== targetSymbol);
      const trade: PortfolioTrade = {
        id: uid('trade'),
        symbol: targetSymbol,
        name: existing.name,
        side: 'sell',
        qty,
        price,
        total,
        pnl,
        at: Date.now(),
      };
      setPortfolio({
        ...portfolio,
        cash: portfolio.cash + total,
        positions: nextPositions,
        trades: [trade, ...portfolio.trades].slice(0, 200),
      });
      notify(
        pnl >= 0 ? 'success' : 'info',
        'Venta virtual ejecutada',
        `${qty} × ${shortSymbol(targetSymbol)} a ${formatPrice(price)} $ · ${pnl >= 0 ? '+' : ''}${formatPrice(pnl)} $`,
      );
    },
    [portfolio, notify],
  );

  const portfolioReset = useCallback(() => {
    setPortfolio(defaultPortfolio());
    notify('info', 'Portafolio reiniciado', 'Vuelves a tener 100.000 $ virtuales.');
  }, [notify]);

  /* Avisos de compra: el screener de todo el mercado busca activos excelentes para comprar. */
  const toggleBuyAlerts = useCallback(() => {
    const next = !buyAlertsEnabled;
    setBuyAlertsEnabled(next);
    saveBuyAlertsEnabled(next);
    if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        void Notification.requestPermission();
      } catch {
        /* el navegador no permite pedir permiso aquí */
      }
    }
    notify(
      next ? 'success' : 'info',
      next ? 'Avisos de compra activados' : 'Avisos de compra desactivados',
      next ? 'Te avisaré cuando un activo destaque para comprar.' : undefined,
    );
  }, [buyAlertsEnabled, notify]);

  useEffect(() => {
    if (!buyAlertsEnabled) return;
    let cancelled = false;
    const check = async () => {
      try {
        const response = await fetch('/api/opportunities');
        if (!response.ok) return;
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        const list: BuyOpportunity[] = Array.isArray(data.greatBuys) ? data.greatBuys : [];
        if (!list.length) return;
        const now = Date.now();
        const notified = loadBuyNotified();
        const fresh = list
          .filter((item) => !notified[item.symbol] || now - notified[item.symbol] > 24 * 3600 * 1000)
          .sort((a, b) => b.score - a.score);
        if (!fresh.length) return;
        const nextMap: Record<string, number> = { ...notified };
        for (const item of fresh) nextMap[item.symbol] = now;
        /* Una notificación por activo cada 24 h; se guarda solo lo más reciente. */
        const trimmed = Object.fromEntries(Object.entries(nextMap).sort((a, b) => b[1] - a[1]).slice(0, 500));
        saveBuyNotified(trimmed);
        const top = fresh.slice(0, 3);
        const title =
          fresh.length === 1 ? `Oportunidad de compra: ${shortSymbol(top[0].symbol)}` : `${fresh.length} activos destacan para comprar`;
        const single = fresh.length === 1 ? top[0] : null;
        const message = single
          ? [
              single.plan
                ? `${single.plan.action}: ${formatPrice(single.plan.entryLow)}–${formatPrice(single.plan.entryHigh)} · stop ${formatPrice(single.plan.stop)}`
                : `Score ${single.score}/100`,
              `acierto est. ${single.confidence ?? '—'} %`,
            ].join(' · ')
          : top.map((item) => `${shortSymbol(item.symbol)} (${item.score}/100 · acierto ${item.confidence ?? '—'} %)`).join(' · ') +
            (fresh.length > 3 ? ` y ${fresh.length - 3} más` : '');
        notify('alert', title, message);
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification(title, { body: message, tag: 'pulso-oportunidad' });
          } catch {
            /* notificaciones del sistema no disponibles */
          }
        }
      } catch {
        /* se reintenta en el siguiente ciclo */
      }
    };
    const firstTimer = window.setTimeout(() => void check(), 20000);
    const timer = window.setInterval(() => void check(), 60000);
    return () => {
      cancelled = true;
      window.clearTimeout(firstTimer);
      window.clearInterval(timer);
    };
  }, [buyAlertsEnabled, notify]);

  /* Replay */
  const startReplay = useCallback(() => {
    const total = market?.candles.length ?? 0;
    if (total < 10) {
      notify('info', 'Replay no disponible', 'Se necesitan al menos 10 velas cargadas.');
      return;
    }
    setTool('cursor');
    setReplay({ active: true, index: Math.max(0, total - 80), playing: false, speed: 1 });
    setDockOpen(true);
    setDockTab('replay');
  }, [market, notify]);

  const exitReplay = useCallback(() => {
    setReplay((prev) => ({ ...prev, active: false, playing: false }));
  }, []);

  const toggleReplay = useCallback(() => {
    if (replay.active) exitReplay();
    else startReplay();
  }, [replay.active, exitReplay, startReplay]);

  const toggleReplayPlay = useCallback(() => {
    setReplay((prev) => {
      if (!prev.active) return prev;
      const total = market?.candles.length ?? 0;
      if (prev.playing) return { ...prev, playing: false };
      if (prev.index >= total - 1) {
        return { ...prev, index: Math.max(0, total - 80), playing: true };
      }
      return { ...prev, playing: true };
    });
  }, [market]);

  const stepReplay = useCallback(
    (delta: number) => {
      setReplay((prev) => {
        if (!prev.active) return prev;
        const total = market?.candles.length ?? 0;
        const next = clamp(prev.index + delta, 0, Math.max(0, total - 1));
        return { ...prev, index: next, playing: false };
      });
    },
    [market],
  );

  const seekReplay = useCallback(
    (index: number) => {
      setReplay((prev) => {
        if (!prev.active) return prev;
        const total = market?.candles.length ?? 0;
        return { ...prev, index: clamp(index, 0, Math.max(0, total - 1)), playing: false };
      });
    },
    [market],
  );

  const setReplaySpeed = useCallback((speed: number) => {
    setReplay((prev) => ({ ...prev, speed }));
  }, []);

  useEffect(() => {
    if (!replay.active || !replay.playing) return;
    const total = market?.candles.length ?? 0;
    if (total <= 0) return;
    const delay = Math.max(70, Math.round(850 / Math.max(0.25, replay.speed)));
    const timer = window.setInterval(() => {
      setReplay((prev) => {
        if (!prev.active || !prev.playing) return prev;
        if (prev.index >= total - 1) return { ...prev, playing: false };
        return { ...prev, index: prev.index + 1 };
      });
    }, delay);
    return () => window.clearInterval(timer);
  }, [replay.active, replay.playing, replay.speed, market?.candles.length]);

  /* ------------------------------------------------------------------ */
  /* Keyboard shortcuts                                                  */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      const anyModalOpen = searchOpen || indicatorModalOpen || alertModalOpen || settingsOpen;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (event.key === '/' && !typing && !anyModalOpen) {
        event.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (event.key === 'Escape') {
        if (anyModalOpen) return;
        if (tool !== 'cursor') {
          setTool('cursor');
        } else if (narrow && rightOpen) {
          setRightOpen(false);
        }
        return;
      }
      if (replay.active && !replay.playing && !typing && !anyModalOpen) {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          stepReplay(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          stepReplay(-1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool, searchOpen, indicatorModalOpen, alertModalOpen, settingsOpen, replay.active, replay.playing, narrow, rightOpen, stepReplay]);

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */

  const activeName = market?.name ?? symbol;
  const activeQuote = displayQuote;

  const dockContent: ReactNode = (
    <>
      <div className="dock-pane" style={{ display: dockTab === 'pulse' ? undefined : 'none' }}>
        <PulsePanel
          context={pulseContext}
          analysis={analysis}
          symbol={symbol}
          timeframe={timeframe}
          loading={loading}
          aiMode={aiMode}
          portfolio={portfolioContext}
          request={pulseRequest}
          onRequestHandled={handleRequestHandled}
          onSignal={setPulseSignal}
        />
      </div>
      {dockTab === 'screener' ? (
        <div className="dock-pane">
          <ScreenerPanel onSelectSymbol={selectSymbol} onAskPulse={handleAskPulse} activeSymbol={symbol} />
        </div>
      ) : null}
      {dockTab === 'news' ? (
        <div className="dock-pane">
          <NewsPanel symbol={symbol} name={activeName} onAskPulse={handleAskPulse} />
        </div>
      ) : null}
      {dockTab === 'ideas' ? (
        <div className="dock-pane">
          <IdeasPanel onSelectSymbol={selectSymbol} onAskPulse={handleAskPulse} activeSymbol={symbol} />
        </div>
      ) : null}
      {dockTab === 'replay' ? (
        <div className="dock-pane">
          <ReplayPanel
            symbol={symbol}
            name={activeName}
            timeframe={timeframe}
            candles={market?.candles ?? []}
            replay={replay}
            onStart={startReplay}
            onExit={exitReplay}
            onTogglePlay={toggleReplayPlay}
            onStep={stepReplay}
            onSeek={seekReplay}
            onSpeed={setReplaySpeed}
          />
        </div>
      ) : null}
      {dockTab === 'aciertos' ? (
        <div className="dock-pane">
          <AciertosPanel symbol={symbol} name={activeName} timeframe={timeframe} />
        </div>
      ) : null}
    </>
  );

  return (
    <div className="app-shell">
      <TopBar
        view={view}
        onHome={handleGoHome}
        onTerminal={handleOpenTerminal}
        onPortfolio={handleGoPortfolio}
        buyAlerts={buyAlertsEnabled}
        onToggleBuyAlerts={toggleBuyAlerts}
        notifications={notifications}
        onMarkNotificationsRead={markNotificationsRead}
        onClearNotifications={clearNotifications}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenPulse={() => {
          setView('terminal');
          handleSelectDockTab('pulse');
        }}
        onSaveLayout={handleSaveLayout}
        onExportLayout={handleExportLayout}
        onImportLayout={(file) => void handleImportLayout(file)}
        onResetLayout={handleResetLayout}
        rightOpen={rightOpen}
        onToggleRight={() => setRightOpen((prev) => !prev)}
        aiMode={aiMode}
      />

      {view === 'home' ? (
        <HomeScreen
          watchlist={watchlist}
          activeSymbol={symbol}
          aiMode={aiMode}
          quotes={quotes}
          onOpenSymbol={selectSymbol}
          onOpenTerminal={handleOpenTerminal}
          onOpenSearch={() => setSearchOpen(true)}
          onAskPulse={handleAskPulse}
        />
      ) : view === 'portfolio' ? (
        <PortfolioScreen
          portfolio={portfolio}
          context={portfolioContext}
          watchlist={watchlist}
          onBuy={portfolioBuy}
          onSell={portfolioSell}
          onReset={portfolioReset}
          onOpenSymbol={selectSymbol}
          onOpenTerminal={handleOpenTerminal}
          onAskPulse={handleAskPulse}
        />
      ) : (
      <div className="workspace">
        <ToolRail
          tool={tool}
          onToolChange={handleToolChange}
          magnet={magnet}
          onToggleMagnet={() => setMagnet((prev) => !prev)}
          drawingsVisible={drawingsVisible}
          onToggleDrawingsVisible={handleToggleDrawingsVisible}
          canUndo={symbolDrawings.length > 0}
          onUndo={handleUndoDrawing}
          onClear={handleClearDrawings}
          hasDrawings={symbolDrawings.length > 0}
        />

        <main className="center-col">
          <ChartPanel
            symbol={symbol}
            market={market}
            candles={displayedCandles}
            displayQuote={activeQuote}
            loading={loading}
            error={error}
            onRetry={() => setReloadNonce((n) => n + 1)}
            timeframe={timeframe}
            onTimeframeChange={(tf) => {
              setTimeframe(tf);
              setTool('cursor');
            }}
            chartType={chartType}
            onChartTypeChange={setChartType}
            indicators={indicators}
            onOpenIndicators={() => setIndicatorModalOpen(true)}
            settings={settings}
            tool={tool}
            magnet={magnet}
            drawingsVisible={drawingsVisible}
            drawings={symbolDrawings}
            onDrawingsChange={handleDrawingsChange}
            onToolComplete={() => setTool('cursor')}
            onCancelTool={() => setTool('cursor')}
            onOpenAlert={() => setAlertModalOpen(true)}
            replay={replay}
            onToggleReplay={toggleReplay}
            inWatchlist={watchlist.includes(symbol)}
            onToggleWatchlist={toggleCurrentWatchlist}
            compare={compareOverlay}
            onSetCompare={handleSetCompare}
            pulseSignal={chartSignal}
            onToast={(title, message, kind) => notify(kind ?? 'info', title, message)}
          />

          <BottomDock
            open={dockOpen}
            tab={dockTab}
            onTabChange={handleSelectDockTab}
            onToggleOpen={() => setDockOpen((prev) => !prev)}
            replayActive={replay.active}
            tabClassName={`tab-${dockTab}`}
          >
            {dockContent}
          </BottomDock>
        </main>

        {rightOpen && narrow ? (
          <button type="button" className="right-backdrop" aria-label="Cerrar panel lateral" onClick={() => setRightOpen(false)} />
        ) : null}

        {rightOpen ? (
          <WatchlistPanel
            quotes={quotes}
            watchlist={watchlist}
            activeSymbol={symbol}
            onSelect={selectSymbol}
            onRemove={handleRemoveAlertRow}
            onOpenSearch={() => setSearchOpen(true)}
            alerts={alerts}
            onDeleteAlert={deleteAlert}
            onClearTriggered={clearTriggeredAlerts}
            onCreateAlert={() => setAlertModalOpen(true)}
            tab={rightTab}
            onTabChange={setRightTab}
            activeQuote={activeQuote}
            analysis={analysis}
            activeName={activeName}
            activeHigh52={activeHigh52}
            activeLow52={activeLow52}
            onAskPulse={(question) => handleAskPulse(question)}
            onClose={() => setRightOpen(false)}
          />
        ) : null}
      </div>
      )}

      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelect={handleSearchSelect}
        watchlist={watchlist}
        onToggleWatchlist={toggleWatchlist}
      />

      <IndicatorModal
        open={indicatorModalOpen}
        onClose={() => setIndicatorModalOpen(false)}
        indicators={indicators}
        onApply={setIndicators}
      />

      <AlertModal
        open={alertModalOpen}
        onClose={() => setAlertModalOpen(false)}
        symbol={symbol}
        name={activeName}
        currentPrice={activeQuote?.price ?? null}
        onCreate={createAlert}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={setSettings}
        aiMode={aiMode}
      />

      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.kind}`}>
            <span className="toast-icon">
              {toast.kind === 'success' ? (
                <Check size={16} />
              ) : toast.kind === 'error' ? (
                <AlertTriangle size={16} />
              ) : toast.kind === 'alert' ? (
                <BellRing size={16} />
              ) : (
                <Info size={16} />
              )}
            </span>
            <div className="toast-text">
              <strong>{toast.title}</strong>
              {toast.message ? <span>{toast.message}</span> : null}
            </div>
            <button
              type="button"
              className="toast-close"
              aria-label="Cerrar aviso"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
