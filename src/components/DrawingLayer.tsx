import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import type { UTCTimestamp } from 'lightweight-charts';
import type { Candle, DrawTool, Drawing, DrawingPoint, Timeframe, Tool } from '../types';
import { isIntraday } from '../types';
import type { DrawingApi } from './PriceChart';
import { clamp, colorWithAlpha, formatDateUTC, formatPercent, formatPrice, formatSigned, uid } from '../lib/format';

interface DrawingLayerProps {
  api: DrawingApi | null;
  symbol: string;
  timeframe: Timeframe;
  tool: Tool;
  magnet: boolean;
  visible: boolean;
  drawings: Drawing[];
  dataVersion: string;
  onChange: (drawings: Drawing[]) => void;
  onToolComplete: () => void;
  onCancelTool: () => void;
}

interface Pt {
  x: number;
  y: number;
}

const TOOL_COLORS: Record<DrawTool, string> = {
  trend: '#38bdf8',
  ray: '#38bdf8',
  hline: '#f59e0b',
  vline: '#a78bfa',
  rect: '#22c58b',
  channel: '#a78bfa',
  fib: '#f59e0b',
  longPos: '#22c58b',
  shortPos: '#f2545b',
  text: '#e2e8f0',
  measure: '#38bdf8',
};

const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

function nearestCandleIndex(candles: Candle[], targetTime: number): number {
  if (!candles.length) return -1;
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < targetTime) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(candles[lo - 1].time - targetTime) <= Math.abs(candles[lo].time - targetTime)) {
    return lo - 1;
  }
  return lo;
}

export default function DrawingLayer({
  api,
  symbol,
  timeframe,
  tool,
  magnet,
  visible,
  drawings,
  dataVersion,
  onChange,
  onToolComplete,
  onCancelTool,
}: DrawingLayerProps) {
  const [draft, setDraft] = useState<DrawingPoint[]>([]);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [, setTick] = useState(0);
  const draftRef = useRef<DrawingPoint[]>([]);
  draftRef.current = draft;
  const toolRef = useRef<Tool>(tool);
  toolRef.current = tool;
  const magnetRef = useRef(magnet);
  magnetRef.current = magnet;

  const bump = useCallback(() => setTick((t) => (t + 1) % 1000000), []);

  const syncSize = useCallback(() => {
    if (!api) return;
    const pane = api.chart.paneSize(0);
    setSize((prev) => (prev.w === pane.width && prev.h === pane.height ? prev : { w: pane.width, h: pane.height }));
  }, [api]);

  const refresh = useCallback(() => {
    syncSize();
    bump();
  }, [syncSize, bump]);

  useEffect(() => {
    if (!api) return;
    const { chart, container } = api;
    refresh();
    const observer = new ResizeObserver(refresh);
    observer.observe(container);
    const onRange = () => refresh();
    chart.timeScale().subscribeVisibleTimeRangeChange(onRange);
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    chart.subscribeCrosshairMove(onRange);
    window.addEventListener('resize', onRange);
    return () => {
      observer.disconnect();
      chart.timeScale().unsubscribeVisibleTimeRangeChange(onRange);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
      chart.unsubscribeCrosshairMove(onRange);
      window.removeEventListener('resize', onRange);
    };
  }, [api, refresh]);

  useEffect(() => {
    refresh();
  }, [dataVersion, drawings, tool, timeframe, refresh]);

  useEffect(() => {
    setDraft([]);
    setCursor(null);
  }, [tool, symbol, timeframe]);

  const pointFromXY = useCallback(
    (x: number, y: number): DrawingPoint | null => {
      if (!api) return null;
      const pane = api.chart.paneSize(0);
      const candles = api.getCandles();
      if (!candles.length || pane.width <= 0 || pane.height <= 0) return null;
      const cx = clamp(x, 0, pane.width - 1);
      const cy = clamp(y, 0, pane.height - 1);
      const logical = api.chart.timeScale().coordinateToLogical(cx);
      const index = clamp(Math.round(logical ?? candles.length - 1), 0, candles.length - 1);
      const candle = candles[index];
      const rawPrice = api.series.coordinateToPrice(cy);
      if (rawPrice === null || !Number.isFinite(Number(rawPrice))) return null;
      let price: number = Number(rawPrice);
      if (magnetRef.current) {
        const candidates = [candle.open, candle.high, candle.low, candle.close];
        price = candidates.reduce((best, value) => (Math.abs(value - price) < Math.abs(best - price) ? value : best), candidates[0]);
      }
      return { time: candle.time, price };
    },
    [api],
  );

  const toXY = useCallback(
    (point: DrawingPoint): Pt | null => {
      if (!api) return null;
      const x = api.chart.timeScale().timeToCoordinate(point.time as UTCTimestamp);
      const y = api.series.priceToCoordinate(point.price);
      if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
      return { x, y };
    },
    [api],
  );

  const commit = useCallback(
    (type: DrawTool, points: DrawingPoint[], text?: string) => {
      const drawing: Drawing = {
        id: uid('drw'),
        symbol,
        type,
        points,
        text,
        color: TOOL_COLORS[type],
      };
      onChange([...drawings, drawing]);
      setDraft([]);
      setCursor(null);
      onToolComplete();
    },
    [drawings, onChange, onToolComplete, symbol],
  );

  const handleClick = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (!api || tool === 'cursor' || !visible) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const point = pointFromXY(x, y);
    if (!point) return;

    if (tool === 'hline' || tool === 'vline') {
      commit(tool, [point]);
      return;
    }
    if (tool === 'text') {
      const value = window.prompt('Texto de la nota', 'Nota');
      if (value && value.trim()) commit('text', [point], value.trim().slice(0, 80));
      return;
    }
    const needed = tool === 'channel' ? 3 : 2;
    const next = [...draftRef.current, point];
    if (next.length >= needed) {
      commit(tool, next);
      return;
    }
    setDraft(next);
    setCursor({ x, y });
  };

  const handleMove = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (!api || tool === 'cursor') return;
    const rect = event.currentTarget.getBoundingClientRect();
    setCursor({ x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  const handleContext = (event: ReactMouseEvent<SVGSVGElement>) => {
    event.preventDefault();
    if (draftRef.current.length) {
      setDraft([]);
      setCursor(null);
    } else {
      onCancelTool();
    }
  };

  const preview = useMemo(() => {
    if (!draft.length || !cursor || !api || tool === 'cursor' || tool === 'hline' || tool === 'vline' || tool === 'text') {
      return null;
    }
    const p2 = pointFromXY(cursor.x, cursor.y);
    if (!p2) return null;
    return { points: [...draft, p2], cursor };
  }, [draft, cursor, api, tool, pointFromXY]);

  const w = size.w;
  const h = size.h;
  const intraday = isIntraday(timeframe);

  const renderShape = (
    type: DrawTool,
    points: DrawingPoint[],
    coords: Pt[],
    color: string,
    text: string | undefined,
    key: string,
    isDraft = false,
  ): ReactNode => {
    const p1 = points[0];
    const a = coords[0];
    if (!p1 || !a) return null;
    const p2 = points[1];
    const b = coords[1];

    if (type === 'hline') {
      const y = a.y;
      if (y < -2 || y > h + 2) return null;
      const label = formatPrice(p1.price);
      const labelW = Math.max(58, label.length * 7 + 16);
      const tagY = clamp(y, 12, h - 12);
      return (
        <g key={key} opacity={isDraft ? 0.85 : 1}>
          <line x1={0} x2={w} y1={y} y2={y} stroke={color} strokeWidth={1.4} />
          <circle cx={a.x} cy={y} r={3} fill={color} />
          <rect x={w - labelW - 6} y={tagY - 10} width={labelW} height={20} rx={4} fill={color} />
          <text x={w - labelW / 2 - 6} y={tagY + 3.6} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#0b0e14">
            {label}
          </text>
        </g>
      );
    }
    if (type === 'vline') {
      const x = a.x;
      if (x < -2 || x > w + 2) return null;
      const label = formatDateUTC(p1.time, intraday);
      const labelW = Math.min(170, Math.max(74, label.length * 6.4 + 16));
      const lx = clamp(x + 6, 4, Math.max(4, w - labelW - 4));
      return (
        <g key={key} opacity={isDraft ? 0.85 : 1}>
          <line x1={x} x2={x} y1={0} y2={h} stroke={color} strokeWidth={1.4} strokeDasharray="5 4" />
          <rect x={lx} y={8} width={labelW} height={20} rx={4} fill={color} />
          <text x={lx + labelW / 2} y={21.5} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#0b0e14">
            {label}
          </text>
        </g>
      );
    }
    if (type === 'text') {
      const raw = (text || 'Nota').slice(0, 34);
      const shown = raw.length < (text || '').length ? `${raw.slice(0, 31)}…` : raw;
      const boxW = Math.min(260, Math.max(46, shown.length * 6.8 + 20));
      const bx = clamp(a.x + 4, 4, Math.max(4, w - boxW - 4));
      const by = clamp(a.y - 30, 4, Math.max(4, h - 30));
      return (
        <g key={key}>
          <line x1={a.x} y1={a.y} x2={a.x} y2={by + 26} stroke="rgba(226,232,240,0.4)" strokeWidth={1} />
          <circle cx={a.x} cy={a.y} r={2.5} fill="#e2e8f0" />
          <rect x={bx} y={by} width={boxW} height={26} rx={6} fill="rgba(15,23,42,0.92)" stroke="rgba(148,163,184,0.35)" />
          <text x={bx + 10} y={by + 17} fontSize={12} fontWeight={500} fill="#e8eefc">
            {shown}
          </text>
        </g>
      );
    }
    if (!b || !p2) return null;

    if (type === 'trend') {
      return (
        <g key={key} opacity={isDraft ? 0.9 : 1}>
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
          <circle cx={a.x} cy={a.y} r={3.4} fill="#0b0e14" stroke={color} strokeWidth={1.8} />
          <circle cx={b.x} cy={b.y} r={3.4} fill="#0b0e14" stroke={color} strokeWidth={1.8} />
          <circle cx={b.x} cy={b.y} r={7} fill="none" stroke={colorWithAlpha(color, 0.25)} strokeWidth={1.2} />
        </g>
      );
    }
    if (type === 'ray') {
      let ex = b.x;
      let ey = b.y;
      if (b.x > a.x + 0.5) {
        const t = (w - a.x) / (b.x - a.x);
        ex = w;
        ey = a.y + (b.y - a.y) * t;
      }
      return (
        <g key={key} opacity={isDraft ? 0.9 : 1}>
          <line x1={a.x} y1={a.y} x2={ex} y2={ey} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
          <circle cx={a.x} cy={a.y} r={3.4} fill="#0b0e14" stroke={color} strokeWidth={1.8} />
          <circle cx={b.x} cy={b.y} r={2.6} fill={color} />
        </g>
      );
    }
    if (type === 'rect') {
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const rw = Math.abs(b.x - a.x);
      const rh = Math.abs(b.y - a.y);
      return (
        <g key={key} opacity={isDraft ? 0.9 : 1}>
          <rect x={x} y={y} width={rw} height={rh} fill={colorWithAlpha(color, 0.12)} stroke={color} strokeWidth={1.5} rx={1} />
          <circle cx={a.x} cy={a.y} r={3} fill="#0b0e14" stroke={color} strokeWidth={1.5} />
          <circle cx={b.x} cy={b.y} r={3} fill="#0b0e14" stroke={color} strokeWidth={1.5} />
        </g>
      );
    }
    if (type === 'channel') {
      if (!coords[2]) {
        return (
          <g key={key} opacity={isDraft ? 0.9 : 1}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeDasharray={isDraft ? '5 4' : undefined} />
            <circle cx={a.x} cy={a.y} r={3.2} fill="#0b0e14" stroke={color} strokeWidth={1.6} />
            <circle cx={b.x} cy={b.y} r={3.2} fill="#0b0e14" stroke={color} strokeWidth={1.6} />
          </g>
        );
      }
      const c = coords[2];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dPt = { x: c.x + dx, y: c.y + dy };
      return (
        <g key={key} opacity={isDraft ? 0.9 : 1}>
          <polygon
            points={`${a.x},${a.y} ${b.x},${b.y} ${dPt.x},${dPt.y} ${c.x},${c.y}`}
            fill={colorWithAlpha(color, 0.1)}
          />
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={1.7} strokeLinecap="round" />
          <line x1={c.x} y1={c.y} x2={dPt.x} y2={dPt.y} stroke={color} strokeWidth={1.7} strokeLinecap="round" />
          <circle cx={a.x} cy={a.y} r={3.2} fill="#0b0e14" stroke={color} strokeWidth={1.6} />
          <circle cx={b.x} cy={b.y} r={3.2} fill="#0b0e14" stroke={color} strokeWidth={1.6} />
          <circle cx={c.x} cy={c.y} r={3.2} fill="#0b0e14" stroke={color} strokeWidth={1.6} />
        </g>
      );
    }
    if ((type === 'longPos' || type === 'shortPos') && api) {
      const isLong = type === 'longPos';
      const entry = p1.price;
      const riskPrice = Math.max(Math.abs(entry - p2.price), Math.abs(entry) * 0.001);
      const stop = isLong ? entry - riskPrice : entry + riskPrice;
      const target = isLong ? entry + riskPrice * 2 : entry - riskPrice * 2;
      const entryY = a.y;
      const riskPx = Math.max(12, Math.abs(b.y - a.y));
      const stopYRaw = api.series.priceToCoordinate(stop);
      const targetYRaw = api.series.priceToCoordinate(target);
      const stopY = stopYRaw !== null && Number.isFinite(stopYRaw) ? stopYRaw : isLong ? entryY + riskPx : entryY - riskPx;
      const targetY = targetYRaw !== null && Number.isFinite(targetYRaw) ? targetYRaw : isLong ? entryY - riskPx * 2 : entryY + riskPx * 2;
      const left = clamp(Math.min(a.x, b.x), 0, Math.max(0, w - 60));
      const right = clamp(Math.max(a.x, b.x) + 30, left + 70, w - 4);
      const boxW = right - left;
      const rewardTop = Math.min(entryY, targetY);
      const rewardH = Math.max(1, Math.abs(targetY - entryY));
      const riskTop = Math.min(entryY, stopY);
      const riskH = Math.max(1, Math.abs(stopY - entryY));
      const pct = (value: number) => formatPercent(((value - entry) / entry) * 100);
      const labelX = right - 8;
      return (
        <g key={key} opacity={isDraft ? 0.92 : 1}>
          <rect x={left} y={rewardTop} width={boxW} height={rewardH} fill="rgba(34, 197, 139, 0.14)" stroke="rgba(34, 197, 139, 0.55)" strokeWidth={1} />
          <rect x={left} y={riskTop} width={boxW} height={riskH} fill="rgba(242, 84, 91, 0.14)" stroke="rgba(242, 84, 91, 0.55)" strokeWidth={1} />
          <line x1={left} x2={right} y1={entryY} y2={entryY} stroke="#e2e8f0" strokeWidth={1.2} strokeDasharray="5 3" />
          <circle cx={a.x} cy={a.y} r={3.2} fill="#0b0e14" stroke={color} strokeWidth={1.6} />
          {rewardH > 18 ? (
            <>
              <text x={labelX} y={rewardTop + 14} textAnchor="end" fontSize={10.5} fontWeight={700} fill="#34d399">
                Objetivo 2R · {pct(target)}
              </text>
              <text x={labelX} y={rewardTop + 27} textAnchor="end" fontSize={10} fontWeight={600} fill="#a7f3d0">
                {formatPrice(target)}
              </text>
            </>
          ) : null}
          {riskH > 18 ? (
            <>
              <text x={labelX} y={riskTop + 14} textAnchor="end" fontSize={10.5} fontWeight={700} fill="#f87171">
                Riesgo 1R · {pct(stop)}
              </text>
              <text x={labelX} y={riskTop + 27} textAnchor="end" fontSize={10} fontWeight={600} fill="#fecaca">
                {formatPrice(stop)}
              </text>
            </>
          ) : null}
          <rect x={left + 6} y={entryY - 18} width={isLong ? 96 : 92} height={16} rx={4} fill={isLong ? 'rgba(34, 197, 139, 0.9)' : 'rgba(242, 84, 91, 0.9)'} />
          <text x={left + 12} y={entryY - 6} fontSize={9.5} fontWeight={700} fill="#06110d">
            {isLong ? 'LARGO' : 'CORTO'} · Entrada {formatPrice(entry)}
          </text>
        </g>
      );
    }
    if (type === 'fib' && api) {
      const leftX = clamp(Math.min(a.x, b.x), 0, w);
      const rightEdge = w - 2;
      if (rightEdge - leftX < 8) return null;
      const rows: Array<{ level: number; price: number; y: number }> = [];
      for (const level of FIB_LEVELS) {
        const price = p2.price + (p1.price - p2.price) * level;
        const y = api.series.priceToCoordinate(price);
        if (y === null || !Number.isFinite(y)) continue;
        rows.push({ level, price, y });
      }
      const nodes: ReactNode[] = [];
      for (let i = 0; i < FIB_LEVELS.length - 1; i += 1) {
        const priceA = p2.price + (p1.price - p2.price) * FIB_LEVELS[i];
        const priceB = p2.price + (p1.price - p2.price) * FIB_LEVELS[i + 1];
        const yA = api.series.priceToCoordinate(priceA);
        const yB = api.series.priceToCoordinate(priceB);
        if (yA === null || yB === null) continue;
        nodes.push(
          <rect
            key={`band-${i}`}
            x={leftX}
            y={Math.min(yA, yB)}
            width={rightEdge - leftX}
            height={Math.max(1, Math.abs(yB - yA))}
            fill={colorWithAlpha(color, i % 2 === 0 ? 0.1 : 0.04)}
          />,
        );
      }
      return (
        <g key={key} opacity={isDraft ? 0.95 : 1}>
          {nodes}
          {rows.map((row) => {
            const tag = `${row.level === 0 ? '0' : row.level}  ${formatPrice(row.price)}`;
            const labelW = Math.max(76, Math.min(158, tag.length * 6.6 + 14));
            return (
              <g key={row.level}>
                <line
                  x1={leftX}
                  x2={rightEdge}
                  y1={row.y}
                  y2={row.y}
                  stroke={color}
                  strokeWidth={row.level === 0 || row.level === 1 ? 1.5 : 1}
                  strokeDasharray={row.level === 0.5 ? '6 4' : undefined}
                  opacity={0.9}
                />
                {row.y > 10 && row.y < h - 10 ? (
                  <>
                    <rect x={w - labelW - 6} y={row.y - 9} width={labelW} height={18} rx={3} fill="rgba(11,14,20,0.88)" />
                    <text x={w - 11} y={row.y + 3.5} textAnchor="end" fontSize={10.5} fontWeight={600} fill="#f8fafc">
                      {tag}
                    </text>
                  </>
                ) : null}
              </g>
            );
          })}
          <line x1={a.x} x2={a.x} y1={a.y} y2={b.y} stroke={colorWithAlpha(color, 0.5)} strokeWidth={1} strokeDasharray="3 3" />
        </g>
      );
    }
    if (type === 'measure') {
      const up = p2.price >= p1.price;
      const mColor = up ? '#22c58b' : '#f2545b';
      const diff = p2.price - p1.price;
      const pct = p1.price !== 0 ? (diff / p1.price) * 100 : 0;
      const candles = api?.getCandles() ?? [];
      const i1 = nearestCandleIndex(candles, p1.time);
      const i2 = nearestCandleIndex(candles, p2.time);
      const bars = Math.max(1, Math.abs(i2 - i1));
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const rectW = Math.abs(b.x - a.x);
      const rectH = Math.abs(b.y - a.y);
      const line1 = `${formatSigned(diff)}  (${formatPercent(pct)})`;
      const line2 = `${bars} ${bars === 1 ? 'vela' : 'velas'}`;
      const boxW = Math.max(122, line1.length * 6.8 + 22);
      const boxH = 42;
      const bx = clamp(b.x + 10, 6, Math.max(6, w - boxW - 6));
      const by = clamp(b.y - boxH - 10, 6, Math.max(6, h - boxH - 6));
      return (
        <g key={key} opacity={isDraft ? 0.95 : 1}>
          <rect x={x} y={y} width={rectW} height={rectH} fill={colorWithAlpha(mColor, 0.12)} />
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={mColor} strokeWidth={1.5} />
          <line x1={a.x} y1={a.y} x2={b.x} y2={a.y} stroke={colorWithAlpha(mColor, 0.45)} strokeWidth={1} strokeDasharray="4 3" />
          <circle cx={a.x} cy={a.y} r={3.2} fill={mColor} />
          <circle cx={b.x} cy={b.y} r={3.2} fill={mColor} />
          <rect x={bx} y={by} width={boxW} height={boxH + 12} rx={6} fill={mColor} />
          <text x={bx + 10} y={by + 17} fontSize={11.5} fontWeight={700} fill="#06110d">
            {line1}
          </text>
          <text x={bx + 10} y={by + 32} fontSize={10.5} fontWeight={600} fill="rgba(6,17,13,0.8)">
            {line2}
          </text>
          <text x={bx + 10} y={by + 46} fontSize={9.5} fontWeight={500} fill="rgba(6,17,13,0.65)">
            {formatPrice(p1.price)} → {formatPrice(p2.price)}
          </text>
        </g>
      );
    }
    return null;
  };

  if (!api || !visible) return null;
  const active = tool !== 'cursor';
  const elements: ReactNode[] = [];

  for (const drawing of drawings) {
    if (drawing.symbol !== symbol || !drawing.points.length) continue;
    const coords: Pt[] = [];
    let resolvable = true;
    for (const point of drawing.points) {
      const xy = toXY(point);
      if (!xy) {
        resolvable = false;
        break;
      }
      coords.push(xy);
    }
    if (!resolvable) continue;
    elements.push(
      renderShape(drawing.type, drawing.points, coords, drawing.color, drawing.text, drawing.id),
    );
  }

  if (preview) {
    const coords: Pt[] = [];
    let resolvable = true;
    for (const point of preview.points) {
      const xy = toXY(point);
      if (!xy) {
        resolvable = false;
        break;
      }
      coords.push(xy);
    }
    if (resolvable && coords[0]) {
      const previewCoords = [...coords];
      if (tool === 'channel' && previewCoords.length === 3) {
        previewCoords[2] = preview.cursor;
      }
      const previewPoints = [...preview.points];
      if (tool === 'channel' && previewPoints.length === 3) {
        const cursorPoint = pointFromXY(preview.cursor.x, preview.cursor.y);
        if (cursorPoint) previewPoints[2] = cursorPoint;
      }
      if (tool === 'channel' && previewCoords.length < 3) {
        elements.push(
          renderShape('trend', previewPoints, previewCoords, TOOL_COLORS.channel, undefined, 'draft-preview', true),
        );
      } else if (tool !== 'cursor') {
        elements.push(
          renderShape(tool, previewPoints, previewCoords, TOOL_COLORS[tool], undefined, 'draft-preview', true),
        );
      }
    }
  }

  const guideFrom = draft.length ? toXY(draft[draft.length - 1]) : null;
  const showGuide = active && draft.length > 0 && cursor && tool !== 'longPos' && tool !== 'shortPos';

  return (
    <svg
      className={`drawing-layer${active ? ' active' : ''}`}
      width={Math.max(1, w)}
      height={Math.max(1, h)}
      onClick={handleClick}
      onMouseMove={handleMove}
      onMouseLeave={() => setCursor(null)}
      onContextMenu={handleContext}
    >
      {elements}
      {showGuide && guideFrom && cursor ? (
        <g pointerEvents="none">
          <line
            x1={guideFrom.x}
            y1={guideFrom.y}
            x2={cursor.x}
            y2={cursor.y}
            stroke="rgba(148,163,184,0.25)"
            strokeWidth={1}
            strokeDasharray="3 4"
          />
        </g>
      ) : null}
    </svg>
  );
}
