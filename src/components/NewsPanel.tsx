import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, Newspaper, RefreshCw, Sparkles } from 'lucide-react';
import type { NewsItem } from '../types';
import { cn, formatRelativeTime, shortSymbol, symbolHue, symbolInitials } from '../lib/format';

interface NewsPanelProps {
  symbol: string;
  name: string;
  onAskPulse: (question: string, symbol?: string) => void;
}

export default function NewsPanel({ symbol, name, onAskPulse }: NewsPanelProps) {
  const [scope, setScope] = useState<'symbol' | 'market'>('symbol');
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setError(null);
    const feed = scope === 'market' ? 'MARKET' : symbol;
    try {
      const response = await fetch(`/api/news?symbol=${encodeURIComponent(feed)}&limit=${scope === 'market' ? 24 : 16}`);
      const data = await response.json().catch(() => ({}));
      if (requestRef.current !== requestId) return;
      if (!response.ok) throw new Error(data?.error || 'No se pudieron cargar las noticias');
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      if (requestRef.current !== requestId) return;
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las noticias');
      setItems([]);
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, [scope, symbol]);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  return (
    <div className="news-panel">
      <div className="dock-toolbar">
        <div className="dock-toolbar-left">
          <div className="segmented slim">
            <button type="button" className={cn(scope === 'symbol' && 'active')} onClick={() => setScope('symbol')}>
              {shortSymbol(symbol)}
            </button>
            <button type="button" className={cn(scope === 'market' && 'active')} onClick={() => setScope('market')}>
              Mercado
            </button>
          </div>
          <span className="dock-caption">
            {scope === 'symbol' ? `Titulares recientes de ${name}` : 'Últimas noticias de mercados globales'} · Yahoo Finance
          </span>
        </div>
        <div className="dock-toolbar-right">
          {scope === 'symbol' ? (
            <button
              type="button"
              className="pulse-mini-btn"
              onClick={() => onAskPulse(`Resume las noticias más recientes de ${symbol} y su posible impacto en el precio.`, symbol)}
            >
              <Sparkles size={13} /> Resumir con Pulse AI
            </button>
          ) : null}
          <button type="button" className="btn ghost sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> Actualizar
          </button>
        </div>
      </div>

      <div className="news-body">
        {loading && !items.length ? (
          <div className="news-grid">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div className="news-card skeleton" key={i}>
                <span className="sk sk-line w40" />
                <span className="sk sk-line w90" />
                <span className="sk sk-line w70" />
                <span className="sk sk-line w80" />
              </div>
            ))}
          </div>
        ) : null}

        {error && !loading ? (
          <div className="panel-state">
            <AlertTriangle size={22} />
            <strong>No se pudieron cargar las noticias</strong>
            <span>{error}</span>
            <button type="button" className="btn primary sm" onClick={() => void load()}>
              <RefreshCw size={13} /> Reintentar
            </button>
          </div>
        ) : null}

        {!error && !loading && !items.length ? (
          <div className="panel-state">
            <Newspaper size={22} />
            <strong>Sin titulares recientes</strong>
            <span>El feed de Yahoo Finance no devolvió noticias para este activo. Prueba con «Mercado».</span>
          </div>
        ) : null}

        {items.length > 0 ? (
          <div className={cn('news-grid', loading && 'refreshing')}>
            {items.map((item) => {
              const source = item.source || 'Yahoo Finance';
              const hue = symbolHue(source);
              return (
                <a key={item.id} href={item.link} target="_blank" rel="noopener noreferrer" className="news-card">
                  <div className="news-card-top">
                    <span
                      className="news-source-avatar"
                      style={{ background: `hsl(${hue} 55% 28%)`, color: `hsl(${hue} 85% 78%)` }}
                    >
                      {source.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="news-source-name">{source}</span>
                    <span className="news-dot">·</span>
                    <span className="news-time">{formatRelativeTime(item.publishedAt)}</span>
                    <ExternalLink size={13} className="news-ext" />
                  </div>
                  <h4 className="news-title">{item.title}</h4>
                  {item.summary ? <p className="news-summary">{item.summary}</p> : null}
                  {scope === 'market' && item.symbol !== 'MARKET' ? (
                    <div className="news-tags">
                      <span className="news-tag">
                        <span
                          className="symbol-avatar tiny"
                          style={{ background: `linear-gradient(135deg, hsl(${symbolHue(item.symbol)} 68% 44%), hsl(${(symbolHue(item.symbol) + 48) % 360} 70% 30%))` }}
                        >
                          {symbolInitials(item.symbol)}
                        </span>
                        {shortSymbol(item.symbol)}
                      </span>
                    </div>
                  ) : null}
                </a>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
