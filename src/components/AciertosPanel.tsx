import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, Target, Trophy } from 'lucide-react';
import type { BacktestResult, SignalRecord, Timeframe } from '../types';
import { cn, formatDateUTC, formatPercent, formatPrice, shortSymbol } from '../lib/format';
import { loadSignals, resolvePendingSignals, SIGNAL_EVENT, summarizeSignals } from '../lib/signals';

interface AciertosPanelProps {
  symbol: string;
  name: string;
  timeframe: Timeframe;
}

const BACKTEST_TFS: Timeframe[] = ['15m', '1h', '4h', '1D'];

function fmtRate(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

function dueText(dueAt: number): string {
  const diff = dueAt - Date.now();
  if (diff <= 0) return 'lista para resolver';
  const hours = Math.round(diff / 3600000);
  if (hours < 48) return `en ${Math.max(1, hours)} h`;
  return `en ${Math.round(hours / 24)} d`;
}

export default function AciertosPanel({ symbol, name, timeframe }: AciertosPanelProps) {
  const [backtest, setBacktest] = useState<BacktestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [records, setRecords] = useState<SignalRecord[]>(() => loadSignals());
  const [resolving, setResolving] = useState(false);
  const [resolveNote, setResolveNote] = useState<string | null>(null);

  const supported = BACKTEST_TFS.includes(timeframe);
  const summary = useMemo(() => summarizeSignals(records), [records]);

  useEffect(() => {
    const reload = () => setRecords(loadSignals());
    window.addEventListener(SIGNAL_EVENT, reload);
    window.addEventListener('storage', reload);
    return () => {
      window.removeEventListener(SIGNAL_EVENT, reload);
      window.removeEventListener('storage', reload);
    };
  }, []);

  useEffect(() => {
    if (!supported) {
      setBacktest(null);
      setError('El backtest de la regla Pulso AI está disponible para 15m, 1h, 4h y 1D. Cambia la temporalidad para medirla.');
      setLoading(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch(`/api/backtest?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error || 'No se pudo ejecutar el backtest');
        return data as BacktestResult;
      })
      .then((data) => {
        if (cancelled) return;
        setBacktest(data);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'No se pudo ejecutar el backtest');
        setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [symbol, timeframe, nonce, supported]);

  const resolve = useCallback(async (silent: boolean) => {
    setResolving(true);
    try {
      const next = await resolvePendingSignals();
      setRecords(next);
      if (!silent) {
        const stillDue = next.filter((item) => item.status === 'pendiente' && Date.now() >= Number(item.dueAt)).length;
        setResolveNote(
          stillDue
            ? `${stillDue} señal(es) siguen pendientes: el servidor no encontró velas suficientes todavía.`
            : 'Registro actualizado con velas reales.',
        );
      }
    } catch {
      if (!silent) setResolveNote('No se pudieron resolver las señales. Revisa la conexión.');
    } finally {
      setResolving(false);
    }
  }, []);

  useEffect(() => {
    void resolve(true);
  }, [resolve]);

  return (
    <div className="aciertos-panel">
      <section className="aciertos-col">
        <header className="aciertos-head">
          <div>
            <Trophy size={15} />
            <strong>Backtest de la regla</strong>
            <span>
              {shortSymbol(symbol)} · {timeframe} · {name}
            </span>
          </div>
          <button
            type="button"
            className="icon-btn small"
            onClick={() => setNonce((n) => n + 1)}
            title="Recalcular backtest"
            aria-label="Recalcular backtest"
            disabled={loading || !supported}
          >
            <RefreshCw size={14} />
          </button>
        </header>
        {loading ? (
          <div className="aciertos-state">
            <Loader2 size={15} className="spin" />
            Calculando aciertos históricos de la regla Pulso AI…
          </div>
        ) : error ? (
          <div className="aciertos-state error">{error}</div>
        ) : backtest ? (
          <div className="aciertos-body">
            <div className="bt-stats">
              <div className="bt-rate">
                <span>Acierto histórico</span>
                <strong>{fmtRate(backtest.winRate)}</strong>
                <small>
                  {backtest.trades} operaciones · {backtest.wins} {backtest.wins === 1 ? 'acierto' : 'aciertos'} ·{' '}
                  {backtest.losses} {backtest.losses === 1 ? 'fallo' : 'fallos'}
                </small>
              </div>
              <div className="bt-breakdown">
                <div>
                  <span>Compras</span>
                  <strong className="up-text">{fmtRate(backtest.buy.winRate)}</strong>
                  <small>
                    {backtest.buy.wins}/{backtest.buy.trades}
                  </small>
                </div>
                <div>
                  <span>Ventas</span>
                  <strong className="down-text">{fmtRate(backtest.sell.winRate)}</strong>
                  <small>
                    {backtest.sell.wins}/{backtest.sell.trades}
                  </small>
                </div>
                <div>
                  <span>ESPERAR</span>
                  <strong>{backtest.neutralSignals}</strong>
                  <small>velas sin señal</small>
                </div>
              </div>
            </div>
            <div className="bt-meta">
              <span>
                Perfil:{' '}
                <b>{backtest.profile === 'crypto' ? 'Cripto (regla general)' : 'Acciones, fondos e índices (selectivo)'}</b>
              </span>
              <span>
                Horizonte: <b>{backtest.horizonLabel || `${backtest.horizonCandles} velas`}</b>
              </span>
              <span>
                Temporalidad mayor: <b>{backtest.higherTimeframe || '—'}</b> ({backtest.higherCandles} velas)
              </span>
              <span>
                Periodo:{' '}
                <b>
                  {backtest.periodStart ? formatDateUTC(backtest.periodStart / 1000) : '—'} →{' '}
                  {backtest.periodEnd ? formatDateUTC(backtest.periodEnd / 1000) : '—'}
                </b>
              </span>
              <span>
                Velas evaluadas: <b>{backtest.candlesEvaluated}</b> de {backtest.candlesTotal} ({backtest.source})
              </span>
            </div>
            {backtest.trades === 0 ? (
              <div className="aciertos-note">La regla no generó señales COMPRAR/VENDER en este periodo y temporalidad.</div>
            ) : null}
            <div className="aciertos-note">
              Acierto = el cierre {backtest.horizonCandles} velas después se movió en la dirección de la señal. Sin comisiones ni
              deslizamiento. Los resultados pasados no garantizan resultados futuros.
            </div>
          </div>
        ) : null}
      </section>

      <section className="aciertos-col">
        <header className="aciertos-head">
          <div>
            <Target size={15} />
            <strong>Registro de señales</strong>
            <span>
              {summary.resolved} cerradas · {summary.pending} pendientes
            </span>
          </div>
          <button
            type="button"
            className="btn ghost small-btn"
            onClick={() => void resolve(false)}
            disabled={resolving}
            title="Resolver señales pendientes con velas reales"
          >
            {resolving ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} Resolver pendientes
          </button>
        </header>
        <div className="aciertos-body">
          <div className="log-summary">
            <div>
              <span>Acierto medido</span>
              <strong>{fmtRate(summary.rate)}</strong>
              <small>{summary.resolved} cerradas</small>
            </div>
            <div>
              <span>Compras</span>
              <strong className="up-text">{fmtRate(summary.buy.rate)}</strong>
              <small>
                {summary.buy.wins}/{summary.buy.resolved}
              </small>
            </div>
            <div>
              <span>Ventas</span>
              <strong className="down-text">{fmtRate(summary.sell.rate)}</strong>
              <small>
                {summary.sell.wins}/{summary.sell.resolved}
              </small>
            </div>
          </div>
          {summary.byProvider.length ? (
            <div className="log-providers">
              {summary.byProvider.map((provider) => (
                <span key={`${provider.kind}|${provider.model}`}>
                  {provider.kind}
                  {provider.model ? ` · ${provider.model}` : ''}: <b>{fmtRate(provider.rate)}</b> ({provider.wins}/{provider.resolved})
                </span>
              ))}
            </div>
          ) : null}
          <div className="log-list">
            {!records.length ? (
              <div className="aciertos-empty">
                Aún no hay señales registradas. Cuando Pulse AI emita COMPRAR o VENDER, se guardará aquí para medir su acierto
                con el precio posterior.
              </div>
            ) : null}
            {records.slice(0, 14).map((record) => (
              <div key={record.id} className="log-row">
                <span className={cn('log-signal', record.signal === 'COMPRAR' ? 'buy' : 'sell')}>
                  {record.signal === 'COMPRAR' ? 'C' : 'V'}
                </span>
                <div className="log-main">
                  <strong>
                    {shortSymbol(record.symbol)} <small>{record.timeframe}</small>
                  </strong>
                  <span>
                    {record.signal} · entrada {formatPrice(record.entryPrice)} · conf. {record.confidence}% · {record.horizonLabel}
                  </span>
                </div>
                <div className="log-status">
                  {record.status === 'pendiente' ? (
                    <>
                      <span className="pending">Pendiente</span>
                      <small>
                        vence {formatDateUTC(record.dueAt / 1000, true)} ({dueText(record.dueAt)})
                      </small>
                    </>
                  ) : (
                    <>
                      <span className={record.status === 'acierto' ? 'win' : 'loss'}>
                        {record.status === 'acierto' ? 'Acierto' : record.status === 'fallo' ? 'Fallo' : 'Descartada'}
                      </span>
                      <small>
                        {record.exitPrice != null ? `${formatPrice(record.exitPrice)}` : ''}
                        {record.changePct != null ? ` · ${formatPercent(record.changePct)}` : ''}
                      </small>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          {resolveNote ? <div className="aciertos-note">{resolveNote}</div> : null}
        </div>
      </section>
    </div>
  );
}
