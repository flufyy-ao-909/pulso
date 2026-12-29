import { AlertTriangle, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import type { PulseSignal } from '../types';
import { AI_SOURCE_LABELS } from '../types';
import { cn, formatPrice } from '../lib/format';
import { isGoodOpportunity, OPPORTUNITY_MIN_CONFIDENCE } from '../lib/priceProjection';

interface SignalCardProps {
  signal: PulseSignal | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onAsk: (question: string) => void;
}

const SIGNAL_META: Record<PulseSignal['signal'], { label: string; cls: string; color: string }> = {
  COMPRAR: { label: 'COMPRAR', cls: 'buy', color: '#22c58b' },
  VENDER: { label: 'VENDER', cls: 'sell', color: '#f2545b' },
  ESPERAR: { label: 'ESPERAR', cls: 'wait', color: '#f59e0b' },
};

export default function SignalCard({ signal, loading, error, onRetry, onAsk }: SignalCardProps) {
  if (loading && !signal) {
    return (
      <div className="signal-card state">
        <Sparkles size={14} />
        <span>Calculando la señal de la regla Pulso AI…</span>
      </div>
    );
  }
  if (error && !signal) {
    return (
      <div className="signal-card state error">
        <AlertTriangle size={14} />
        <span>{error}</span>
        <button type="button" className="icon-btn small" onClick={onRetry} title="Reintentar" aria-label="Reintentar señal">
          <RefreshCw size={13} />
        </button>
      </div>
    );
  }
  if (!signal) return null;
  const meta = SIGNAL_META[signal.signal];
  const plan = signal.plan;
  const sourceLabel = AI_SOURCE_LABELS[signal.source] || 'Motor local';
  const opportunity = isGoodOpportunity(signal);
  return (
    <article className={cn('signal-card', meta.cls, opportunity && 'opportunity')}>
      <header className="signal-head">
        <div className="signal-head-title">
          <Sparkles size={13} />
          <strong>Señal Pulse AI</strong>
          <span className="signal-engine">{sourceLabel}</span>
          {opportunity ? (
            <span
              className="signal-opp"
              title={`Buena oportunidad: confianza ≥ ${OPPORTUNITY_MIN_CONFIDENCE} % con plan operativo`}
            >
              Oportunidad
            </span>
          ) : null}
        </div>
        <div className="signal-head-actions">
          {signal.higher ? (
            <span className="signal-higher" title="Tendencia de la temporalidad mayor">
              {signal.higher.tf} · {signal.higher.trend}
            </span>
          ) : null}
          <button
            type="button"
            className="icon-btn small"
            onClick={onRetry}
            title="Recalcular señal"
            aria-label="Recalcular señal"
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </header>

      <div className="signal-main">
        <div className="signal-verdict">
          <span className="signal-badge">{meta.label}</span>
          <div
            className="signal-confidence"
            style={{
              background: `conic-gradient(${meta.color} ${Math.max(0, Math.min(100, signal.confidence)) * 3.6}deg, rgba(148, 163, 184, 0.16) 0deg)`,
            }}
            title={`Confianza ${signal.confidence} %`}
          >
            <span>{signal.confidence}%</span>
          </div>
        </div>
        <div className="signal-copy">
          <p>{signal.summary}</p>
          {plan ? (
            <div className="signal-plan">
              <div>
                <span>Entrada</span>
                <strong>{formatPrice(plan.entry)}</strong>
              </div>
              <div>
                <span>Objetivo</span>
                <strong className="up-text">{formatPrice(plan.target)}</strong>
              </div>
              <div>
                <span>Stop</span>
                <strong className="down-text">{formatPrice(plan.stopLoss)}</strong>
              </div>
              <div>
                <span>R:B</span>
                <strong>{plan.riskReward != null ? `1:${plan.riskReward.toFixed(2).replace('.', ',')}` : '—'}</strong>
              </div>
            </div>
          ) : (
            <div className="signal-noplan">
              {signal.signal === 'ESPERAR'
                ? 'Sin plan operativo: la regla recomienda esperar una señal más clara.'
                : 'El modelo no propuso niveles coherentes para este plan. Revisa la señal o vuelve a analizar.'}
            </div>
          )}
        </div>
      </div>

      {signal.reasons.length || signal.risks.length ? (
        <div className="signal-details">
          {signal.reasons.length ? (
            <ul className="signal-reasons">
              {signal.reasons.slice(0, 4).map((reason, index) => (
                <li key={index}>{reason}</li>
              ))}
            </ul>
          ) : null}
          {signal.risks.length ? (
            <div className="signal-risk">
              <ShieldAlert size={12} />
              <span>{signal.risks[0]}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      <footer className="signal-foot">
        <span>Horizonte: {signal.horizon}</span>
        <span>Voto: {signal.vote}</span>
        <button
          type="button"
          className="signal-ask"
          onClick={() =>
            onAsk(
              `Explícame la señal de ${signal.symbol} en ${signal.timeframe}: ${signal.signal} con confianza ${signal.confidence} %.`,
            )
          }
        >
          Preguntar a Pulse
        </button>
      </footer>
      {signal.notice ? <div className="msg-notice">{signal.notice}</div> : null}
      <div className="signal-disclaimer">Señal probabilística con fines educativos. No es asesoramiento financiero.</div>
    </article>
  );
}
