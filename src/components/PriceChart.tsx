import { useEffect, useRef } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineSeriesPartialOptions,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { Candle, ChartSettings, ChartType, PulseSignal, Timeframe } from '../types';
import {
  INDICATOR_DEF_MAP,
  adxFull,
  atr,
  awesomeOscillator,
  bollinger,
  cci,
  computeStrategyMarkers,
  donchian,
  ema,
  ichimoku,
  indicatorSignature,
  keltner,
  macd,
  mfi,
  obv,
  pivotPoints,
  psar,
  resolveIndicator,
  roc,
  rsi,
  sma,
  stochRsi,
  stochastic,
  supertrend,
  vwap,
  williamsR,
} from '../lib/indicators';
import { priceDecimals } from '../lib/format';
import { isIntraday } from '../types';
import type { IndicatorConfig } from '../lib/indicators';
import { VolumeProfilePrimitive, type VolumeProfileOptions } from '../lib/volumeProfile';
import {
  PriceProjectionPrimitive,
  projectionHorizonBars,
  type PriceProjectionOptions,
} from '../lib/priceProjection';

export interface DrawingApi {
  chart: IChartApi;
  series: ISeriesApi<SeriesType>;
  container: HTMLDivElement;
  getCandles: () => Candle[];
}

export interface CompareOverlay {
  symbol: string;
  candles: Candle[];
  color: string;
}

interface PriceChartProps {
  candles: Candle[];
  timeframe: Timeframe;
  chartType: ChartType;
  indicators: IndicatorConfig[];
  settings: ChartSettings;
  fitKey: string;
  replayActive: boolean;
  compare: CompareOverlay | null;
  /** Señal de Pulse AI para dibujar la estimación de precio y la oportunidad. */
  projection: PulseSignal | null;
  onHover: (index: number | null) => void;
  onDrawingReady: (api: DrawingApi | null) => void;
}

const UP = '#22c58b';
const DOWN = '#f2545b';
const GRID_COLOR = 'rgba(148, 163, 184, 0.07)';

type ExtraSeries = Record<string, ISeriesApi<SeriesType>>;

function lineData(candles: Candle[], values: Array<number | null>) {
  const out: Array<{ time: UTCTimestamp; value: number }> = [];
  for (let i = 0; i < candles.length; i += 1) {
    const v = values[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) {
      out.push({ time: candles[i].time as UTCTimestamp, value: v });
    }
  }
  return out;
}

function oscPrecision(price: number): number {
  const abs = Math.abs(price);
  if (abs >= 1000) return 2;
  if (abs >= 1) return 4;
  if (abs >= 0.01) return 5;
  return 7;
}

/** Convierte velas normales en velas Heikin Ashi. */
function heikinAshi(candles: Candle[]): Candle[] {
  const out: Candle[] = [];
  let prevOpen = 0;
  let prevClose = 0;
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen = i === 0 ? (c.open + c.close) / 2 : (prevOpen + prevClose) / 2;
    out.push({
      time: c.time,
      open: haOpen,
      high: Math.max(c.high, haOpen, haClose),
      low: Math.min(c.low, haOpen, haClose),
      close: haClose,
      volume: c.volume,
    });
    prevOpen = haOpen;
    prevClose = haClose;
  }
  return out;
}

function guideLine(series: ISeriesApi<SeriesType>, price: number, color: string) {
  series.createPriceLine({
    price,
    color,
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: false,
    title: '',
  });
}

export default function PriceChart({
  candles,
  timeframe,
  chartType,
  indicators,
  settings,
  fitKey,
  replayActive,
  compare,
  projection,
  onHover,
  onDrawingReady,
}: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const extraRef = useRef<ExtraSeries>({});
  const compareSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const vpRef = useRef<VolumeProfilePrimitive | null>(null);
  const projectionRef = useRef<PriceProjectionPrimitive | null>(null);
  const projectionFitRef = useRef<string>('');
  const pivotLinesRef = useRef<IPriceLine[]>([]);
  const candlesRef = useRef<Candle[]>(candles);
  candlesRef.current = candles;
  const onHoverRef = useRef(onHover);
  onHoverRef.current = onHover;
  const onDrawingReadyRef = useRef(onDrawingReady);
  onDrawingReadyRef.current = onDrawingReady;
  const lastFitRef = useRef<string>('');
  const prevReplayRef = useRef(replayActive);
  const prevTimeframeRef = useRef<Timeframe>(timeframe);
  const sig = indicatorSignature(indicators);
  const compareKey = compare?.symbol ?? '';

  /* Create chart once */
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#0b0e14' },
        textColor: '#8b97ad',
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: GRID_COLOR },
        horzLines: { color: GRID_COLOR },
      },
      rightPriceScale: {
        borderColor: '#1b2436',
        scaleMargins: { top: 0.08, bottom: 0.22 },
        minimumWidth: 76,
      },
      leftPriceScale: { visible: false },
      timeScale: {
        borderColor: '#1b2436',
        timeVisible: isIntraday(timeframe),
        secondsVisible: false,
        rightOffset: 5,
        barSpacing: 8,
        minBarSpacing: 0.2,
        lockVisibleTimeRangeOnResize: true,
        shiftVisibleRangeOnNewBar: true,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(148, 163, 184, 0.35)',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#273349',
        },
        horzLine: {
          color: 'rgba(148, 163, 184, 0.35)',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#273349',
        },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
      localization: {
        locale: 'es-ES',
      },
    });
    chartRef.current = chart;

    const handleCrosshair = (param: Parameters<Parameters<IChartApi['subscribeCrosshairMove']>[0]>[0]) => {
      if (!param.time || !param.point || param.point.x < 0 || param.point.y < 0) {
        onHoverRef.current(null);
        return;
      }
      if (typeof param.time !== 'number') {
        onHoverRef.current(null);
        return;
      }
      const data = candlesRef.current;
      const target = param.time;
      let lo = 0;
      let hi = data.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (data[mid].time === target) {
          found = mid;
          break;
        }
        if (data[mid].time < target) lo = mid + 1;
        else hi = mid - 1;
      }
      onHoverRef.current(found >= 0 ? found : null);
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    return () => {
      chart.unsubscribeCrosshairMove(handleCrosshair);
      chart.remove();
      chartRef.current = null;
      mainRef.current = null;
      extraRef.current = {};
      compareSeriesRef.current = null;
      markersRef.current = null;
      vpRef.current = null;
      projectionRef.current = null;
      pivotLinesRef.current = [];
      onDrawingReadyRef.current?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Build series structure */
  useEffect(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) return;

    for (const series of Object.values(extraRef.current)) {
      try {
        chart.removeSeries(series);
      } catch {
        /* series already removed with its pane */
      }
    }
    extraRef.current = {};
    if (compareSeriesRef.current) {
      try {
        chart.removeSeries(compareSeriesRef.current);
      } catch {
        /* noop */
      }
      compareSeriesRef.current = null;
    }
    if (mainRef.current) {
      try {
        chart.removeSeries(mainRef.current);
      } catch {
        /* noop */
      }
      mainRef.current = null;
    }
    markersRef.current = null;
    vpRef.current = null;
    projectionRef.current = null;
    pivotLinesRef.current = [];

    const price = candlesRef.current[candlesRef.current.length - 1]?.close ?? 100;
    const decimals = priceDecimals(price);
    const priceFormat = { type: 'price' as const, precision: decimals, minMove: Math.pow(10, -decimals) };

    let main: ISeriesApi<SeriesType>;
    if (chartType === 'candles' || chartType === 'heikin') {
      main = chart.addSeries(CandlestickSeries, {
        upColor: UP,
        downColor: DOWN,
        borderVisible: false,
        wickUpColor: UP,
        wickDownColor: DOWN,
        priceLineVisible: settings.lastPriceLine,
        priceLineColor: '#4f8cff',
        priceLineWidth: 1,
        priceLineStyle: LineStyle.Dotted,
        priceFormat,
      });
    } else if (chartType === 'line') {
      main = chart.addSeries(LineSeries, {
        color: '#4f8cff',
        lineWidth: 2,
        priceLineVisible: settings.lastPriceLine,
        priceLineColor: '#4f8cff',
        priceFormat,
      });
    } else if (chartType === 'area') {
      main = chart.addSeries(AreaSeries, {
        lineColor: '#4f8cff',
        topColor: 'rgba(79, 140, 255, 0.32)',
        bottomColor: 'rgba(79, 140, 255, 0.02)',
        lineWidth: 2,
        priceLineVisible: settings.lastPriceLine,
        priceLineColor: '#4f8cff',
        priceFormat,
      });
    } else {
      main = chart.addSeries(BarSeries, {
        upColor: UP,
        downColor: DOWN,
        thinBars: false,
        priceLineVisible: settings.lastPriceLine,
        priceLineColor: '#4f8cff',
        priceFormat,
      });
    }
    mainRef.current = main;
    const extras: ExtraSeries = {};

    const addLine = (
      key: string,
      color: string,
      lineWidth: 1 | 2 | 3 | 4 = 1,
      pane = 0,
      extra: Partial<LineSeriesPartialOptions> = {},
    ) => {
      const options: LineSeriesPartialOptions = {
        color,
        lineWidth,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        ...extra,
      };
      if (pane === 0) options.priceScaleId = 'right';
      const s = chart.addSeries(LineSeries, options, pane);
      extras[key] = s as ISeriesApi<SeriesType>;
      return s;
    };

    let subPane = 0;
    for (const config of indicators) {
      const def = INDICATOR_DEF_MAP[config.id];
      const r = resolveIndicator(config);
      if (!def) continue;

      switch (config.id) {
        case 'volume': {
          const vol = chart.addSeries(
            HistogramSeries,
            {
              priceScaleId: 'volume',
              priceFormat: { type: 'volume' },
              lastValueVisible: false,
              priceLineVisible: false,
            },
            0,
          );
          vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
          extras.volume = vol as ISeriesApi<SeriesType>;
          break;
        }
        case 'volumeProfile':
          break;
        case 'ema20':
        case 'ema50':
        case 'ema200':
        case 'sma20':
        case 'vwap':
          addLine(config.id, r.color, 2);
          break;
        case 'bb':
          addLine('bb:upper', 'rgba(139, 155, 180, 0.75)', 1);
          addLine('bb:middle', 'rgba(139, 155, 180, 0.5)', 1, 0, { lineStyle: LineStyle.Dashed });
          addLine('bb:lower', 'rgba(139, 155, 180, 0.75)', 1);
          break;
        case 'supertrend':
          addLine('supertrend:up', UP, 2);
          addLine('supertrend:down', DOWN, 2);
          break;
        case 'ichimoku':
          addLine('ichimoku:tenkan', '#60a5fa', 1);
          addLine('ichimoku:kijun', '#f472b6', 1);
          addLine('ichimoku:spanA', 'rgba(34, 197, 139, 0.7)', 1);
          addLine('ichimoku:spanB', 'rgba(242, 84, 91, 0.7)', 1);
          addLine('ichimoku:chikou', 'rgba(192, 132, 252, 0.85)', 1);
          break;
        case 'psar': {
          const s = chart.addSeries(
            LineSeries,
            {
              color: r.color,
              lineWidth: 1,
              lineVisible: false,
              pointMarkersVisible: true,
              pointMarkersRadius: 2.4,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
              priceScaleId: 'right',
            },
            0,
          );
          extras.psar = s as ISeriesApi<SeriesType>;
          break;
        }
        case 'donchian':
          addLine('donchian:upper', 'rgba(167, 139, 250, 0.85)', 1);
          addLine('donchian:middle', 'rgba(167, 139, 250, 0.5)', 1, 0, { lineStyle: LineStyle.Dashed });
          addLine('donchian:lower', 'rgba(167, 139, 250, 0.85)', 1);
          break;
        case 'keltner':
          addLine('keltner:upper', 'rgba(56, 189, 248, 0.85)', 1);
          addLine('keltner:middle', 'rgba(56, 189, 248, 0.5)', 1, 0, { lineStyle: LineStyle.Dashed });
          addLine('keltner:lower', 'rgba(56, 189, 248, 0.85)', 1);
          break;
        case 'pivots':
          break;
        case 'rsi': {
          subPane += 1;
          const line = addLine('rsi', r.color, 2, subPane);
          guideLine(line, 70, 'rgba(242, 84, 91, 0.4)');
          guideLine(line, 30, 'rgba(34, 197, 139, 0.4)');
          break;
        }
        case 'macd': {
          subPane += 1;
          const prec = oscPrecision(price);
          const hist = chart.addSeries(
            HistogramSeries,
            {
              priceLineVisible: false,
              lastValueVisible: false,
              priceFormat: { type: 'price', precision: prec, minMove: Math.pow(10, -prec) },
            },
            subPane,
          );
          const line = addLine('macd:line', r.color, 2, subPane, {
            priceFormat: { type: 'price', precision: prec, minMove: Math.pow(10, -prec) },
          });
          void line;
          addLine('macd:signal', '#f59e0b', 1, subPane, {
            priceFormat: { type: 'price', precision: prec, minMove: Math.pow(10, -prec) },
          });
          extras['macd:hist'] = hist as ISeriesApi<SeriesType>;
          break;
        }
        case 'stoch': {
          subPane += 1;
          const k = addLine('stoch:k', r.color, 2, subPane, {
            lastValueVisible: true,
            priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          });
          addLine('stoch:d', '#f59e0b', 1, subPane, {
            priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          });
          guideLine(k, 80, 'rgba(242, 84, 91, 0.4)');
          guideLine(k, 20, 'rgba(34, 197, 139, 0.4)');
          break;
        }
        case 'stochRsi': {
          subPane += 1;
          const k = addLine('stochRsi:k', r.color, 2, subPane, {
            lastValueVisible: true,
            priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          });
          addLine('stochRsi:d', '#f59e0b', 1, subPane, {
            priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          });
          guideLine(k, 80, 'rgba(242, 84, 91, 0.4)');
          guideLine(k, 20, 'rgba(34, 197, 139, 0.4)');
          break;
        }
        case 'atr': {
          subPane += 1;
          const prec = oscPrecision(price);
          const area = chart.addSeries(
            AreaSeries,
            {
              lineColor: r.color,
              topColor: 'rgba(245, 158, 11, 0.25)',
              bottomColor: 'rgba(245, 158, 11, 0.02)',
              lineWidth: 2,
              priceLineVisible: false,
              lastValueVisible: true,
              priceFormat: { type: 'price', precision: prec, minMove: Math.pow(10, -prec) },
            },
            subPane,
          );
          extras.atr = area as ISeriesApi<SeriesType>;
          break;
        }
        case 'adx': {
          subPane += 1;
          const a = addLine('adx', r.color, 2, subPane, {
            lastValueVisible: true,
            priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          });
          addLine('adx:plus', '#22c58b', 1, subPane, { priceFormat: { type: 'price', precision: 2, minMove: 0.01 } });
          addLine('adx:minus', '#f2545b', 1, subPane, { priceFormat: { type: 'price', precision: 2, minMove: 0.01 } });
          guideLine(a, 25, 'rgba(148, 163, 184, 0.4)');
          guideLine(a, 50, 'rgba(148, 163, 184, 0.22)');
          break;
        }
        case 'cci': {
          subPane += 1;
          const line = addLine('cci', r.color, 2, subPane, { lastValueVisible: true });
          guideLine(line, 100, 'rgba(242, 84, 91, 0.4)');
          guideLine(line, -100, 'rgba(34, 197, 139, 0.4)');
          break;
        }
        case 'williamsR': {
          subPane += 1;
          const line = addLine('williamsR', r.color, 2, subPane, { lastValueVisible: true });
          guideLine(line, -20, 'rgba(242, 84, 91, 0.4)');
          guideLine(line, -80, 'rgba(34, 197, 139, 0.4)');
          break;
        }
        case 'obv': {
          subPane += 1;
          addLine('obv', r.color, 2, subPane, { lastValueVisible: true });
          break;
        }
        case 'mfi': {
          subPane += 1;
          const line = addLine('mfi', r.color, 2, subPane, { lastValueVisible: true });
          guideLine(line, 80, 'rgba(242, 84, 91, 0.4)');
          guideLine(line, 20, 'rgba(34, 197, 139, 0.4)');
          break;
        }
        case 'ao': {
          subPane += 1;
          const hist = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, subPane);
          extras.ao = hist as ISeriesApi<SeriesType>;
          break;
        }
        case 'roc': {
          subPane += 1;
          const line = addLine('roc', r.color, 2, subPane, { lastValueVisible: true });
          guideLine(line, 0, 'rgba(148, 163, 184, 0.35)');
          break;
        }
        case 'strategyEma':
          addLine('strategyEma:fast', r.color, 1);
          addLine('strategyEma:slow', '#f59e0b', 1);
          break;
        case 'strategyMacd':
        case 'strategyRsi':
          break;
        default:
          break;
      }
    }

    if (compare && compare.candles.length) {
      const cmp = chart.addSeries(
        LineSeries,
        {
          color: compare.color,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          priceScaleId: 'right',
        },
        0,
      );
      compareSeriesRef.current = cmp as ISeriesApi<SeriesType>;
    }

    extraRef.current = extras;

    const panes = chart.panes();
    panes.forEach((pane, index) => {
      pane.setStretchFactor(index === 0 ? 3.6 : 1);
    });

    chart.applyOptions({
      rightPriceScale: { scaleMargins: { top: 0.08, bottom: 0.22 } },
    });

    onDrawingReadyRef.current?.({
      chart,
      series: main,
      container,
      getCandles: () => candlesRef.current,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartType, sig, compareKey]);

  /* Push data into the active series */
  useEffect(() => {
    const chart = chartRef.current;
    const main = mainRef.current;
    if (!chart || !main) return;
    const extras = extraRef.current;

    const seriesCandles = chartType === 'heikin' ? heikinAshi(candles) : candles;

    if (chartType === 'line' || chartType === 'area') {
      (main as ISeriesApi<'Line'>).setData(
        candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })),
      );
    } else {
      (main as ISeriesApi<'Candlestick'>).setData(
        seriesCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );
    }

    if (candles.length) {
      const lastPrice = candles[candles.length - 1].close;
      const decimals = priceDecimals(lastPrice);
      main.applyOptions({
        priceFormat: {
          type: 'price',
          precision: decimals,
          minMove: Math.pow(10, -decimals),
        },
      });
    }

    const closes = candles.map((c) => c.close);
    for (const config of indicators) {
      const r = resolveIndicator(config);
      switch (config.id) {
        case 'volume': {
          const vol = extras.volume as ISeriesApi<'Histogram'> | undefined;
          if (vol) {
            vol.setData(
              candles.map((c) => ({
                time: c.time as UTCTimestamp,
                value: c.volume,
                color: c.close >= c.open ? 'rgba(34, 197, 139, 0.42)' : 'rgba(242, 84, 91, 0.42)',
              })),
            );
          }
          break;
        }
        case 'volumeProfile':
        case 'pivots':
        case 'strategyEma':
        case 'strategyMacd':
        case 'strategyRsi':
          break;
        case 'ema20':
        case 'ema50':
        case 'ema200': {
          const s = extras[config.id] as ISeriesApi<'Line'> | undefined;
          if (s) s.setData(lineData(candles, ema(closes, r.period)));
          break;
        }
        case 'sma20': {
          const s = extras.sma20 as ISeriesApi<'Line'> | undefined;
          if (s) s.setData(lineData(candles, sma(closes, r.period)));
          break;
        }
        case 'bb': {
          const b = bollinger(closes, r.period, r.period2);
          (extras['bb:upper'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, b.upper));
          (extras['bb:middle'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, b.middle));
          (extras['bb:lower'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, b.lower));
          break;
        }
        case 'vwap': {
          const s = extras.vwap as ISeriesApi<'Line'> | undefined;
          if (s) s.setData(lineData(candles, vwap(candles, isIntraday(timeframe))));
          break;
        }
        case 'supertrend': {
          const st = supertrend(candles, r.period, r.period2);
          const upData: Array<{ time: UTCTimestamp; value?: number }> = [];
          const downData: Array<{ time: UTCTimestamp; value?: number }> = [];
          for (let i = 0; i < candles.length; i += 1) {
            const v = st.line[i];
            if (v === null || v === undefined) continue;
            const time = candles[i].time as UTCTimestamp;
            if (st.dir[i] === 1) {
              upData.push({ time, value: v });
              downData.push({ time });
            } else {
              downData.push({ time, value: v });
              upData.push({ time });
            }
          }
          (extras['supertrend:up'] as ISeriesApi<'Line'> | undefined)?.setData(upData);
          (extras['supertrend:down'] as ISeriesApi<'Line'> | undefined)?.setData(downData);
          break;
        }
        case 'ichimoku': {
          const ich = ichimoku(candles, r.period, r.period2, r.period3);
          (extras['ichimoku:tenkan'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, ich.tenkan));
          (extras['ichimoku:kijun'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, ich.kijun));
          (extras['ichimoku:spanA'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, ich.spanA));
          (extras['ichimoku:spanB'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, ich.spanB));
          (extras['ichimoku:chikou'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, ich.chikou));
          break;
        }
        case 'psar': {
          const s = extras.psar as ISeriesApi<'Line'> | undefined;
          if (s) s.setData(lineData(candles, psar(candles)));
          break;
        }
        case 'donchian': {
          const dc = donchian(candles, r.period);
          (extras['donchian:upper'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, dc.upper));
          (extras['donchian:middle'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, dc.middle));
          (extras['donchian:lower'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, dc.lower));
          break;
        }
        case 'keltner': {
          const kc = keltner(candles, r.period, r.period2);
          (extras['keltner:upper'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, kc.upper));
          (extras['keltner:middle'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, kc.middle));
          (extras['keltner:lower'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, kc.lower));
          break;
        }
        case 'rsi': {
          const s = extras.rsi as ISeriesApi<'Line'> | undefined;
          if (s) s.setData(lineData(candles, rsi(closes, r.period)));
          break;
        }
        case 'macd': {
          const m = macd(closes, r.period, r.period2, r.period3);
          const hist = extras['macd:hist'] as ISeriesApi<'Histogram'> | undefined;
          if (hist) {
            const data: Array<{ time: UTCTimestamp; value: number; color: string }> = [];
            for (let i = 0; i < candles.length; i += 1) {
              const v = m.hist[i];
              if (v === null || v === undefined) continue;
              const prev = i > 0 ? m.hist[i - 1] : null;
              const rising = prev !== null && prev !== undefined ? v >= prev : v >= 0;
              data.push({
                time: candles[i].time as UTCTimestamp,
                value: v,
                color:
                  v >= 0
                    ? rising
                      ? 'rgba(34, 197, 139, 0.75)'
                      : 'rgba(34, 197, 139, 0.38)'
                    : rising
                      ? 'rgba(242, 84, 91, 0.38)'
                      : 'rgba(242, 84, 91, 0.75)',
              });
            }
            hist.setData(data);
          }
          (extras['macd:line'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, m.macd));
          (extras['macd:signal'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, m.signal));
          break;
        }
        case 'stoch': {
          const st = stochastic(candles, r.period, r.period2);
          (extras['stoch:k'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, st.k));
          (extras['stoch:d'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, st.d));
          break;
        }
        case 'stochRsi': {
          const sr = stochRsi(closes, r.period, r.period2, r.period3);
          (extras['stochRsi:k'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, sr.k));
          (extras['stochRsi:d'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, sr.d));
          break;
        }
        case 'atr': {
          const s = extras.atr as ISeriesApi<'Area'> | undefined;
          if (s) s.setData(lineData(candles, atr(candles, r.period)));
          break;
        }
        case 'adx': {
          const a = adxFull(candles, r.period);
          (extras.adx as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, a.adx));
          (extras['adx:plus'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, a.plusDi));
          (extras['adx:minus'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, a.minusDi));
          break;
        }
        case 'cci': {
          (extras.cci as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, cci(candles, r.period)));
          break;
        }
        case 'williamsR': {
          (extras.williamsR as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, williamsR(candles, r.period)));
          break;
        }
        case 'obv': {
          (extras.obv as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, obv(candles)));
          break;
        }
        case 'mfi': {
          (extras.mfi as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, mfi(candles, r.period)));
          break;
        }
        case 'ao': {
          const ao = awesomeOscillator(candles);
          const hist = extras.ao as ISeriesApi<'Histogram'> | undefined;
          if (hist) {
            const data: Array<{ time: UTCTimestamp; value: number; color: string }> = [];
            for (let i = 0; i < candles.length; i += 1) {
              const v = ao[i];
              if (v === null || v === undefined) continue;
              const prev = i > 0 ? ao[i - 1] : null;
              const rising = prev !== null && prev !== undefined ? v >= prev : v >= 0;
              data.push({
                time: candles[i].time as UTCTimestamp,
                value: v,
                color:
                  v >= 0
                    ? rising
                      ? 'rgba(34, 197, 139, 0.75)'
                      : 'rgba(34, 197, 139, 0.38)'
                    : rising
                      ? 'rgba(242, 84, 91, 0.38)'
                      : 'rgba(242, 84, 91, 0.75)',
              });
            }
            hist.setData(data);
          }
          break;
        }
        case 'roc': {
          (extras.roc as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, roc(closes, r.period)));
          break;
        }
        case 'strategyEma': {
          (extras['strategyEma:fast'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, ema(closes, r.period)));
          (extras['strategyEma:slow'] as ISeriesApi<'Line'> | undefined)?.setData(lineData(candles, ema(closes, r.period2)));
          break;
        }
        default:
          break;
      }
    }

    /* Marcadores de estrategias (C/V) */
    const strategyConfigs = indicators.filter(
      (c) => c.id === 'strategyEma' || c.id === 'strategyMacd' || c.id === 'strategyRsi',
    );
    const markers: SeriesMarker<Time>[] = computeStrategyMarkers(strategyConfigs, candles).map((m) => ({
      time: m.time as UTCTimestamp,
      position: m.position,
      color: m.color,
      shape: m.shape,
      text: m.text,
    }));
    if (markersRef.current) markersRef.current.setMarkers(markers);
    else if (markers.length) markersRef.current = createSeriesMarkers(main, markers);

    /* Pivotes: líneas de precio creadas sobre la serie principal */
    for (const line of pivotLinesRef.current) {
      try {
        main.removePriceLine(line);
      } catch {
        /* noop */
      }
    }
    pivotLinesRef.current = [];
    if (indicators.some((c) => c.id === 'pivots')) {
      const pv = pivotPoints(candles, isIntraday(timeframe));
      if (pv) {
        const levels: Array<{ title: string; price: number; color: string }> = [
          { title: 'R3', price: pv.r3, color: 'rgba(242, 84, 91, 0.5)' },
          { title: 'R2', price: pv.r2, color: 'rgba(242, 84, 91, 0.6)' },
          { title: 'R1', price: pv.r1, color: 'rgba(242, 84, 91, 0.75)' },
          { title: 'P', price: pv.p, color: 'rgba(245, 158, 11, 0.85)' },
          { title: 'S1', price: pv.s1, color: 'rgba(34, 197, 139, 0.75)' },
          { title: 'S2', price: pv.s2, color: 'rgba(34, 197, 139, 0.6)' },
          { title: 'S3', price: pv.s3, color: 'rgba(34, 197, 139, 0.5)' },
        ];
        for (const level of levels) {
          if (!Number.isFinite(level.price)) continue;
          try {
            pivotLinesRef.current.push(
              main.createPriceLine({
                price: level.price,
                color: level.color,
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: level.title,
              }),
            );
          } catch {
            /* noop */
          }
        }
      }
    }

    /* Perfil de volumen (primitivo sobre el panel principal) */
    const vpConfig = indicators.find((c) => c.id === 'volumeProfile');
    if (vpConfig) {
      const vpResolved = resolveIndicator(vpConfig);
      const options: VolumeProfileOptions = {
        candles,
        mode: vpResolved.variant === 'fixed' ? 'fixed' : 'visible',
        lookback: vpResolved.period || 150,
        rows: vpResolved.period2 || 24,
        valueAreaPct: vpResolved.period3 || 70,
      };
      if (!vpRef.current) {
        const primitive = new VolumeProfilePrimitive(options);
        try {
          main.attachPrimitive(primitive);
          vpRef.current = primitive;
        } catch {
          vpRef.current = null;
        }
      } else {
        vpRef.current.update(options);
      }
    }

    /* Estimación de precio y oportunidad de Pulse AI (primitivo sobre el panel principal) */
    if (projection && candles.length) {
      const options: PriceProjectionOptions = { candles, timeframe, signal: projection };
      if (!projectionRef.current) {
        const primitive = new PriceProjectionPrimitive(options);
        try {
          main.attachPrimitive(primitive);
          projectionRef.current = primitive;
        } catch {
          projectionRef.current = null;
        }
      } else {
        projectionRef.current.update(options);
      }
    } else if (projectionRef.current) {
      try {
        main.detachPrimitive(projectionRef.current);
      } catch {
        /* noop */
      }
      projectionRef.current = null;
    }

    /* Serie de comparación (normalizada al primer precio común) */
    const cmpSeries = compareSeriesRef.current;
    if (cmpSeries) {
      if (compare && compare.candles.length && candles.length) {
        const firstMainTime = candles[0].time;
        const lastMainTime = candles[candles.length - 1].time;
        const start = compare.candles.find((c) => c.time >= firstMainTime) ?? compare.candles[0];
        const mainBaseCandle = candles.find((c) => c.time >= start.time) ?? candles[0];
        const baseMain = mainBaseCandle.close;
        const data: Array<{ time: UTCTimestamp; value: number }> = [];
        if (start.close > 0 && mainBaseCandle.time === start.time) {
          for (const c of compare.candles) {
            if (c.time < start.time || c.time > lastMainTime) continue;
            data.push({ time: c.time as UTCTimestamp, value: baseMain * (c.close / start.close) });
          }
        } else if (start.close > 0) {
          for (const c of compare.candles) {
            if (c.time < firstMainTime || c.time > lastMainTime) continue;
            data.push({ time: c.time as UTCTimestamp, value: baseMain * (c.close / start.close) });
          }
        }
        cmpSeries.setData(data);
      } else {
        cmpSeries.setData([]);
      }
    }

    if (candles.length > 0 && lastFitRef.current !== fitKey) {
      lastFitRef.current = fitKey;
      const len = candles.length;
      const bars = Math.min(len, timeframe === '1m' || timeframe === '5m' ? 130 : 160);
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, len - bars), to: len + 4 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, chartType, sig, timeframe, compare, projection]);

  /* Deja espacio a la derecha y encuadra la estimación cuando aparece o cambia */
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const bars = projection ? projectionHorizonBars(timeframe) : 0;
    chart.applyOptions({ timeScale: { rightOffset: bars ? bars + 4 : 5 } });
    if (!projection || replayActive) return;
    const key = `${fitKey}|${projection.symbol}|${projection.timeframe}|${projection.signal}|${projection.analyzedAt}`;
    if (projectionFitRef.current === key) return;
    const len = candlesRef.current.length;
    if (len < 2) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    projectionFitRef.current = key;
    const targetTo = len - 1 + bars + 4;
    if (range.to < targetTo - 1) {
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, range.from), to: targetTo });
    }
  }, [projection, fitKey, timeframe, replayActive, candles.length]);

  /* Replay range handling */
  useEffect(() => {
    if (prevReplayRef.current === replayActive) return;
    prevReplayRef.current = replayActive;
    const chart = chartRef.current;
    const len = candlesRef.current.length;
    if (chart && len > 0) {
      const bars = Math.min(len, 120);
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, len - bars), to: len + 4 });
    }
  }, [replayActive]);

  /* Chart options (grid, log scale, last price line) */
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      grid: {
        vertLines: { color: settings.grid ? GRID_COLOR : 'rgba(0,0,0,0)' },
        horzLines: { color: settings.grid ? GRID_COLOR : 'rgba(0,0,0,0)' },
      },
    });
    chart.priceScale('right').applyOptions({
      mode: settings.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
    mainRef.current?.applyOptions({ priceLineVisible: settings.lastPriceLine });
  }, [settings, chartType, sig]);

  /* Time axis visibility on timeframe change */
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const intradayNow = isIntraday(timeframe);
    prevTimeframeRef.current = timeframe;
    chart.applyOptions({ timeScale: { timeVisible: intradayNow } });
  }, [timeframe]);

  return <div ref={containerRef} className="chart-canvas" />;
}
