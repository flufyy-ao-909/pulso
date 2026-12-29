import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { Candle, PulseSignal, Timeframe } from '../types';
import { atr } from './indicators';
import { formatPercent, formatPrice } from './format';

/** Confianza mínima (en %) para marcar una señal como buena oportunidad. */
export const OPPORTUNITY_MIN_CONFIDENCE = 65;

/** Velas hacia delante que cubre la estimación según la temporalidad. */
const HORIZON_BARS: Partial<Record<Timeframe, number>> = {
  '15m': 16,
  '1h': 24,
  '4h': 12,
  '1D': 7,
};

export function projectionHorizonBars(timeframe: Timeframe): number {
  return HORIZON_BARS[timeframe] ?? 12;
}

/** Una señal es buena oportunidad si es COMPRAR/VENDER, tiene plan y confianza suficiente. */
export function isGoodOpportunity(signal: PulseSignal | null | undefined): boolean {
  if (!signal || !signal.plan) return false;
  if (signal.signal !== 'COMPRAR' && signal.signal !== 'VENDER') return false;
  return signal.confidence >= OPPORTUNITY_MIN_CONFIDENCE;
}

export interface PriceProjection {
  mode: 'plan' | 'range';
  direction: 1 | -1 | 0;
  startPrice: number;
  centerEnd: number;
  upper: number;
  lower: number;
  target: number | null;
  stop: number | null;
  bars: number;
  horizonLabel: string;
  confidence: number;
  opportunity: boolean;
  headline: string;
}

/**
 * Estima hacia dónde puede ir el precio en las próximas velas.
 * Con plan operativo usa objetivo y stop; sin plan dibuja un rango probable a partir del ATR.
 */
export function computePriceProjection(
  candles: Candle[],
  timeframe: Timeframe,
  signal: PulseSignal | null,
): PriceProjection | null {
  if (!candles.length || !signal) return null;
  const startPrice = candles[candles.length - 1].close;
  if (!(startPrice > 0) || !Number.isFinite(startPrice)) return null;
  const bars = projectionHorizonBars(timeframe);
  const plan = signal.plan;
  const hasPlan =
    plan !== null &&
    (signal.signal === 'COMPRAR' || signal.signal === 'VENDER') &&
    Number.isFinite(plan.target) &&
    Number.isFinite(plan.stopLoss) &&
    plan.target > 0 &&
    plan.stopLoss > 0 &&
    (signal.signal === 'COMPRAR'
      ? plan.target > startPrice && plan.stopLoss < startPrice
      : plan.target < startPrice && plan.stopLoss > startPrice);

  if (hasPlan && plan) {
    const direction = signal.signal === 'COMPRAR' ? 1 : -1;
    const changePct = ((plan.target - startPrice) / startPrice) * 100;
    return {
      mode: 'plan',
      direction,
      startPrice,
      centerEnd: plan.target,
      upper: Math.max(startPrice, plan.target, plan.stopLoss),
      lower: Math.min(startPrice, plan.target, plan.stopLoss),
      target: plan.target,
      stop: plan.stopLoss,
      bars,
      horizonLabel: signal.horizon || '',
      confidence: signal.confidence,
      opportunity: isGoodOpportunity(signal),
      headline: `Objetivo ${formatPrice(plan.target)} (${formatPercent(changePct)})`,
    };
  }

  /* Sin plan: rango probable por volatilidad (ATR) con un sesgo leve de la tendencia mayor. */
  const atrSeries = atr(candles, 14);
  let atrLast: number | null = null;
  for (let i = atrSeries.length - 1; i >= 0; i -= 1) {
    const value = atrSeries[i];
    if (value !== null && value !== undefined && Number.isFinite(value) && value > 0) {
      atrLast = value;
      break;
    }
  }
  const unit = atrLast ?? startPrice * 0.01;
  const expected = Math.min(startPrice * 0.2, Math.max(startPrice * 0.005, unit * Math.sqrt(bars) * 0.75));
  const higherTrend = signal.higher?.trend ?? '';
  const direction: 1 | -1 | 0 = higherTrend === 'Alcista' ? 1 : higherTrend === 'Bajista' ? -1 : 0;
  const drift = direction * expected * 0.2;
  const centerEnd = startPrice + drift;
  const upper = centerEnd + expected;
  const lower = Math.max(startPrice * 0.01, centerEnd - expected);
  return {
    mode: 'range',
    direction,
    startPrice,
    centerEnd,
    upper,
    lower,
    target: null,
    stop: null,
    bars,
    horizonLabel: signal.horizon || '',
    confidence: signal.confidence,
    opportunity: false,
    headline: `Rango ${formatPrice(lower)} – ${formatPrice(upper)}`,
  };
}

export interface PriceProjectionOptions {
  candles: Candle[];
  timeframe: Timeframe;
  signal: PulseSignal | null;
}

const STYLES = {
  up: {
    line: '#22c58b',
    edge: 'rgba(34, 197, 139, 0.6)',
    fill: 'rgba(34, 197, 139, 0.13)',
    zero: 'rgba(34, 197, 139, 0.015)',
    soft: 'rgba(34, 197, 139, 0.07)',
    chipText: '#d6fbec',
  },
  down: {
    line: '#f2545b',
    edge: 'rgba(242, 84, 91, 0.6)',
    fill: 'rgba(242, 84, 91, 0.13)',
    zero: 'rgba(242, 84, 91, 0.015)',
    soft: 'rgba(242, 84, 91, 0.07)',
    chipText: '#fde4e6',
  },
  neutral: {
    line: '#94a3b8',
    edge: 'rgba(148, 163, 184, 0.5)',
    fill: 'rgba(148, 163, 184, 0.1)',
    zero: 'rgba(148, 163, 184, 0.01)',
    soft: 'rgba(148, 163, 184, 0.06)',
    chipText: '#e2e8f0',
  },
};

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 6 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}…`;
}

/**
 * Primitivo de lightweight-charts que dibuja en el panel principal la estimación
 * de precio de Pulse AI: cono de proyección hacia el futuro, objetivo/stop y,
 * si hay una buena oportunidad, un recuadro destacado alrededor de la zona.
 */
export class PriceProjectionPrimitive implements ISeriesPrimitive<Time> {
  private options: PriceProjectionOptions;
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private unsubscribe: (() => void) | null = null;
  private data: PriceProjection | null = null;
  private view: IPrimitivePaneView;
  private renderer: IPrimitivePaneRenderer;

  constructor(options: PriceProjectionOptions) {
    this.options = options;
    this.renderer = { draw: (target) => this.draw(target) };
    this.view = {
      zOrder: (): PrimitivePaneViewZOrder => 'top',
      renderer: () => this.renderer,
    };
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.series = param.series as ISeriesApi<SeriesType, Time>;
    this.requestUpdate = param.requestUpdate;
    const handler = () => this.requestUpdate?.();
    try {
      param.chart.timeScale().subscribeVisibleLogicalRangeChange(handler);
      this.unsubscribe = () => param.chart.timeScale().unsubscribeVisibleLogicalRangeChange(handler);
    } catch {
      this.unsubscribe = null;
    }
    this.recompute();
  }

  detached(): void {
    if (this.unsubscribe) {
      try {
        this.unsubscribe();
      } catch {
        /* el gráfico ya se eliminó */
      }
    }
    this.unsubscribe = null;
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
    this.data = null;
  }

  update(options: Partial<PriceProjectionOptions>): void {
    this.options = { ...this.options, ...options };
    this.recompute();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view];
  }

  private recompute(): void {
    const { candles, timeframe, signal } = this.options;
    this.data = computePriceProjection(candles, timeframe, signal);
    this.requestUpdate?.();
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const data = this.data;
    const series = this.series;
    const chart = this.chart;
    const candles = this.options.candles;
    if (!data || !series || !chart || !candles.length) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width;
      const H = mediaSize.height;
      if (W < 160 || H < 90) return;

      const ts = chart.timeScale();
      const len = candles.length;
      const x0raw = ts.logicalToCoordinate((len - 1) as Logical);
      if (x0raw === null || !Number.isFinite(x0raw)) return;
      const x0 = x0raw;
      const xEndRaw = ts.logicalToCoordinate((len - 1 + data.bars) as Logical);
      const barSpacing = ts.options().barSpacing || 8;
      const xEnd = xEndRaw !== null && Number.isFinite(xEndRaw) ? xEndRaw : x0 + data.bars * barSpacing;
      if (xEnd - x0 < 12 || xEnd < -20 || x0 > W + 20) return;

      const startY = series.priceToCoordinate(data.startPrice);
      const centerY = series.priceToCoordinate(data.centerEnd);
      const upperY = series.priceToCoordinate(data.upper);
      const lowerY = series.priceToCoordinate(data.lower);
      if (startY === null || centerY === null || upperY === null || lowerY === null) return;
      const yTop = Math.min(startY, centerY, upperY, lowerY);
      const yBot = Math.max(startY, centerY, upperY, lowerY);
      if (yBot < -25 || yTop > H + 25) return;

      const style = data.mode === 'plan' ? (data.direction > 0 ? STYLES.up : STYLES.down) : STYLES.neutral;

      ctx.save();

      /* Cono de proyección: abanico desde el precio actual hasta objetivo y stop/rango. */
      const gradient = ctx.createLinearGradient(x0, 0, xEnd, 0);
      gradient.addColorStop(0, style.zero);
      gradient.addColorStop(1, style.fill);
      ctx.beginPath();
      ctx.moveTo(x0, startY);
      ctx.lineTo(xEnd, upperY);
      ctx.lineTo(xEnd, lowerY);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      ctx.lineWidth = 1;
      ctx.strokeStyle = style.edge;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x0, startY);
      ctx.lineTo(xEnd, upperY);
      ctx.moveTo(x0, startY);
      ctx.lineTo(xEnd, lowerY);
      ctx.stroke();

      /* Línea central discontinua hacia el precio estimado. */
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = style.line;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, startY);
      ctx.lineTo(xEnd, centerY);
      ctx.stroke();
      ctx.setLineDash([]);

      /* Cierre vertical del cono. */
      if (xEnd >= 0 && xEnd <= W) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = style.edge;
        ctx.beginPath();
        ctx.moveTo(xEnd, upperY);
        ctx.lineTo(xEnd, lowerY);
        ctx.stroke();
      }

      /* Punto de partida (último precio). */
      ctx.beginPath();
      ctx.arc(x0, startY, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = style.line;
      ctx.fill();
      ctx.strokeStyle = '#0b0e14';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      /* Recuadro de oportunidad: marco alrededor de toda la zona de proyección. */
      if (data.opportunity && xEnd > 0 && x0 < W) {
        const boxLeft = Math.max(x0 - 2, 1);
        const boxRight = Math.min(xEnd + 2, W - 1);
        const boxTop = Math.max(1, yTop - 8);
        const boxBot = Math.min(H - 1, yBot + 8);
        if (boxRight - boxLeft > 16 && boxBot - boxTop > 12) {
          roundedRect(ctx, boxLeft, boxTop, boxRight - boxLeft, boxBot - boxTop, 9);
          ctx.fillStyle = style.soft;
          ctx.fill();
          ctx.strokeStyle = style.line;
          ctx.lineWidth = 1.8;
          ctx.globalAlpha = 0.95;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      /* Cabecera: destaca la oportunidad o resume la estimación. */
      ctx.font = data.opportunity
        ? '800 10px Inter, system-ui, sans-serif'
        : '700 10px Inter, system-ui, sans-serif';
      const horizon = data.horizonLabel ? ` · ${data.horizonLabel}` : '';
      const headerText = data.opportunity
        ? `OPORTUNIDAD ${data.direction > 0 ? 'DE COMPRA' : 'DE VENTA'} · ${data.confidence} % · ${data.headline}${horizon}`
        : `Estimación Pulse AI · ${data.headline}${horizon}`;
      const header = fitText(ctx, headerText, W - 26);
      const headerW = ctx.measureText(header).width + 18;
      const headerH = 20;
      const headerX = clampNumber(x0 + 2, 4, Math.max(4, W - headerW - 4));
      /* Fuera de la zona de proyección: encima si cabe; si no, debajo. */
      const aboveY = yTop - 8 - headerH - (data.opportunity ? 8 : 6);
      const belowY = yBot + 8 + 8;
      const headerY = clampNumber(
        aboveY >= 4 ? aboveY : belowY + headerH <= H - 4 ? belowY : 4,
        4,
        Math.max(4, H - headerH - 4),
      );
      roundedRect(ctx, headerX, headerY, headerW, headerH, 6);
      ctx.fillStyle = data.opportunity ? style.line : 'rgba(11, 14, 20, 0.92)';
      ctx.fill();
      if (!data.opportunity) {
        ctx.strokeStyle = style.edge;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = data.opportunity
        ? data.direction > 0
          ? '#062017'
          : '#2a0a0c'
        : style.chipText;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(header, headerX + 9, headerY + headerH / 2 + 0.5);

      /* Etiquetas de precio al final de la proyección. */
      const yStop = data.stop !== null ? series.priceToCoordinate(data.stop) : null;
      const chips: Array<{ text: string; y: number; color: string }> = [];
      if (data.mode === 'plan' && data.target !== null) {
        chips.push({ text: `Objetivo ${formatPrice(data.target)}`, y: centerY, color: style.line });
        if (data.stop !== null && yStop !== null) {
          chips.push({ text: `Stop ${formatPrice(data.stop)}`, y: yStop, color: '#f2545b' });
        }
      } else {
        chips.push({ text: `Techo ${formatPrice(data.upper)}`, y: upperY, color: '#cbd5e1' });
        chips.push({ text: `Suelo ${formatPrice(data.lower)}`, y: lowerY, color: '#cbd5e1' });
      }
      chips.sort((a, b) => a.y - b.y);
      for (let i = 1; i < chips.length; i += 1) {
        if (chips[i].y - chips[i - 1].y < 22) chips[i].y = chips[i - 1].y + 22;
      }
      const last = chips.length ? chips[chips.length - 1] : null;
      if (last && last.y > H - 12) {
        const shift = last.y - (H - 12);
        for (const chip of chips) chip.y -= shift;
      }
      ctx.font = '700 10px Inter, system-ui, sans-serif';
      for (const chip of chips) {
        const chipW = ctx.measureText(chip.text).width + 14;
        const chipH = 18;
        let chipX = xEnd + 8;
        if (chipX + chipW > W - 4) chipX = xEnd - chipW - 8;
        chipX = clampNumber(chipX, 4, Math.max(4, W - chipW - 4));
        const chipY = clampNumber(chip.y, 12, Math.max(12, H - 12));
        roundedRect(ctx, chipX, chipY - chipH / 2, chipW, chipH, 4);
        ctx.fillStyle = 'rgba(11, 14, 20, 0.94)';
        ctx.fill();
        ctx.strokeStyle = chip.color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle =
          chip.color === '#f2545b' ? '#fecdd3' : chip.color === '#cbd5e1' ? '#e2e8f0' : style.chipText;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(chip.text, chipX + 7, chipY + 0.5);
      }

      ctx.restore();
    });
  }
}
