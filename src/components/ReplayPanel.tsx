import { History, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import type { Candle, ReplayState, Timeframe } from '../types';
import { TIMEFRAME_LABELS, isIntraday } from '../types';
import { cn, formatCompact, formatDateUTC, formatPercent, formatPrice, shortSymbol } from '../lib/format';

interface ReplayPanelProps {
  symbol: string;
  name: string;
  timeframe: Timeframe;
  candles: Candle[];
  replay: ReplayState;
  onStart: () => void;
  onExit: () => void;
  onTogglePlay: () => void;
  onStep: (delta: number) => void;
  onSeek: (index: number) => void;
  onSpeed: (speed: number) => void;
}

const SPEEDS = [0.5, 1, 2, 4];

export default function ReplayPanel({
  symbol,
  name,
  timeframe,
  candles,
  replay,
  onStart,
  onExit,
  onTogglePlay,
  onStep,
  onSeek,
  onSpeed,
}: ReplayPanelProps) {
  const total = candles.length;

  if (!replay.active) {
    return (
      <div className="replay-panel">
        <div className="replay-intro">
          <span className="replay-intro-icon">
            <History size={24} />
          </span>
          <div className="replay-intro-text">
            <strong>Practica con el replay de velas</strong>
            <span>
              Reproduce el historial de {shortSymbol(symbol)} ({TIMEFRAME_LABELS[timeframe]}) vela a vela. Las velas futuras se ocultan, los indicadores y tus dibujos
              se recalculan con los datos visibles. Ideal para estudiar entradas y salidas sin mirar el resultado.
            </span>
          </div>
          <button type="button" className="btn primary" onClick={onStart} disabled={total < 10}>
            <Play size={14} /> Iniciar replay
          </button>
        </div>
        {total < 10 ? <div className="form-note">Se necesitan al menos 10 velas cargadas para usar el replay.</div> : null}
      </div>
    );
  }

  const safeIndex = Math.max(0, Math.min(total - 1, replay.index));
  const current = candles[safeIndex];
  const prev = safeIndex > 0 ? candles[safeIndex - 1] : null;
  const changePct = current && prev && prev.close ? ((current.close - prev.close) / prev.close) * 100 : 0;
  const atEnd = safeIndex >= total - 1;
  const intraday = isIntraday(timeframe);

  return (
    <div className="replay-panel active">
      <div className="replay-controls">
        <div className="replay-buttons">
          <button type="button" className="replay-ctrl" onClick={() => onStep(-1)} disabled={safeIndex <= 0} title="Vela anterior">
            <SkipBack size={17} />
          </button>
          <button
            type="button"
            className="replay-ctrl primary"
            onClick={onTogglePlay}
            title={replay.playing ? 'Pausar' : atEnd ? 'Volver a reproducir' : 'Reproducir'}
          >
            {replay.playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button type="button" className="replay-ctrl" onClick={() => onStep(1)} disabled={atEnd} title="Vela siguiente">
            <SkipForward size={17} />
          </button>
        </div>

        <div className="replay-timeline">
          <div className="replay-timeline-top">
            <span className={cn('replay-state', replay.playing && 'playing')}>
              <span className="replay-dot" />
              {replay.playing ? 'Reproduciendo' : atEnd ? 'Fin del replay' : 'En pausa'}
            </span>
            <span className="replay-date">
              {current ? formatDateUTC(current.time, intraday) : '—'}
            </span>
            <span className="replay-counter">
              Vela {safeIndex + 1} de {total}
            </span>
          </div>
          <input
            type="range"
            className="replay-range"
            min={0}
            max={Math.max(1, total - 1)}
            step={1}
            value={safeIndex}
            onChange={(event) => onSeek(Number(event.target.value))}
            aria-label="Posición del replay"
          />
          <div className="replay-timeline-labels">
            <span>{candles[0] ? formatDateUTC(candles[0].time, false) : ''}</span>
            <span>{candles[total - 1] ? formatDateUTC(candles[total - 1].time, false) : ''}</span>
          </div>
        </div>

        <div className="replay-speed-wrap">
          <span>Velocidad</span>
          <div className="replay-speed">
            {SPEEDS.map((speed) => (
              <button
                key={speed}
                type="button"
                className={cn(replay.speed === speed && 'active')}
                onClick={() => onSpeed(speed)}
              >
                {speed}x
              </button>
            ))}
          </div>
        </div>

        <button type="button" className="btn ghost sm replay-exit" onClick={onExit} title="Salir del modo replay">
          <X size={14} /> Salir
        </button>
      </div>

      {current ? (
        <div className="replay-info">
          <div className="replay-ohlc">
            <span className="replay-symbol">
              {shortSymbol(symbol)} <small>{name}</small>
            </span>
            <span className={current.close >= current.open ? 'up-text' : 'down-text'}>
              A <b>{formatPrice(current.open)}</b>
            </span>
            <span className={current.close >= current.open ? 'up-text' : 'down-text'}>
              M <b>{formatPrice(current.high)}</b>
            </span>
            <span className={current.close >= current.open ? 'up-text' : 'down-text'}>
              m <b>{formatPrice(current.low)}</b>
            </span>
            <span className={current.close >= current.open ? 'up-text' : 'down-text'}>
              C <b>{formatPrice(current.close)}</b>
            </span>
            <span className={changePct >= 0 ? 'up-text' : 'down-text'}>
              <b>{formatPercent(changePct)}</b>
            </span>
            <span className="replay-vol">Vol {formatCompact(current.volume)}</span>
          </div>
          <span className="replay-hint">
            Avanza con <kbd>←</kbd> / <kbd>→</kbd> cuando el replay está en pausa · las velas futuras están ocultas.
          </span>
        </div>
      ) : null}
    </div>
  );
}
