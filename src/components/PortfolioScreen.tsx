import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Briefcase,
  CandlestickChart,
  History,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { PortfolioContext, PortfolioState, SearchResult } from '../types';
import {
  cn,
  formatPercent,
  formatPrice,
  formatRelativeTime,
  formatSigned,
  shortSymbol,
  symbolHue,
  symbolInitials,
} from '../lib/format';

interface PortfolioScreenProps {
  portfolio: PortfolioState;
  context: PortfolioContext;
  watchlist: string[];
  onBuy: (symbol: string, name: string, qty: number, price: number) => void;
  onSell: (symbol: string, qty: number, price: number) => void;
  onReset: () => void;
  onOpenSymbol: (symbol: string) => void;
  onOpenTerminal: () => void;
  onAskPulse: (question: string, symbol?: string) => void;
}

interface QuoteLite {
  symbol: string;
  name?: string;
  price: number;
  changePercent: number;
}

function avatarStyle(symbol: string): { background: string } {
  const hue = symbolHue(symbol);
  return { background: `linear-gradient(135deg, hsl(${hue} 68% 44%), hsl(${(hue + 48) % 360} 70% 30%))` };
}

function formatQty(qty: number): string {
  if (!Number.isFinite(qty)) return '0';
  const digits = Math.abs(qty) >= 100 ? 2 : Math.abs(qty) >= 1 ? 3 : 6;
  return qty.toLocaleString('es-ES', { maximumFractionDigits: digits });
}

export default function PortfolioScreen({
  portfolio,
  context,
  watchlist,
  onBuy,
  onSell,
  onReset,
  onOpenSymbol,
  onOpenTerminal,
  onAskPulse,
}: PortfolioScreenProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<{ symbol: string; name: string } | null>(null);
  const [quote, setQuote] = useState<QuoteLite | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [qty, setQty] = useState('');
  const searchRef = useRef(0);

  const positions = useMemo(() => [...context.positions].sort((a, b) => b.value - a.value), [context.positions]);
  const realized = useMemo(() => portfolio.trades.reduce((sum, trade) => sum + (trade.pnl ?? 0), 0), [portfolio.trades]);
  const sells = portfolio.trades.filter((trade) => trade.side === 'sell').length;

  /* Búsqueda de activos con retardo corto */
  useEffect(() => {
    const text = query.trim();
    if (!text || selected?.symbol === text) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    const id = searchRef.current + 1;
    searchRef.current = id;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(text)}`);
        const data = await response.json().catch(() => ({}));
        if (searchRef.current !== id) return;
        setSuggestions(Array.isArray(data.results) ? (data.results as SearchResult[]).slice(0, 7) : []);
      } catch {
        if (searchRef.current === id) setSuggestions([]);
      } finally {
        if (searchRef.current === id) setSearching(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, selected?.symbol]);

  const choose = useCallback((symbol: string, name?: string) => {
    setSelected({ symbol, name: name || symbol });
    setQuery(symbol);
    setSuggestions([]);
    setQuote(null);
  }, []);

  /* Cotización del activo elegido, cada 10 s */
  useEffect(() => {
    if (!selected) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    const load = async () => {
      try {
        const response = await fetch(`/api/quotes?symbols=${encodeURIComponent(selected.symbol)}`);
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        const item = Array.isArray(data.quotes) ? data.quotes[0] : null;
        if (item && Number.isFinite(item.price)) {
          setQuote({
            symbol: item.symbol,
            name: item.name,
            price: item.price,
            changePercent: Number(item.changePercent) || 0,
          });
        }
      } catch {
        /* el siguiente intento vuelve a pedir la cotización */
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(load, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selected]);

  const portfolioPosition = selected ? portfolio.positions.find((item) => item.symbol === selected.symbol) ?? null : null;
  const contextPosition = selected ? positions.find((item) => item.symbol === selected.symbol) ?? null : null;
  const price = quote?.price ?? contextPosition?.price ?? portfolioPosition?.avgPrice ?? 0;
  const quantity = Number(qty.replace(',', '.'));
  const validQty = Number.isFinite(quantity) && quantity > 0;
  const total = validQty && price > 0 ? quantity * price : 0;
  const maxQty = side === 'buy' ? (price > 0 ? context.cash / price : 0) : portfolioPosition?.qty ?? 0;
  const canSubmit = Boolean(
    selected &&
      price > 0 &&
      validQty &&
      (side === 'buy' ? total <= context.cash + 1e-6 : quantity <= (portfolioPosition?.qty ?? 0) + 1e-9),
  );
  const showSuggestions = suggestions.length > 0 && selected?.symbol !== query.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !canSubmit) return;
    const name = quote?.name || selected.name || selected.symbol;
    if (side === 'buy') onBuy(selected.symbol, name, quantity, price);
    else onSell(selected.symbol, quantity, price);
    setQty('');
  };

  const startSell = (symbol: string, name: string) => {
    setSide('sell');
    choose(symbol, name);
    setQty('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetAll = () => {
    if (!window.confirm('¿Reiniciar el portafolio virtual con 100.000 $ y borrar el historial?')) return;
    onReset();
    setSelected(null);
    setQuery('');
    setQty('');
  };

  const cashWeight = context.equity > 0 ? (context.cash / context.equity) * 100 : 0;

  return (
    <div className="home-screen pf-screen">
      <div className="home-inner">
        <header className="home-head">
          <div className="home-head-copy">
            <span className="home-kicker">Simulador · dinero ficticio</span>
            <h1>Tu portafolio de práctica</h1>
            <p>
              Compra y vende con 100.000 $ virtuales a precios de mercado. Sin riesgo y sin comisiones: sirve para practicar
              y probar ideas antes de arriesgar dinero real.
            </p>
          </div>
          <div className="home-head-actions">
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => onAskPulse('¿Cómo va mi portafolio? Revisa mis posiciones, el P/L y la concentración.', positions[0]?.symbol)}
            >
              <Sparkles size={13} /> Revisar con Pulse AI
            </button>
            <button type="button" className="btn ghost sm" onClick={onOpenTerminal}>
              <CandlestickChart size={13} /> Abrir terminal
            </button>
            <button type="button" className="btn ghost sm pf-reset" onClick={resetAll}>
              <RotateCcw size={13} /> Reiniciar
            </button>
          </div>
        </header>

        <section className="pf-stats" aria-label="Resumen del portafolio">
          <div className="pf-stat pf-stat-main">
            <span>Patrimonio total</span>
            <strong>{formatPrice(context.equity)} $</strong>
            <em className={context.pnl >= 0 ? 'up-text' : 'down-text'}>
              {context.pnl >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
              {formatSigned(context.pnl)} $ ({formatPercent(context.pnlPct)})
            </em>
          </div>
          <div className="pf-stat">
            <span>Efectivo libre</span>
            <strong>{formatPrice(context.cash)} $</strong>
            <em className="pf-muted">{context.equity > 0 ? `${cashWeight.toFixed(1)} % de la cartera` : '—'}</em>
          </div>
          <div className="pf-stat">
            <span>Invertido</span>
            <strong>{formatPrice(context.invested)} $</strong>
            <em className="pf-muted">
              {positions.length} {positions.length === 1 ? 'posición' : 'posiciones'}
            </em>
          </div>
          <div className="pf-stat">
            <span>P/L realizado</span>
            <strong className={realized >= 0 ? 'up-text' : 'down-text'}>
              {realized >= 0 ? '+' : ''}
              {formatPrice(realized)} $
            </strong>
            <em className="pf-muted">
              {sells} {sells === 1 ? 'venta cerrada' : 'ventas cerradas'}
            </em>
          </div>
        </section>

        <section className="home-card pf-alloc-card">
          <div className="pf-alloc-head">
            <span>Reparto de la cartera</span>
            <span className="pf-muted">
              {positions.length} activos · {cashWeight.toFixed(1)} % en efectivo
            </span>
          </div>
          <div className="pf-alloc-bar" role="img" aria-label="Reparto por activo">
            {positions.map((item) => (
              <span
                key={item.symbol}
                title={`${shortSymbol(item.symbol)} · ${item.weight.toFixed(1)} %`}
                style={{
                  width: `${Math.max(0, item.weight)}%`,
                  background: `hsl(${symbolHue(item.symbol)} 68% 52%)`,
                }}
              />
            ))}
            {cashWeight > 0 ? <span className="pf-alloc-cash" title={`Efectivo · ${cashWeight.toFixed(1)} %`} style={{ width: `${cashWeight}%` }} /> : null}
          </div>
          <div className="pf-alloc-legend">
            {positions.slice(0, 8).map((item) => (
              <span key={item.symbol}>
                <i style={{ background: `hsl(${symbolHue(item.symbol)} 68% 52%)` }} />
                {shortSymbol(item.symbol)} {item.weight.toFixed(1)} %
              </span>
            ))}
          </div>
        </section>

        <div className="home-grid pf-grid">
          <div className="home-col-main">
            <section className="home-card">
              <div className="home-card-head">
                <div className="home-card-title">
                  <Briefcase size={15} />
                  <h2>Posiciones abiertas</h2>
                  <span>{positions.length}</span>
                </div>
              </div>
              {positions.length === 0 ? (
                <div className="home-state">
                  <span>Aún no tienes posiciones.</span>
                  <small>Busca un activo en el panel «Operar» y haz tu primera compra virtual.</small>
                </div>
              ) : (
                <div className="pf-table-wrap">
                  <table className="pf-table">
                    <thead>
                      <tr>
                        <th>Activo</th>
                        <th className="num">Cantidad</th>
                        <th className="num">Precio medio</th>
                        <th className="num">Último</th>
                        <th className="num">Valor</th>
                        <th className="num">P/L</th>
                        <th className="num">Peso</th>
                        <th aria-label="Acciones" />
                      </tr>
                    </thead>
                    <tbody>
                      {positions.map((item) => {
                        const up = item.pnl >= 0;
                        return (
                          <tr key={item.symbol} className={cn(selected?.symbol === item.symbol && 'active-row')}>
                            <td>
                              <button type="button" className="pf-sym-btn" onClick={() => onOpenSymbol(item.symbol)} title={`Abrir ${shortSymbol(item.symbol)} en el terminal`}>
                                <span className="symbol-avatar xs" style={avatarStyle(item.symbol)}>
                                  {symbolInitials(item.symbol)}
                                </span>
                                <span className="pf-sym-names">
                                  <strong>{shortSymbol(item.symbol)}</strong>
                                  <span>{item.name}</span>
                                </span>
                              </button>
                            </td>
                            <td className="num mono">{formatQty(item.qty)}</td>
                            <td className="num mono">{formatPrice(item.avgPrice)}</td>
                            <td className="num mono">{formatPrice(item.price)}</td>
                            <td className="num mono">{formatPrice(item.value)} $</td>
                            <td className={cn('num mono', up ? 'up-text' : 'down-text')}>
                              {up ? '+' : ''}
                              {formatPrice(item.pnl)} $
                              <small>{formatPercent(item.pnlPct)}</small>
                            </td>
                            <td className="num mono">{item.weight.toFixed(1)} %</td>
                            <td>
                              <button type="button" className="btn ghost sm pf-sell-row" onClick={() => startSell(item.symbol, item.name)}>
                                Vender
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="home-card">
              <div className="home-card-head">
                <div className="home-card-title">
                  <History size={15} />
                  <h2>Historial de operaciones</h2>
                  <span>{portfolio.trades.length}</span>
                </div>
              </div>
              {portfolio.trades.length === 0 ? (
                <div className="home-state">
                  <span>Sin operaciones todavía.</span>
                  <small>Cada compra y venta virtual quedará registrada aquí.</small>
                </div>
              ) : (
                <div className="pf-trades">
                  {portfolio.trades.slice(0, 30).map((trade) => (
                    <div key={trade.id} className="pf-trade">
                      <span className={cn('pf-side', trade.side)}>{trade.side === 'buy' ? 'Compra' : 'Venta'}</span>
                      <span className="pf-trade-sym">
                        <strong>{shortSymbol(trade.symbol)}</strong>
                        <span>{trade.name}</span>
                      </span>
                      <span className="pf-trade-num mono">
                        {formatQty(trade.qty)} × {formatPrice(trade.price)}
                      </span>
                      <span className="pf-trade-total mono">{formatPrice(trade.total)} $</span>
                      <span className={cn('pf-trade-pnl mono', trade.pnl == null ? 'pf-muted' : trade.pnl >= 0 ? 'up-text' : 'down-text')}>
                        {trade.pnl == null ? '—' : `${trade.pnl >= 0 ? '+' : ''}${formatPrice(trade.pnl)} $`}
                      </span>
                      <span className="pf-trade-time">{formatRelativeTime(new Date(trade.at).toISOString())}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <aside className="home-col-side">
            <section className="home-card pf-trade-card">
              <div className="home-card-head">
                <div className="home-card-title">
                  <Wallet size={15} />
                  <h2>Operar</h2>
                  <span>Precio de mercado</span>
                </div>
              </div>
              <div className="pf-side-row">
                <button type="button" className={cn('seg-btn', side === 'buy' && 'active')} onClick={() => setSide('buy')}>
                  <TrendingUp size={13} /> Comprar
                </button>
                <button type="button" className={cn('seg-btn', side === 'sell' && 'active')} onClick={() => setSide('sell')}>
                  <TrendingDown size={13} /> Vender
                </button>
              </div>

              <form className="pf-form" onSubmit={submit}>
                <div className="pf-field">
                  <span>Activo</span>
                  <div className="pf-symbol-input">
                    <Search size={14} />
                    <input
                      value={query}
                      onChange={(event) => {
                        setQuery(event.target.value);
                        if (selected && event.target.value.trim() !== selected.symbol) setSelected(null);
                      }}
                      placeholder="Símbolo o empresa (ej. AAPL, BTC, oro)"
                      aria-label="Buscar activo para operar"
                      autoComplete="off"
                    />
                    {searching ? <Loader2 size={13} className="spin" /> : null}
                  </div>
                  {showSuggestions ? (
                    <div className="pf-suggest">
                      {suggestions.map((item) => (
                        <button key={item.symbol} type="button" className="pf-suggest-item" onClick={() => choose(item.symbol, item.name)}>
                          <strong>{shortSymbol(item.symbol)}</strong>
                          <span>{item.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {selected ? (
                  <div className="pf-quote-line">
                    <span className="symbol-avatar xs" style={avatarStyle(selected.symbol)}>
                      {symbolInitials(selected.symbol)}
                    </span>
                    <strong>{shortSymbol(selected.symbol)}</strong>
                    <span className="pf-quote-name">{quote?.name || selected.name}</span>
                    {quoteLoading && !quote ? <Loader2 size={13} className="spin" /> : null}
                    {price > 0 ? <span className="pf-quote-price">{formatPrice(price)} $</span> : null}
                    {quote ? (
                      <span className={quote.changePercent >= 0 ? 'up-text' : 'down-text'}>{formatPercent(quote.changePercent)}</span>
                    ) : null}
                  </div>
                ) : null}

                <div className="pf-field">
                  <span>Cantidad</span>
                  <div className="pf-qty-row">
                    <input
                      value={qty}
                      onChange={(event) => setQty(event.target.value.replace(',', '.'))}
                      inputMode="decimal"
                      placeholder="0"
                      aria-label="Cantidad"
                    />
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => setQty(maxQty > 0 ? String(Math.floor(maxQty * 10000) / 10000) : '')}
                      disabled={!(maxQty > 0)}
                    >
                      Máx.
                    </button>
                  </div>
                </div>

                <div className="pf-summary">
                  <span>{side === 'buy' ? 'Coste estimado' : 'Ingreso estimado'}</span>
                  <strong>{total > 0 ? `${formatPrice(total)} $` : '—'}</strong>
                </div>

                {side === 'sell' && selected && !portfolioPosition ? (
                  <p className="pf-hint">No tienes {shortSymbol(selected.symbol)} en cartera.</p>
                ) : null}
                {side === 'buy' && total > context.cash + 1e-6 ? (
                  <p className="pf-hint warn">Saldo insuficiente: te faltan {formatPrice(total - context.cash)} $.</p>
                ) : null}
                {side === 'sell' && portfolioPosition && validQty && quantity > portfolioPosition.qty + 1e-9 ? (
                  <p className="pf-hint warn">Solo tienes {formatQty(portfolioPosition.qty)} unidades.</p>
                ) : null}

                <button type="submit" className={cn('btn pf-submit', side === 'buy' ? 'primary' : 'sell')} disabled={!canSubmit}>
                  {side === 'buy' ? (
                    <>
                      <TrendingUp size={14} /> Comprar {selected ? shortSymbol(selected.symbol) : ''}
                    </>
                  ) : (
                    <>
                      <TrendingDown size={14} /> Vender {selected ? shortSymbol(selected.symbol) : ''}
                    </>
                  )}
                </button>
              </form>

              {watchlist.length ? (
                <div className="pf-quick">
                  <span>De tu lista</span>
                  <div className="filter-pills compact">
                    {watchlist.slice(0, 10).map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        className={cn('pill', selected?.symbol === sym && 'active')}
                        onClick={() => {
                          setSide('buy');
                          choose(sym);
                          setQty('');
                        }}
                      >
                        {shortSymbol(sym)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>

            <section className="home-card">
              <div className="home-card-title">
                <Sparkles size={15} />
                <h2>Pulse AI</h2>
              </div>
              <p>
                Pregunta a Pulse AI cómo va tu cartera, qué riesgos ve o qué activos destacan para comprar ahora en todo el
                mercado.
              </p>
              <div className="home-ai-actions">
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() => onAskPulse('¿Cómo va mi portafolio? Revisa mis posiciones, el P/L y la concentración.', positions[0]?.symbol)}
                >
                  <Sparkles size={13} /> Analizar mi cartera
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => onAskPulse('¿Cuáles son las mejores oportunidades para comprar ahora en todo el mercado?', positions[0]?.symbol)}
                >
                  Mejores compras
                </button>
              </div>
            </section>
          </aside>
        </div>

        <footer className="home-foot">
          Portafolio de práctica con dinero ficticio: las órdenes se ejecutan al último precio de mercado sin comisiones ni
          deslizamiento. No es asesoramiento financiero.
        </footer>
      </div>
    </div>
  );
}
