import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { Candle } from '../types';

export interface VolumeProfileBin {
  low: number;
  high: number;
  mid: number;
  volume: number;
  buy: number;
  sell: number;
  inValueArea: boolean;
  isPoc: boolean;
}

export interface VolumeProfileData {
  bins: VolumeProfileBin[];
  maxVolume: number;
  totalVolume: number;
  totalBuy: number;
  totalSell: number;
  poc: number;
  vah: number;
  val: number;
  priceLow: number;
  priceHigh: number;
  candles: number;
  weighted: boolean;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Perfil de volumen por precio sobre un conjunto de velas.
 * Reparte el volumen de cada vela entre las filas que toca su rango (low–high).
 * Si el activo no tiene volumen (índices, divisas), usa peso 1 por vela.
 */
export function computeVolumeProfile(
  candles: Candle[],
  rows = 24,
  valueAreaPct = 70,
): VolumeProfileData | null {
  if (!candles.length) return null;
  const rowCount = Math.round(clampNumber(rows, 4, 80));
  let priceLow = Infinity;
  let priceHigh = -Infinity;
  for (const c of candles) {
    if (Number.isFinite(c.low)) priceLow = Math.min(priceLow, c.low);
    if (Number.isFinite(c.high)) priceHigh = Math.max(priceHigh, c.high);
  }
  if (!Number.isFinite(priceLow) || !Number.isFinite(priceHigh) || priceHigh <= priceLow) return null;
  const binSize = (priceHigh - priceLow) / rowCount;
  const bins: VolumeProfileBin[] = Array.from({ length: rowCount }, (_, i) => ({
    low: priceLow + i * binSize,
    high: priceLow + (i + 1) * binSize,
    mid: priceLow + (i + 0.5) * binSize,
    volume: 0,
    buy: 0,
    sell: 0,
    inValueArea: false,
    isPoc: false,
  }));
  let weighted = false;
  for (const c of candles) {
    const range = c.high - c.low;
    const vol = c.volume > 0 && Number.isFinite(c.volume) ? c.volume : 1;
    if (c.volume > 0 && Number.isFinite(c.volume)) weighted = true;
    const isBuy = c.close >= c.open;
    const lowBin = clampNumber(Math.floor((c.low - priceLow) / binSize), 0, rowCount - 1);
    const highBin = clampNumber(Math.floor((c.high - priceLow) / binSize), 0, rowCount - 1);
    if (range <= 0 || lowBin === highBin) {
      const bin = bins[clampNumber(Math.floor(((c.low + c.high) / 2 - priceLow) / binSize), 0, rowCount - 1)];
      bin.volume += vol;
      if (isBuy) bin.buy += vol;
      else bin.sell += vol;
      continue;
    }
    for (let b = lowBin; b <= highBin; b += 1) {
      const bin = bins[b];
      const overlap = Math.max(0, Math.min(c.high, bin.high) - Math.max(c.low, bin.low));
      if (overlap <= 0) continue;
      const w = (overlap / range) * vol;
      bin.volume += w;
      if (isBuy) bin.buy += w;
      else bin.sell += w;
    }
  }
  let maxVolume = 0;
  let pocIndex = 0;
  let totalVolume = 0;
  let totalBuy = 0;
  let totalSell = 0;
  bins.forEach((bin, index) => {
    totalVolume += bin.volume;
    totalBuy += bin.buy;
    totalSell += bin.sell;
    if (bin.volume > maxVolume) {
      maxVolume = bin.volume;
      pocIndex = index;
    }
  });
  if (!(maxVolume > 0)) return null;
  bins[pocIndex].isPoc = true;
  const target = totalVolume * clampNumber(valueAreaPct, 10, 100) / 100;
  let areaVolume = bins[pocIndex].volume;
  let lo = pocIndex;
  let hi = pocIndex;
  while (areaVolume < target && (lo > 0 || hi < rowCount - 1)) {
    const up = hi < rowCount - 1 ? bins[hi + 1].volume : -1;
    const down = lo > 0 ? bins[lo - 1].volume : -1;
    if (up >= down && hi < rowCount - 1) {
      hi += 1;
      areaVolume += bins[hi].volume;
    } else if (lo > 0) {
      lo -= 1;
      areaVolume += bins[lo].volume;
    } else {
      break;
    }
  }
  for (let b = lo; b <= hi; b += 1) bins[b].inValueArea = true;
  return {
    bins,
    maxVolume,
    totalVolume,
    totalBuy,
    totalSell,
    poc: bins[pocIndex].mid,
    vah: bins[hi].high,
    val: bins[lo].low,
    priceLow,
    priceHigh,
    candles: candles.length,
    weighted,
  };
}

export interface VolumeProfileOptions {
  candles: Candle[];
  mode: 'visible' | 'fixed';
  lookback: number;
  rows: number;
  valueAreaPct: number;
}

const UP = '#22c58b';
const DOWN = '#f2545b';
const POC = '#f59e0b';
const NEUTRAL = '#64748b';

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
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

/**
 * Primitivo de lightweight-charts que dibuja el perfil de volumen sobre el
 * panel principal, anclado al borde derecho, con POC, VAH y VAL.
 */
export class VolumeProfilePrimitive implements ISeriesPrimitive<Time> {
  private options: VolumeProfileOptions;
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private unsubscribe: (() => void) | null = null;
  private data: VolumeProfileData | null = null;
  private view: IPrimitivePaneView;
  private renderer: IPrimitivePaneRenderer;

  constructor(options: VolumeProfileOptions) {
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
    const handler = () => this.recompute();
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

  update(options: Partial<VolumeProfileOptions>): void {
    this.options = { ...this.options, ...options };
    this.recompute();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view];
  }

  private recompute(): void {
    const { candles, mode, lookback, rows, valueAreaPct } = this.options;
    const n = candles.length;
    if (!n) {
      this.data = null;
      this.requestUpdate?.();
      return;
    }
    let from = Math.max(0, n - Math.max(20, Math.round(lookback)));
    let to = n - 1;
    if (mode === 'visible' && this.chart) {
      const range = this.chart.timeScale().getVisibleLogicalRange();
      if (range) {
        from = clampNumber(Math.floor(range.from), 0, n - 1);
        to = clampNumber(Math.ceil(range.to), from, n - 1);
      }
    }
    const slice = candles.slice(from, to + 1);
    this.data = computeVolumeProfile(slice, rows, valueAreaPct);
    this.requestUpdate?.();
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const data = this.data;
    const series = this.series;
    const candleCount = this.options.candles.length;
    if (!data || !series) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width;
      const H = mediaSize.height;
      if (W < 120 || H < 80) return;
      const histW = clampNumber(W * 0.22, 92, 220);
      const maxBarW = histW;
      const xRight = W - 4;
      const binPx = Math.abs((data.priceHigh - data.priceLow) / Math.max(1, data.bins.length));
      void binPx;
      const firstY = series.priceToCoordinate(data.priceHigh);
      const lastY = series.priceToCoordinate(data.priceLow);
      if (firstY === null || lastY === null) return;
      const chartTop = Math.min(firstY, lastY);
      const chartBottom = Math.max(firstY, lastY);
      if (chartBottom < -10 || chartTop > H + 10) return;

      // Cabecera discreta sobre la zona del histograma.
      ctx.save();
      ctx.font = '600 10px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
      const header = `PERFIL DE VOLUMEN · ${data.candles} velas · ${data.bins.length} filas`;
      ctx.fillText(header, Math.max(8, xRight - maxBarW - 78), 14);
      ctx.fillStyle = 'rgba(100, 116, 139, 0.72)';
      ctx.font = '500 9.5px Inter, system-ui, sans-serif';
      const meta = data.weighted ? 'Volumen real' : 'Sin volumen: peso por vela';
      ctx.fillText(meta, Math.max(8, xRight - maxBarW - 78), 26);

      // Barras horizontales ancladas a la derecha.
      for (const bin of data.bins) {
        const yTop = series.priceToCoordinate(bin.high);
        const yBottom = series.priceToCoordinate(bin.low);
        if (yTop === null || yBottom === null) continue;
        const y = Math.min(yTop, yBottom);
        const h = Math.max(1, Math.abs(yBottom - yTop) - 1);
        if (y + h < 0 || y > H) continue;
        const ratio = bin.volume / data.maxVolume;
        const width = Math.max(1, ratio * maxBarW);
        const sellShare = bin.volume > 0 ? bin.sell / bin.volume : 0.5;
        let color: string;
        let alpha: number;
        if (bin.isPoc) {
          color = POC;
          alpha = 0.85;
        } else if (sellShare >= 0.56) {
          color = DOWN;
          alpha = bin.inValueArea ? 0.5 : 0.2;
        } else if (sellShare <= 0.44) {
          color = UP;
          alpha = bin.inValueArea ? 0.5 : 0.2;
        } else {
          color = NEUTRAL;
          alpha = bin.inValueArea ? 0.55 : 0.24;
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.fillRect(xRight - width, y, width, h);
      }
      ctx.globalAlpha = 1;

      // Líneas y etiquetas de POC, VAH y VAL.
      const tags: Array<{ label: string; price: number; color: string }> = [
        { label: 'VAH', price: data.vah, color: '#94a3b8' },
        { label: 'POC', price: data.poc, color: POC },
        { label: 'VAL', price: data.val, color: '#94a3b8' },
      ];
      const placed: Array<{ label: string; price: number; color: string; y: number }> = [];
      for (const tag of tags) {
        const y = series.priceToCoordinate(tag.price);
        if (y === null || y < -4 || y > H + 4) continue;
        placed.push({ ...tag, y });
      }
      placed.sort((a, b) => a.y - b.y);
      for (let i = 0; i < placed.length; i += 1) {
        if (i > 0 && placed[i].y - placed[i - 1].y < 18) placed[i].y = placed[i - 1].y + 18;
        if (placed[i].y > H - 4) placed[i].y = H - 4;
      }
      for (const item of placed) {
        const y = clampNumber(item.y, 10, H - 10);
        ctx.strokeStyle = item.label === 'POC' ? 'rgba(245, 158, 11, 0.7)' : 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash(item.label === 'POC' ? [] : [4, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.max(4, xRight - maxBarW - 4), y);
        ctx.lineTo(xRight, y);
        ctx.stroke();
        ctx.setLineDash([]);
        const priceText = item.price.toLocaleString('es-ES', {
          minimumFractionDigits: 0,
          maximumFractionDigits: Math.abs(item.price) >= 100 ? 2 : Math.abs(item.price) >= 1 ? 4 : 6,
        });
        const text = `${item.label} ${priceText}`;
        ctx.font = '700 9.5px Inter, system-ui, sans-serif';
        const textW = ctx.measureText(text).width;
        const chipW = textW + 12;
        const chipX = Math.max(4, xRight - maxBarW - 8 - chipW);
        const chipY = y - 8;
        roundedRect(ctx, chipX, chipY, chipW, 16, 4);
        ctx.fillStyle = item.label === 'POC' ? 'rgba(245, 158, 11, 0.92)' : 'rgba(15, 23, 42, 0.88)';
        ctx.fill();
        if (item.label !== 'POC') {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.fillStyle = item.label === 'POC' ? '#0b0e14' : '#cbd5e1';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, chipX + 6, y + 0.5);
      }
      ctx.restore();
      void candleCount;
      void chartTop;
      void chartBottom;
    });
  }
}
