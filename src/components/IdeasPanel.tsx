import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  Sparkles,
  Target,
  ThumbsUp,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { Idea } from '../types';
import {
  cn,
  formatPrice,
  formatRelativeTime,
  shortSymbol,
  symbolHue,
  symbolInitials,
} from '../lib/format';
import Sparkline from './Sparkline';

interface IdeasPanelProps {
  onSelectSymbol: (symbol: string) => void;
  onAskPulse: (question: string, symbol: string) => void;
  activeSymbol: string;
}

export default function IdeasPanel({ onSelectSymbol, onAskPulse, activeSymbol }: IdeasPanelProps) {
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/ideas');
      const data = await response.json().catch(() => ({}));
      if (requestRef.current !== requestId) return;
      if (!response.ok) throw new Error(data?.error || 'No se pudieron generar las ideas');
      setIdeas(Array.isArray(data.ideas) ? data.ideas : []);
    } catch (err) {
      if (requestRef.current !== requestId) return;
      setError(err instanceof Error ? err.message : 'No se pudieron generar las ideas');
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  return (
    <div className="ideas-panel">
      <div className="dock-toolbar">
        <div className="dock-toolbar-left">
          <span className="dock-caption">
            <Sparkles size={13} /> Ideas técnicas generadas por Pulse AI con velas diarias reales. No es asesoramiento financiero.
          </span>
        </div>
        <div className="dock-toolbar-right">
          <button type="button" className="btn ghost sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> Nuevas ideas
          </button>
        </div>
      </div>

      <div className="ideas-body">
        {loading && !ideas.length ? (
          <div className="ideas-row">
            {[0, 1, 2, 3].map((i) => (
              <div className="idea-card skeleton" key={i}>
                <span className="sk sk-line w40" />
                <span className="sk sk-line w90" />
                <span className="sk sk-line w70" />
                <span className="sk sk-line w100 tall" />
              </div>
            ))}
          </div>
        ) : null}

        {error && !loading ? (
          <div className="panel-state">
            <AlertTriangle size={22} />
            <strong>No se pudieron generar las ideas</strong>
            <span>{error}</span>
            <button type="button" className="btn primary sm" onClick={() => void load()}>
              <RefreshCw size={13} /> Reintentar
            </button>
          </div>
        ) : null}

        {!error && !loading && !ideas.length ? (
          <div className="panel-state">
            <Sparkles size={22} />
            <strong>Sin ideas por ahora</strong>
            <span>No hay suficientes datos para construir escenarios. Inténtalo de nuevo en unos minutos.</span>
          </div>
        ) : null}

        {ideas.length > 0 ? (
          <div className={cn('ideas-row', loading && 'refreshing')}>
            {ideas.map((idea) => {
              const isLong = idea.direction === 'long';
              const hue = symbolHue(idea.symbol);
              const isLiked = Boolean(liked[idea.id]);
              return (
                <article
                  key={idea.id}
                  className={cn('idea-card', isLong ? 'long' : 'short', idea.symbol === activeSymbol && 'active')}
                  onClick={() => onSelectSymbol(idea.symbol)}
                >
                  <div className="idea-head">
                    <span
                      className="symbol-avatar xs"
                      style={{ background: `linear-gradient(135deg, hsl(${hue} 68% 44%), hsl(${(hue + 48) % 360} 70% 30%))` }}
                    >
                      {symbolInitials(idea.symbol)}
                    </span>
                    <div className="idea-symbol">
                      <strong>{shortSymbol(idea.symbol)}</strong>
                      <span>{idea.name}</span>
                    </div>
                    <span className={cn('direction-pill', isLong ? 'long' : 'short')}>
                      {isLong ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                      {isLong ? 'Largo' : 'Corto'}
                    </span>
                    <span className="idea-tf">{idea.timeframe}</span>
                  </div>

                  <h4 className="idea-title">{idea.title}</h4>
                  <p className="idea-thesis">{idea.thesis}</p>

                  <div className="idea-visual">
                    <Sparkline data={idea.spark} width={118} height={38} fill strokeWidth={1.8} />
                    <div className="idea-levels">
                      <div>
                        <span>Entrada</span>
                        <strong>{formatPrice(idea.entry)}</strong>
                      </div>
                      <div>
                        <span>Stop</span>
                        <strong className="down-text">{formatPrice(idea.stop)}</strong>
                      </div>
                      <div>
                        <span>Objetivo</span>
                        <strong className="up-text">{formatPrice(idea.target)}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="idea-confidence">
                    <div className="idea-conf-head">
                      <span>
                        <Target size={12} /> Confianza {idea.confidence}%
                      </span>
                      <span>Score {idea.score}/100</span>
                    </div>
                    <div className="conf-track">
                      <span
                        className={isLong ? 'long' : 'short'}
                        style={{ width: `${idea.confidence}%` }}
                      />
                    </div>
                  </div>

                  <div className="idea-foot">
                    <div className="idea-author">
                      <span className="idea-ai-badge">
                        <Sparkles size={11} /> {idea.author}
                      </span>
                      <span className="idea-time">{formatRelativeTime(new Date(idea.createdAt).toISOString())}</span>
                    </div>
                    <div className="idea-actions">
                      <button
                        type="button"
                        className={cn('idea-like', isLiked && 'liked')}
                        onClick={(event) => {
                          event.stopPropagation();
                          setLiked((prev) => ({ ...prev, [idea.id]: !prev[idea.id] }));
                        }}
                        title="Me gusta"
                        aria-pressed={isLiked}
                      >
                        <ThumbsUp size={13} fill={isLiked ? 'currentColor' : 'none'} />
                        <span>{idea.likes + (isLiked ? 1 : 0)}</span>
                      </button>
                      <button
                        type="button"
                        className="pulse-mini-btn"
                        onClick={(event) => {
                          event.stopPropagation();
                          onAskPulse(
                            `Analiza la idea ${isLong ? 'larga' : 'corta'} de ${idea.symbol}: entrada ${idea.entry}, stop ${idea.stop} y objetivo ${idea.target}. ¿Sigue vigente?`,
                            idea.symbol,
                          );
                        }}
                      >
                        <Sparkles size={13} /> Analizar
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
