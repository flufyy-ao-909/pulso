import { useMemo } from 'react';
import {
  Bell,
  BellRing,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { Alert, Quote } from '../types';
import type { MarketAnalysis } from '../lib/analysis';
import {
  cn,
  formatCompact,
  formatPercent,
  formatPrice,
  formatRelativeTime,
  formatSigned,
  shortSymbol,
  symbolHue,
  symbolInitials,
} from '../lib/format';

interface WatchlistPanelProps {
  quotes: Record<string, Quote>;
  watchlist: string[];
  activeSymbol: string;
  onSelect: (symbol: string) => void;
  onRemove: (symbol: string) => void;
  onOpenSearch: () => void;
  alerts: Alert[];
  onDeleteAlert: (id: string) => void;
  onClearTriggered: () => void;
  onCreateAlert: () => void;
  tab: 'watchlist' | 'alerts';
  onTabChange: (tab: 'watchlist' | 'alerts') => void;
  activeQuote: Quote | null;
  analysis: MarketAnalysis | null;
  activeName: string;
  activeHigh52: number | null;
  activeLow52: number | null;
  onAskPulse: (question: string) => void;
  onClose: () => void;
}

export default function WatchlistPanel({
  quotes,
  watchlist,
  activeSymbol,
  onSelect,
  onRemove,
  onOpenSearch,
  alerts,
  onDeleteAlert,
  onClearTriggered,
  onCreateAlert,
  tab,
  onTabChange,
  activeQuote,
  analysis,
  activeName,
  activeHigh52,
  activeLow52,
  onAskPulse,
  onClose,
}: WatchlistPanelProps) {
  const activeAlerts = useMemo(() => alerts.filter((a) => !a.triggeredAt).length, [alerts]);
  const sortedAlerts = useMemo(() => {
    return [...alerts].sort((a, b) => {
      if (Boolean(a.triggeredAt) !== Boolean(b.triggeredAt)) return a.triggeredAt ? 1 : -1;
      return (b.triggeredAt ?? b.createdAt) - (a.triggeredAt ?? a.createdAt);
    });
  }, [alerts]);
  const triggeredCount = alerts.length - activeAlerts;

  return (
    <aside className="right-sidebar open">
      <div className="sidebar-tabs">
        <button
          type="button"
          className={cn('sidebar-tab', tab === 'watchlist' && 'active')}
          onClick={() => onTabChange('watchlist')}
        >
          <Star size={14} />
          <span>Lista</span>
          <span className="tab-count">{watchlist.length}</span>
        </button>
        <button
          type="button"
          className={cn('sidebar-tab', tab === 'alerts' && 'active')}
          onClick={() => onTabChange('alerts')}
        >
          <Bell size={14} />
          <span>Alertas</span>
          {activeAlerts > 0 ? <span className="tab-count accent">{activeAlerts}</span> : null}
        </button>
        <button type="button" className="icon-btn small sidebar-close" onClick={onClose} aria-label="Cerrar panel">
          <X size={16} />
        </button>
      </div>

      {tab === 'watchlist' ? (
        <>
          <div className="watch-toolbar">
            <div>
              <strong>Mi lista principal</strong>
              <span> Sigue tus activos en tiempo real</span>
            </div>
            <div className="watch-toolbar-actions">
              <button type="button" className="icon-btn small" onClick={onOpenSearch} title="Buscar activos">
                <Search size={15} />
              </button>
              <button type="button" className="icon-btn small accent" onClick={onOpenSearch} title="Añadir activo a la lista">
                <Plus size={16} />
              </button>
            </div>
          </div>

          <div className="watch-columns">
            <span>Símbolo</span>
            <span>Último · Var. %</span>
          </div>

          <div className="watch-list">
            {watchlist.length === 0 ? (
              <div className="empty-soft tall">
                <Star size={22} />
                <span>Tu lista está vacía.</span>
                <small>Busca un activo y pulsa la estrella para seguirlo.</small>
                <button type="button" className="btn primary sm" onClick={onOpenSearch}>
                  <Plus size={14} /> Añadir activo
                </button>
              </div>
            ) : null}
            {watchlist.map((symbol) => {
              const quote = quotes[symbol];
              const hue = symbolHue(symbol);
              const up = (quote?.changePercent ?? 0) >= 0;
              return (
                <div
                  key={symbol}
                  role="button"
                  tabIndex={0}
                  className={cn('watch-row', symbol === activeSymbol && 'active')}
                  onClick={() => onSelect(symbol)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelect(symbol);
                    }
                  }}
                >
                  <span
                    className="symbol-avatar xs"
                    style={{ background: `linear-gradient(135deg, hsl(${hue} 68% 44%), hsl(${(hue + 48) % 360} 70% 30%))` }}
                  >
                    {symbolInitials(symbol)}
                  </span>
                  <div className="watch-symbol">
                    <strong>{shortSymbol(symbol)}</strong>
                    <span>{quote?.name || symbol}</span>
                  </div>
                  <div className="watch-price">
                    <strong>{quote ? formatPrice(quote.price) : '—'}</strong>
                    <span className={up ? 'up-text' : 'down-text'}>
                      {quote ? formatPercent(quote.changePercent) : '—'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="watch-remove"
                    title="Quitar de la lista"
                    aria-label={`Quitar ${symbol} de la lista`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemove(symbol);
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="key-data">
            <div className="key-data-head">
              <div>
                <strong>Datos clave</strong>
                <span>{activeName || activeSymbol}</span>
              </div>
              {analysis ? (
                <span className={cn('bias-chip', `bias-${analysis.bias.toLowerCase()}`)}>
                  {analysis.bias} · {analysis.score}
                </span>
              ) : null}
            </div>
            <div className="key-grid">
              <div>
                <span>Apertura</span>
                <strong>{activeQuote?.open ? formatPrice(activeQuote.open) : '—'}</strong>
              </div>
              <div>
                <span>Máximo día</span>
                <strong>{formatPrice(activeQuote?.high)}</strong>
              </div>
              <div>
                <span>Mínimo día</span>
                <strong>{formatPrice(activeQuote?.low)}</strong>
              </div>
              <div>
                <span>Volumen</span>
                <strong>{formatCompact(activeQuote?.volume)}</strong>
              </div>
              <div>
                <span>Máx. 52 sem.</span>
                <strong>{formatPrice(activeHigh52)}</strong>
              </div>
              <div>
                <span>Mín. 52 sem.</span>
                <strong>{formatPrice(activeLow52)}</strong>
              </div>
              <div>
                <span>Rango del periodo</span>
                <strong>
                  {analysis && analysis.lowPeriod ? `${formatPrice(analysis.lowPeriod)} – ${formatPrice(analysis.highPeriod)}` : '—'}
                </strong>
              </div>
              <div>
                <span>Volatilidad ATR</span>
                <strong>{analysis?.atrPct != null ? formatPercent(analysis.atrPct, false) : '—'}</strong>
              </div>
            </div>
            <div className="key-data-foot">
              <div className={cn('key-change', (activeQuote?.changePercent ?? 0) >= 0 ? 'up-text' : 'down-text')}>
                {(activeQuote?.changePercent ?? 0) >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                <span>
                  {activeQuote ? formatSigned(activeQuote.change) : '—'} ({activeQuote ? formatPercent(activeQuote.changePercent) : '—'})
                </span>
              </div>
              <button type="button" className="pulse-mini-btn" onClick={() => onAskPulse(`Haz un análisis técnico de ${activeSymbol}`)}>
                <Sparkles size={13} /> Analizar con Pulse
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="watch-toolbar">
            <div>
              <strong>Alertas de precio</strong>
              <span> Avisos cuando el precio cruza tu nivel</span>
            </div>
            <button type="button" className="btn primary sm" onClick={onCreateAlert}>
              <Plus size={14} /> Nueva
            </button>
          </div>
          <div className="alerts-note">
            <BellRing size={14} />
            <span>Las alertas se comprueban mientras Pulso esté abierto en este navegador.</span>
          </div>
          <div className="alerts-list">
            {!sortedAlerts.length ? (
              <div className="empty-soft tall">
                <Bell size={22} />
                <span>Sin alertas todavía.</span>
                <small>Crea una alerta para vigilar un nivel de precio de {shortSymbol(activeSymbol)}.</small>
              </div>
            ) : null}
            {sortedAlerts.map((alert) => {
              const hue = symbolHue(alert.symbol);
              const triggered = Boolean(alert.triggeredAt);
              return (
                <div key={alert.id} className={cn('alert-row', triggered && 'triggered')}>
                  <span
                    className="symbol-avatar xs"
                    style={{ background: `linear-gradient(135deg, hsl(${hue} 68% 44%), hsl(${(hue + 48) % 360} 70% 30%))` }}
                  >
                    {symbolInitials(alert.symbol)}
                  </span>
                  <div className="alert-info">
                    <strong>
                      {shortSymbol(alert.symbol)}{' '}
                      <em className={alert.condition === 'above' ? 'up-text' : 'down-text'}>
                        {alert.condition === 'above' ? '≥' : '≤'} {formatPrice(alert.price)}
                      </em>
                    </strong>
                    <span>
                      {triggered
                        ? `Activada ${formatRelativeTime(new Date(alert.triggeredAt as number).toISOString())} a ${formatPrice(alert.triggeredPrice)}`
                        : `Precio actual ${formatPrice(quotes[alert.symbol]?.price)}`}
                    </span>
                  </div>
                  <span className={cn('alert-status', triggered && 'done')}>{triggered ? 'Activada' : 'Activa'}</span>
                  <button
                    type="button"
                    className="icon-btn small danger-hover"
                    onClick={() => onDeleteAlert(alert.id)}
                    title="Eliminar alerta"
                    aria-label="Eliminar alerta"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
          {triggeredCount > 0 ? (
            <div className="alerts-foot">
              <button type="button" className="btn ghost sm" onClick={onClearTriggered}>
                Limpiar activadas ({triggeredCount})
              </button>
            </div>
          ) : null}
        </>
      )}
    </aside>
  );
}
