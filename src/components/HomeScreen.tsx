import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CandlestickChart,
  Coins,
  ExternalLink,
  Flame,
  Loader2,
  Newspaper,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { AiSource, NewsItem, Quote, ScreenerRow } from '../types';
import { AI_SOURCE_LABELS } from '../types';
import {
  cn,
  formatPercent,
  formatPrice,
  formatRelativeTime,
  shortSymbol,
  symbolHue,
  symbolInitials,
} from '../lib/format';
import Sparkline from './Sparkline';

interface HomeScreenProps {
  watchlist: string[];
  activeSymbol: string;
  aiMode: AiSource | null;
  quotes: Record<string, Quote>;
  onOpenSymbol: (symbol: string) => void;
  onOpenTerminal: () => void;
  onOpenSearch: () => void;
  onAskPulse: (question: string, symbol?: string) => void;
}

const MARKET_STRIP: Array<{ symbol: string; label: string }> = [
  { symbol: '^GSPC', label: 'S&P 500' },
  { symbol: '^NDX', label: 'Nasdaq 100' },
  { symbol: '^DJI', label: 'Dow Jones' },
  { symbol: '^RUT', label: 'Russell 2000' },
  { symbol: '^VIX', label: 'VIX' },
  { symbol: '^GDAXI', label: 'DAX 40' },
  { symbol: '^FTSE', label: 'FTSE 100' },
  { symbol: '^N225', label: 'Nikkei 225' },
  { symbol: '^IBEX', label: 'IBEX 35' },
  { symbol: 'GC=F', label: 'Oro' },
  { symbol: 'CL=F', label: 'Petróleo WTI' },
  { symbol: 'EURUSD=X', label: 'EUR/USD' },
  { symbol: 'BTCUSDT', label: 'Bitcoin' },
  { symbol: 'ETHUSDT', label: 'Ethereum' },
];

const CRYPTO_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT'];

type MoverTab = 'gainers' | 'losers' | 'active';

const MOVER_TABS: Array<{ id: MoverTab; label: string }> = [
  { id: 'gainers', label: 'Suben más' },
  { id: 'losers', label: 'Bajan más' },
  { id: 'active', label: 'Más activos' },
];

function avatarStyle(symbol: string): { background: string } {
  const hue = symbolHue(symbol);
  return { background: `linear-gradient(135deg, hsl(${hue} 68% 44%), hsl(${(hue + 48) % 360} 70% 30%))` };
}

interface MarketRowProps {
  symbol: string;
  name: string;
  price: number | null;
  changePercent: number | null;
  spark?: number[];
  onOpen: (symbol: string) => void;
}

function MarketRow({ symbol, name, price, changePercent, spark, onOpen }: MarketRowProps) {
  const known = price !== null && changePercent !== null;
  const up = (changePercent ?? 0) >= 0;
  return (
    <button
      type="button"
      className="home-row"
      onClick={() => onOpen(symbol)}
      title={`Abrir ${shortSymbol(symbol)} en el terminal`}
    >
      <span className="home-row-sym">
        <span className="symbol-avatar xs" style={avatarStyle(symbol)}>
          {symbolInitials(symbol)}
        </span>
        <span className="home-row-names">
          <strong>{shortSymbol(symbol)}</strong>
          <span>{name}</span>
        </span>
      </span>
      <span className="home-row-spark">
        {spark && spark.length > 1 ? (
          <Sparkline data={spark} width={72} height={24} color={up ? '#22c58b' : '#f2545b'} />
        ) : null}
      </span>
      <span className="home-row-price">{price !== null ? formatPrice(price) : '—'}</span>
      <span className={cn('home-row-chg', known ? (up ? 'up' : 'down') : 'flat')}>
        {known ? (
          <>
            {up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {formatPercent(changePercent)}
          </>
        ) : (
          '—'
        )}
      </span>
    </button>
  );
}

export default function HomeScreen({
  watchlist,
  activeSymbol,
  aiMode,
  quotes,
  onOpenSymbol,
  onOpenTerminal,
  onOpenSearch,
  onAskPulse,
}: HomeScreenProps) {
  const [liveQuotes, setLiveQuotes] = useState<Record<string, Quote>>({});
  const [rows, setRows] = useState<ScreenerRow[]>([]);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsError, setNewsError] = useState<string | null>(null);
  const [extraSparks, setExtraSparks] = useState<Record<string, number[]>>({});
  const [moverTab, setMoverTab] = useState<MoverTab>('gainers');
  const [nonce, setNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const requestRef = useRef(0);

  const mergedQuotes = useMemo<Record<string, Quote>>(() => ({ ...quotes, ...liveQuotes }), [quotes, liveQuotes]);

  const symbolsParam = useMemo(
    () => Array.from(new Set([...MARKET_STRIP.map((item) => item.symbol), ...watchlist])).join(','),
    [watchlist],
  );

  /* Cotizaciones de índices, materias primas, divisas y lista del usuario */
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`/api/quotes?symbols=${encodeURIComponent(symbolsParam)}`);
        if (!response.ok) return;
        const data = await response.json().catch(() => ({}));
        if (cancelled || !Array.isArray(data.quotes)) return;
        setLiveQuotes((prev) => {
          const next = { ...prev };
          for (const quote of data.quotes as Quote[]) {
            if (quote && typeof quote.symbol === 'string') next[quote.symbol] = quote;
          }
          return next;
        });
      } catch {
        /* el siguiente intento vuelve a pedir las cotizaciones */
      }
    };
    void load();
    const timer = window.setInterval(load, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [symbolsParam, nonce]);

  /* Screener (movimientos, cripto y minigráficos) + noticias del mercado */
  useEffect(() => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setRowsLoading(true);
    setRowsError(null);
    setNewsLoading(true);
    setNewsError(null);
    const screenerPromise = fetch('/api/screener').then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || 'No se pudo cargar el mercado');
      return data as { rows?: ScreenerRow[]; updatedAt?: number };
    });
    const newsPromise = fetch('/api/news?symbol=MARKET&limit=10').then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || 'No se pudieron cargar las noticias');
      return data as { items?: NewsItem[] };
    });
    void Promise.allSettled([screenerPromise, newsPromise]).then(([screenerResult, newsResult]) => {
      if (requestRef.current !== requestId) return;
      if (screenerResult.status === 'fulfilled') {
        setRows(Array.isArray(screenerResult.value.rows) ? screenerResult.value.rows : []);
      } else {
        setRowsError(screenerResult.reason instanceof Error ? screenerResult.reason.message : 'No se pudo cargar el mercado');
      }
      if (newsResult.status === 'fulfilled') {
        setNews(Array.isArray(newsResult.value.items) ? newsResult.value.items : []);
      } else {
        setNewsError(newsResult.reason instanceof Error ? newsResult.reason.message : 'No se pudieron cargar las noticias');
      }
      setRowsLoading(false);
      setNewsLoading(false);
      setRefreshing(false);
    });
    return () => {
      requestRef.current += 1;
    };
  }, [nonce]);

  /* Minigráficos para los índices que no están en el screener */
  useEffect(() => {
    if (rowsLoading || !rows.length) return;
    const missing = MARKET_STRIP.map((item) => item.symbol).filter((symbol) => {
      const row = rows.find((item) => item.symbol === symbol);
      return !row || !row.spark || row.spark.length < 2;
    });
    if (!missing.length) return;
    let cancelled = false;
    void Promise.allSettled(
      missing.map(async (symbol) => {
        const response = await fetch(`/api/candles?symbol=${encodeURIComponent(symbol)}&timeframe=1D`);
        if (!response.ok) return null;
        const data = await response.json().catch(() => ({}));
        if (!Array.isArray(data.candles)) return null;
        const spark = (data.candles as Array<{ close?: number }>)
          .slice(-40)
          .map((candle) => Number(candle.close))
          .filter((value) => Number.isFinite(value));
        return { symbol, spark };
      }),
    ).then((results) => {
      if (cancelled) return;
      setExtraSparks((prev) => {
        const next = { ...prev };
        for (const result of results) {
          if (result.status === 'fulfilled' && result.value && result.value.spark.length > 1) {
            next[result.value.symbol] = result.value.spark;
          }
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [rows, rowsLoading]);

  const sparkBySymbol = useMemo<Record<string, number[]>>(() => {
    const map: Record<string, number[]> = { ...extraSparks };
    for (const row of rows) {
      if (row.spark && row.spark.length > 1) map[row.symbol] = row.spark;
    }
    return map;
  }, [rows, extraSparks]);

  const rowBySymbol = useMemo(() => {
    const map = new Map<string, ScreenerRow>();
    for (const row of rows) map.set(row.symbol, row);
    return map;
  }, [rows]);

  const moverRows = useMemo(() => {
    const list = [...rows];
    if (moverTab === 'gainers') list.sort((a, b) => b.changePercent - a.changePercent);
    else if (moverTab === 'losers') list.sort((a, b) => a.changePercent - b.changePercent);
    else list.sort((a, b) => b.relVol - a.relVol || Math.abs(b.changePercent) - Math.abs(a.changePercent));
    return list.slice(0, 6);
  }, [rows, moverTab]);

  const cryptoRows = useMemo(() => {
    const list: ScreenerRow[] = [];
    for (const symbol of CRYPTO_SYMBOLS) {
      const row = rowBySymbol.get(symbol);
      if (row) list.push(row);
    }
    return list;
  }, [rowBySymbol]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setNonce((value) => value + 1);
  }, []);

  const today = useMemo(
    () =>
      new Date().toLocaleDateString('es-ES', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    [],
  );
  const aiLabel = aiMode ? AI_SOURCE_LABELS[aiMode] : 'Motor local';

  const renderMoverList = () => {
    if (rowsLoading && !rows.length) {
      return (
        <div className="home-state">
          <Loader2 size={18} className="spin" />
          <span>Calculando los movimientos del mercado…</span>
        </div>
      );
    }
    if (rowsError && !rows.length) {
      return (
        <div className="home-state error">
          <AlertTriangle size={18} />
          <span>{rowsError}</span>
          <button type="button" className="btn ghost sm" onClick={refresh}>
            <RefreshCw size={12} /> Reintentar
          </button>
        </div>
      );
    }
    return (
      <div className="home-rows">
        {moverRows.map((row) => (
          <MarketRow
            key={row.symbol}
            symbol={row.symbol}
            name={row.name}
            price={row.price}
            changePercent={row.changePercent}
            spark={sparkBySymbol[row.symbol]}
            onOpen={onOpenSymbol}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="home-screen">
      <div className="home-inner">
        <header className="home-head">
          <div className="home-head-copy">
            <span className="home-kicker">Resumen de mercados · {today}</span>
            <h1>Así se mueven los mercados</h1>
            <p>Índices, tu lista, cripto y noticias de Yahoo Finance. Pulsa un activo para abrir su gráfico.</p>
          </div>
          <div className="home-head-actions">
            <button type="button" className="btn ghost sm" onClick={refresh} disabled={refreshing}>
              <RefreshCw size={13} className={refreshing ? 'spin' : ''} /> Actualizar
            </button>
            <button type="button" className="btn primary sm" onClick={onOpenTerminal}>
              <CandlestickChart size={14} /> Abrir terminal
            </button>
          </div>
        </header>

        <section className="home-ticker" aria-label="Índices y mercados">
          {MARKET_STRIP.map(({ symbol, label }) => {
            const quote = mergedQuotes[symbol];
            const hasQuote = Boolean(quote && Number.isFinite(quote.price));
            const up = (quote?.changePercent ?? 0) >= 0;
            const spark = sparkBySymbol[symbol];
            return (
              <button
                key={symbol}
                type="button"
                className="home-tick"
                onClick={() => onOpenSymbol(symbol)}
                title={`Abrir ${label} en el terminal`}
              >
                <span className="home-tick-top">
                  <span>{label}</span>
                  {hasQuote ? (
                    up ? (
                      <TrendingUp size={13} className="up-text" />
                    ) : (
                      <TrendingDown size={13} className="down-text" />
                    )
                  ) : null}
                </span>
                <strong className="home-tick-price">{hasQuote ? formatPrice(quote?.price) : '—'}</strong>
                <span className="home-tick-bottom">
                  <span className={hasQuote ? (up ? 'up-text' : 'down-text') : 'home-muted'}>
                    {hasQuote ? formatPercent(quote?.changePercent) : '—'}
                  </span>
                  {spark && spark.length > 1 ? (
                    <Sparkline data={spark} width={54} height={20} color={up ? '#22c58b' : '#f2545b'} />
                  ) : null}
                </span>
              </button>
            );
          })}
        </section>

        <div className="home-grid">
          <div className="home-col-main">
            <section className="home-card">
              <div className="home-card-head">
                <div className="home-card-title">
                  <TrendingUp size={15} />
                  <h2>Mi lista</h2>
                  <span>{watchlist.length} activos</span>
                </div>
                <button type="button" className="btn ghost sm" onClick={onOpenSearch}>
                  <Plus size={13} /> Añadir
                </button>
              </div>
              {watchlist.length === 0 ? (
                <div className="home-state">
                  <span>Tu lista está vacía.</span>
                  <small>Busca un activo y pulsa la estrella para añadirlo.</small>
                  <button type="button" className="btn primary sm" onClick={onOpenSearch}>
                    <Plus size={13} /> Añadir activo
                  </button>
                </div>
              ) : (
                <div className="home-rows">
                  {watchlist.map((symbol) => {
                    const quote = mergedQuotes[symbol];
                    const row = rowBySymbol.get(symbol);
                    return (
                      <MarketRow
                        key={symbol}
                        symbol={symbol}
                        name={quote?.name || row?.name || symbol}
                        price={quote && Number.isFinite(quote.price) ? quote.price : row?.price ?? null}
                        changePercent={
                          quote && Number.isFinite(quote.changePercent) ? quote.changePercent : row?.changePercent ?? null
                        }
                        spark={sparkBySymbol[symbol]}
                        onOpen={onOpenSymbol}
                      />
                    );
                  })}
                </div>
              )}
            </section>

            <section className="home-card">
              <div className="home-card-head">
                <div className="home-card-title">
                  <Flame size={15} />
                  <h2>Mercado ahora</h2>
                  {moverTab === 'active' ? <span>más movidos del mercado</span> : null}
                </div>
                <div className="home-tabs" role="tablist" aria-label="Filtrar movimientos del mercado">
                  {MOVER_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={moverTab === tab.id}
                      className={cn('home-tab', moverTab === tab.id && 'active')}
                      onClick={() => setMoverTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
              {renderMoverList()}
            </section>

            <section className="home-card">
              <div className="home-card-head">
                <div className="home-card-title">
                  <Coins size={15} />
                  <h2>Criptomonedas</h2>
                  <span>En vivo · Binance</span>
                </div>
              </div>
              {rowsLoading && !cryptoRows.length ? (
                <div className="home-state">
                  <Loader2 size={18} className="spin" />
                  <span>Cargando cripto…</span>
                </div>
              ) : rowsError && !cryptoRows.length ? (
                <div className="home-state error">
                  <AlertTriangle size={18} />
                  <span>{rowsError}</span>
                  <button type="button" className="btn ghost sm" onClick={refresh}>
                    <RefreshCw size={12} /> Reintentar
                  </button>
                </div>
              ) : (
                <div className="home-rows">
                  {cryptoRows.map((row) => {
                    const quote = mergedQuotes[row.symbol];
                    return (
                      <MarketRow
                        key={row.symbol}
                        symbol={row.symbol}
                        name={row.name}
                        price={quote && Number.isFinite(quote.price) ? quote.price : row.price}
                        changePercent={
                          quote && Number.isFinite(quote.changePercent) ? quote.changePercent : row.changePercent
                        }
                        spark={row.spark}
                        onOpen={onOpenSymbol}
                      />
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <aside className="home-col-side">
            <section className="home-card home-ai-card">
              <div className="home-card-title">
                <Sparkles size={15} />
                <h2>Pulse AI</h2>
                <span className="home-ai-pill">{aiLabel}</span>
              </div>
              <p>
                Pregunta por el mercado, por un activo o pide un plan con objetivo y stop. Pulse AI usa la regla
                técnica de pulso-ai y el contexto del gráfico.
              </p>
              <div className="home-ai-actions">
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() =>
                    onAskPulse(
                      `Hazme un análisis técnico completo de ${activeSymbol} y dime si hay una buena oportunidad.`,
                      activeSymbol,
                    )
                  }
                >
                  <Sparkles size={13} /> Preguntar a Pulse AI
                </button>
                <button type="button" className="btn ghost sm" onClick={onOpenTerminal}>
                  Gráfico de {shortSymbol(activeSymbol)}
                </button>
              </div>
            </section>

            <section className="home-card">
              <div className="home-card-head">
                <div className="home-card-title">
                  <Newspaper size={15} />
                  <h2>Últimas noticias</h2>
                  <span>Yahoo Finance</span>
                </div>
              </div>
              {newsLoading && !news.length ? (
                <div className="home-state">
                  <Loader2 size={18} className="spin" />
                  <span>Cargando titulares…</span>
                </div>
              ) : newsError && !news.length ? (
                <div className="home-state error">
                  <AlertTriangle size={18} />
                  <span>{newsError}</span>
                  <button type="button" className="btn ghost sm" onClick={refresh}>
                    <RefreshCw size={12} /> Reintentar
                  </button>
                </div>
              ) : !news.length ? (
                <div className="home-state">
                  <span>Sin titulares recientes.</span>
                </div>
              ) : (
                <div className="home-news">
                  {news.slice(0, 9).map((item, index) => (
                    <a
                      key={item.id}
                      href={item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="home-news-item"
                    >
                      <span className="home-news-meta">
                        <strong>{item.source || 'Yahoo Finance'}</strong>
                        <span>·</span>
                        <span>{formatRelativeTime(item.publishedAt)}</span>
                        {item.symbol && item.symbol !== 'MARKET' ? (
                          <span className="home-news-tag">{shortSymbol(item.symbol)}</span>
                        ) : null}
                        <ExternalLink size={11} className="home-news-ext" />
                      </span>
                      <span className="home-news-title">{item.title}</span>
                      {index === 0 && item.summary ? <p className="home-news-summary">{item.summary}</p> : null}
                    </a>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>

        <footer className="home-foot">
          Datos de mercado de Binance y Yahoo Finance. Las señales de Pulse AI son probabilísticas y con fines
          educativos; no son asesoramiento financiero.
        </footer>
      </div>
    </div>
  );
}
