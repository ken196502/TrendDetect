import React from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { RefreshCw, RotateCcw, TrendingUp } from 'lucide-react';
import type { PickKLine, PickKLines } from '../types';
import {
  fetchLiveKLines,
  fetchLiveMinute,
  getCachedLiveKLines,
  getCachedLiveMinute,
  isAShareTradingSession,
  type ChartPeriod,
  type LiveKLineBar,
  type LiveMinutePoint,
  type LiveMinuteResult,
  type LiveQuote,
} from '../utils/liveMarket';

interface RealtimeKlineChartProps {
  code: string;
  fallbackKlines?: PickKLines;
  limitUpDate?: string;
  lhbDate?: string;
  compact?: boolean;
}

interface MaSnapshot {
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
}

const UP_COLOR = '#df5452';
const DOWN_COLOR = '#2f7d4d';
const FLAT_COLOR = '#787774';
const MA5_COLOR = '#d9730d';
const MA10_COLOR = '#2383e2';
const MA20_COLOR = '#9065b0';

function formatHands(hands: number): string {
  if (!Number.isFinite(hands) || hands <= 0) return '-';
  if (hands >= 100_000_000) return `${(hands / 100_000_000).toFixed(2)}亿手`;
  if (hands >= 10_000) return `${(hands / 10_000).toFixed(2)}万手`;
  return `${Math.round(hands)}手`;
}

function formatAmountWan(wan: number): string {
  if (!Number.isFinite(wan) || wan <= 0) return '-';
  if (wan >= 10_000) return `${(wan / 10_000).toFixed(2)}亿`;
  return `${wan.toFixed(0)}万`;
}

function computeMa(bars: LiveKLineBar[], period: number): Array<{ time: Time; value: number }> {
  const out: Array<{ time: Time; value: number }> = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i += 1) {
    sum += bars[i].close;
    if (i >= period) {
      sum -= bars[i - period].close;
    }
    if (i >= period - 1) {
      out.push({
        time: bars[i].date as Time,
        value: Number((sum / period).toFixed(3)),
      });
    }
  }
  return out;
}

function buildMaLookup(bars: LiveKLineBar[]): Map<string, MaSnapshot> {
  const map = new Map<string, MaSnapshot>();
  let s5 = 0;
  let s10 = 0;
  let s20 = 0;
  for (let i = 0; i < bars.length; i += 1) {
    const c = bars[i].close;
    s5 += c;
    s10 += c;
    s20 += c;
    if (i >= 5) s5 -= bars[i - 5].close;
    if (i >= 10) s10 -= bars[i - 10].close;
    if (i >= 20) s20 -= bars[i - 20].close;
    map.set(bars[i].date, {
      ma5: i >= 4 ? s5 / 5 : null,
      ma10: i >= 9 ? s10 / 10 : null,
      ma20: i >= 19 ? s20 / 20 : null,
    });
  }
  return map;
}

function toFallbackBars(list: PickKLine[] | undefined): LiveKLineBar[] {
  if (!list || list.length === 0) return [];
  return list
    .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date) && Number.isFinite(b.open) && b.open > 0)
    .map((b) => ({
      date: b.date,
      open: b.open,
      close: b.close,
      high: b.high,
      low: b.low,
      volume: 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function normalizeIsoDate(dateStr?: string): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }
  return null;
}

export const RealtimeKlineChart: React.FC<RealtimeKlineChartProps> = ({
  code,
  fallbackKlines,
  limitUpDate,
  lhbDate,
  compact = false,
}) => {
  const [period, setPeriod] = React.useState<ChartPeriod>('day');
  const [showMa, setShowMa] = React.useState(true);
  const [refreshTick, setRefreshTick] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [liveState, setLiveState] = React.useState<{ key: string; bars: LiveKLineBar[] } | null>(null);
  const [minuteState, setMinuteState] = React.useState<{ key: string; data: LiveMinuteResult } | null>(null);
  const [quoteState, setQuoteState] = React.useState<{ code: string; quote: LiveQuote } | null>(null);
  const [isFallback, setIsFallback] = React.useState(false);

  const [hoveredBarIdx, setHoveredBarIdx] = React.useState<number | null>(null);
  const [hoveredMinuteIdx, setHoveredMinuteIdx] = React.useState<number | null>(null);

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const chartRef = React.useRef<IChartApi | null>(null);
  const forceNextFetchRef = React.useRef(false);
  const lastViewKeyRef = React.useRef<string>('');
  const savedRangeRef = React.useRef<{ from: number; to: number } | null>(null);

  const requestKey = `${code}|${period}`;

  const fallbackBars = React.useMemo(() => {
    if (period === 'minute') return [];
    const list =
      period === 'day'
        ? fallbackKlines?.day
        : period === 'week'
          ? fallbackKlines?.week
          : fallbackKlines?.month;
    return toFallbackBars(list);
  }, [fallbackKlines, period]);

  const cachedKline = period !== 'minute' ? getCachedLiveKLines(code, period) : null;
  const cachedMinute = period === 'minute' ? getCachedLiveMinute(code) : null;

  const liveBars =
    liveState?.key === requestKey
      ? liveState.bars
      : cachedKline && cachedKline.bars.length > 0
        ? cachedKline.bars
        : null;

  const minuteData =
    minuteState?.key === requestKey ? minuteState.data : cachedMinute;

  const quote =
    quoteState?.code === code
      ? quoteState.quote
      : cachedKline?.quote ?? cachedMinute?.quote ?? null;

  const usingLiveBars = Boolean(liveBars && liveBars.length > 0);

  const activeBars = React.useMemo(() => {
    if (period === 'minute') return [];
    if (liveBars && liveBars.length > 0) return liveBars;
    return fallbackBars;
  }, [period, liveBars, fallbackBars]);

  // 切换股票或周期时重置悬停态、错误与视野缓存
  React.useEffect(() => {
    setHoveredBarIdx(null);
    setHoveredMinuteIdx(null);
    setErrorMsg(null);
    setIsFallback(false);
    savedRangeRef.current = null;
  }, [code, period]);

  // 拉取腾讯实时行情（K 线或分时）
  React.useEffect(() => {
    const controller = new AbortController();
    const force = forceNextFetchRef.current;
    forceNextFetchRef.current = false;

    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    const run = async () => {
      try {
        if (period === 'minute') {
          const res = await fetchLiveMinute(code, { force, signal: controller.signal });
          if (cancelled) return;
          setMinuteState({ key: requestKey, data: res });
          if (res.quote) setQuoteState({ code, quote: res.quote });
          setIsFallback(false);
          if (res.points.length === 0) {
            setErrorMsg('暂无今日分时成交数据');
          }
        } else {
          const res = await fetchLiveKLines(code, period, { force, signal: controller.signal });
          if (cancelled) return;
          if (res.quote) setQuoteState({ code, quote: res.quote });
          if (res.bars.length > 0) {
            setLiveState({ key: requestKey, bars: res.bars });
            setIsFallback(false);
          } else {
            setLiveState(null);
            setIsFallback(fallbackBars.length > 0);
            if (fallbackBars.length === 0) {
              setErrorMsg('接口未返回该周期 K 线数据');
            }
          }
        }
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : '行情请求失败';
        setErrorMsg(msg);
        if (period !== 'minute' && fallbackBars.length > 0) {
          setIsFallback(true);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [code, period, requestKey, refreshTick, fallbackBars.length]);

  // 盘中自动每 15 秒静默刷新（仅在页面可见时触发）
  React.useEffect(() => {
    const shouldPoll = isAShareTradingSession() || Boolean(quote?.isTrading);
    if (!shouldPoll) return undefined;

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        forceNextFetchRef.current = true;
        setRefreshTick((t) => t + 1);
      }
    }, 15_000);

    return () => window.clearInterval(timer);
  }, [code, period, quote?.isTrading]);

  const maLookup = React.useMemo(() => buildMaLookup(activeBars), [activeBars]);

  // 渲染 lightweight-charts 实例
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const isMinute = period === 'minute';
    const minutePoints = minuteData?.points ?? [];
    if ((isMinute && minutePoints.length === 0) || (!isMinute && activeBars.length === 0)) {
      chartRef.current = null;
      return undefined;
    }

    const chartHeight = compact ? 226 : 316;
    const chart = createChart(el, {
      width: Math.max(200, el.clientWidth),
      height: chartHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#ffffff' },
        textColor: '#6b6a65',
        fontSize: compact ? 10 : 11,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: '#f3f3f1' },
        horzLines: { color: '#f1f1ef' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: '#b4b3ae',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#37352f',
        },
        horzLine: {
          color: '#b4b3ae',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#37352f',
        },
      },
      rightPriceScale: {
        borderColor: '#e9e9e7',
        scaleMargins: { top: 0.08, bottom: 0.24 },
      },
      timeScale: {
        borderColor: '#e9e9e7',
        timeVisible: isMinute,
        secondsVisible: false,
        rightOffset: isMinute ? 2 : 3,
        barSpacing: isMinute ? 2.5 : compact ? 6 : 8,
        minBarSpacing: isMinute ? 1 : 1.5,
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
        locale: 'zh-CN',
        dateFormat: 'yyyy-MM-dd',
      },
    });
    chartRef.current = chart;

    if (isMinute && minuteData) {
      const prevClose = minuteData.prevClose;
      const lastPoint = minutePoints[minutePoints.length - 1];
      const isUp = lastPoint.price >= prevClose;
      const lineColor = isUp ? UP_COLOR : DOWN_COLOR;

      const areaSeries = chart.addSeries(AreaSeries, {
        lineColor,
        lineWidth: 2,
        topColor: isUp ? 'rgba(223, 84, 82, 0.20)' : 'rgba(47, 125, 77, 0.20)',
        bottomColor: isUp ? 'rgba(223, 84, 82, 0.01)' : 'rgba(47, 125, 77, 0.01)',
        priceLineVisible: true,
        lastValueVisible: true,
      });

      areaSeries.setData(
        minutePoints.map((pt) => ({
          time: pt.time as UTCTimestamp,
          value: pt.price,
        })),
      );

      if (prevClose > 0) {
        areaSeries.createPriceLine({
          price: prevClose,
          color: '#9b9a97',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: '昨收',
        });
      }

      // 分时均价线
      const avgData = minutePoints
        .filter((pt) => pt.avgPrice !== null)
        .map((pt) => ({
          time: pt.time as UTCTimestamp,
          value: pt.avgPrice!,
        }));
      if (avgData.length >= 2) {
        const avgSeries = chart.addSeries(LineSeries, {
          color: MA5_COLOR,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        avgSeries.setData(avgData);
      }

      // 底部单分钟成交量
      const volSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
        priceLineVisible: false,
        lastValueVisible: false,
      });
      chart.priceScale('volume').applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
      });
      volSeries.setData(
        minutePoints.map((pt, idx) => {
          const ref = idx > 0 ? minutePoints[idx - 1].price : prevClose;
          const up = pt.price >= ref;
          return {
            time: pt.time as UTCTimestamp,
            value: pt.volumeHands,
            color: up ? 'rgba(223, 84, 82, 0.42)' : 'rgba(47, 125, 77, 0.42)',
          };
        }),
      );

      chart.timeScale().fitContent();

      const timeToIdx = new Map<number, number>();
      minutePoints.forEach((pt, idx) => timeToIdx.set(pt.time, idx));
      chart.subscribeCrosshairMove((param) => {
        if (!param.time || typeof param.time !== 'number') {
          setHoveredMinuteIdx(null);
          return;
        }
        const idx = timeToIdx.get(param.time);
        setHoveredMinuteIdx(idx !== undefined ? idx : null);
      });
    } else {
      const hasVolume = activeBars.some((b) => b.volume > 0);
      if (!hasVolume) {
        chart.priceScale('right').applyOptions({
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
      }

      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: UP_COLOR,
        downColor: DOWN_COLOR,
        borderUpColor: UP_COLOR,
        borderDownColor: DOWN_COLOR,
        wickUpColor: UP_COLOR,
        wickDownColor: DOWN_COLOR,
        priceLineVisible: true,
        lastValueVisible: true,
      });

      candleSeries.setData(
        activeBars.map((bar) => ({
          time: bar.date as Time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        })),
      );

      // 日 K 上叠加最近涨停日 & 龙虎榜日标注
      if (period === 'day') {
        const barDateSet = new Set(activeBars.map((b) => b.date));
        const normLimitUp = normalizeIsoDate(limitUpDate);
        const normLhb = normalizeIsoDate(lhbDate);
        const markers: SeriesMarker<Time>[] = [];

        if (normLimitUp && normLhb && normLimitUp === normLhb && barDateSet.has(normLimitUp)) {
          markers.push({
            time: normLimitUp as Time,
            position: 'belowBar',
            color: UP_COLOR,
            shape: 'arrowUp',
            text: '涨停·龙虎',
          });
        } else {
          if (normLimitUp && barDateSet.has(normLimitUp)) {
            markers.push({
              time: normLimitUp as Time,
              position: 'belowBar',
              color: UP_COLOR,
              shape: 'arrowUp',
              text: '涨停',
            });
          }
          if (normLhb && barDateSet.has(normLhb)) {
            markers.push({
              time: normLhb as Time,
              position: 'aboveBar',
              color: MA10_COLOR,
              shape: 'circle',
              text: '龙虎',
            });
          }
        }
        markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
        if (markers.length > 0) {
          createSeriesMarkers(candleSeries, markers);
        }
      }

      // MA5 / MA10 / MA20 均线
      if (showMa && activeBars.length >= 5) {
        const maConfigs: Array<{ period: number; color: string }> = [
          { period: 5, color: MA5_COLOR },
          { period: 10, color: MA10_COLOR },
          { period: 20, color: MA20_COLOR },
        ];
        for (const cfg of maConfigs) {
          const maData = computeMa(activeBars, cfg.period);
          if (maData.length >= 2) {
            const line = chart.addSeries(LineSeries, {
              color: cfg.color,
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            });
            line.setData(maData);
          }
        }
      }

      // 底部成交量柱状图
      if (hasVolume) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          priceScaleId: 'volume',
          priceLineVisible: false,
          lastValueVisible: false,
        });
        chart.priceScale('volume').applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
        });
        volSeries.setData(
          activeBars.map((bar) => ({
            time: bar.date as Time,
            value: bar.volume,
            color: bar.close >= bar.open ? 'rgba(223, 84, 82, 0.40)' : 'rgba(47, 125, 77, 0.40)',
          })),
        );
      }

      const applyDefaultView = () => {
        const defaultVisible = compact ? 55 : 85;
        if (activeBars.length > defaultVisible) {
          chart.timeScale().setVisibleLogicalRange({
            from: activeBars.length - defaultVisible,
            to: activeBars.length + 1,
          });
        } else {
          chart.timeScale().fitContent();
        }
      };

      // 默认视野：每次切换个股、周期或从静态快照升级为实时数据时重置视野；
      // 仅同股同周期实时数据静默刷新（或切换 MA）时保留用户当前视野
      const viewKey = `${code}|${period}|${usingLiveBars ? 'live' : 'fallback'}|${compact ? 'c' : 'f'}`;
      let needsResizeReset = false;
      if (lastViewKeyRef.current === viewKey && savedRangeRef.current) {
        chart.timeScale().setVisibleLogicalRange(savedRangeRef.current);
      } else {
        savedRangeRef.current = null;
        applyDefaultView();
        lastViewKeyRef.current = viewKey;
        needsResizeReset = el.clientWidth < 200;
      }

      const dateToIdx = new Map<string, number>();
      activeBars.forEach((b, idx) => dateToIdx.set(b.date, idx));
      chart.subscribeCrosshairMove((param) => {
        if (!param.time || typeof param.time !== 'string') {
          setHoveredBarIdx(null);
          return;
        }
        const idx = dateToIdx.get(param.time);
        setHoveredBarIdx(idx !== undefined ? idx : null);
      });

      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.floor(entry.contentRect.width);
          if (w > 0) {
            chart.applyOptions({ width: w });
            if (needsResizeReset && w >= 200) {
              needsResizeReset = false;
              applyDefaultView();
            }
          }
        }
      });
      observer.observe(el);

      return () => {
        const currentRange = chart.timeScale().getVisibleLogicalRange();
        if (currentRange && usingLiveBars) {
          savedRangeRef.current = { from: currentRange.from, to: currentRange.to };
        } else {
          savedRangeRef.current = null;
        }
        observer.disconnect();
        chart.remove();
        chartRef.current = null;
      };
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) {
          chart.applyOptions({ width: w });
          chart.timeScale().fitContent();
        }
      }
    });
    observer.observe(el);

    return () => {
      savedRangeRef.current = null;
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [code, period, usingLiveBars, activeBars, minuteData, showMa, compact, limitUpDate, lhbDate]);

  const handleManualRefresh = () => {
    forceNextFetchRef.current = true;
    setRefreshTick((t) => t + 1);
  };

  const handleResetZoom = () => {
    const chart = chartRef.current;
    if (!chart) return;
    if (period === 'minute') {
      chart.timeScale().fitContent();
      return;
    }
    const defaultVisible = compact ? 55 : 85;
    if (activeBars.length > defaultVisible) {
      chart.timeScale().setVisibleLogicalRange({
        from: activeBars.length - defaultVisible,
        to: activeBars.length + 1,
      });
    } else {
      chart.timeScale().fitContent();
    }
  };

  // 计算顶部 OHLC / 分时读数条
  const activeBar =
    period !== 'minute' && activeBars.length > 0
      ? activeBars[hoveredBarIdx !== null ? hoveredBarIdx : activeBars.length - 1]
      : null;
  const prevBar =
    period !== 'minute' && activeBars.length > 0
      ? (() => {
          const idx = hoveredBarIdx !== null ? hoveredBarIdx : activeBars.length - 1;
          return idx > 0 ? activeBars[idx - 1] : null;
        })()
      : null;
  const barChgPct = activeBar
    ? (() => {
        const ref = prevBar?.close ?? activeBar.open;
        return ref > 0 ? ((activeBar.close - ref) / ref) * 100 : 0;
      })()
    : 0;
  const activeMa = activeBar ? maLookup.get(activeBar.date) : undefined;

  const minutePoints = minuteData?.points ?? [];
  const activeMinute: LiveMinutePoint | null =
    period === 'minute' && minutePoints.length > 0
      ? minutePoints[hoveredMinuteIdx !== null ? hoveredMinuteIdx : minutePoints.length - 1]
      : null;
  const minuteChgPct =
    activeMinute && minuteData && minuteData.prevClose > 0
      ? ((activeMinute.price - minuteData.prevClose) / minuteData.prevClose) * 100
      : 0;

  const quoteColor = quote
    ? quote.change > 0
      ? UP_COLOR
      : quote.change < 0
        ? DOWN_COLOR
        : FLAT_COLOR
    : 'var(--text-primary)';

  const hasChartData =
    period === 'minute' ? minutePoints.length > 0 : activeBars.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 7 : 9 }}>
      {/* Header: Title + Period Tabs + Refresh */}
      <div className="section-heading">
        <h2 className={compact ? 'sidebar-sub-title' : 'section-title'}>
          <TrendingUp size={compact ? 13 : 15} />
          {compact ? '实时行情与 K 线' : '实时行情与多周期 K 线'}
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <div className="btn-group" style={{ gap: 2 }}>
            {(
              [
                { key: 'minute', label: '分时' },
                { key: 'day', label: '日K' },
                { key: 'week', label: '周K' },
                { key: 'month', label: '月K' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`btn ${period === tab.key ? 'btn-primary' : ''}`}
                style={compact ? { padding: '2px 6px', fontSize: 11 } : { padding: '3px 9px', fontSize: 12 }}
                onClick={() => setPeriod(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-icon-only"
            onClick={handleManualRefresh}
            disabled={loading}
            title="刷新实时行情"
            aria-label="刷新实时行情"
          >
            <RefreshCw size={12} className={loading ? 'spin-icon' : undefined} />
          </button>
        </div>
      </div>

      {/* Live Quote Banner */}
      {quote && (
        <div className={`live-quote-bar ${compact ? 'live-quote-bar-compact' : ''}`}>
          <div className="live-quote-main">
            <span className="live-quote-price mono" style={{ color: quoteColor }}>
              {quote.price.toFixed(2)}
            </span>
            <span className="live-quote-delta mono" style={{ color: quoteColor }}>
              {quote.change > 0 ? '+' : ''}
              {quote.change.toFixed(2)} ({quote.changePct > 0 ? '+' : ''}
              {quote.changePct.toFixed(2)}%)
            </span>
          </div>

          <div className="live-quote-meta mono">
            {quote.turnoverRate !== null && <span>换手 {quote.turnoverRate.toFixed(2)}%</span>}
            {quote.amountWan > 0 && <span>额 {formatAmountWan(quote.amountWan)}</span>}
            <span
              className={`live-status-pill ${quote.isTrading ? 'live-status-trading' : ''}`}
              title={quote.timeText ? `行情时间：${quote.timeText}` : undefined}
            >
              <span className="live-status-dot" />
              {quote.isTrading ? '盘中实时' : quote.marketStatus}
            </span>
          </div>
        </div>
      )}

      {/* OHLC / Minute Crosshair Readout */}
      {period !== 'minute' && activeBar && (
        <div className={`kline-readout mono ${compact ? 'kline-readout-compact' : ''}`}>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{activeBar.date}</span>
          <span>开 {activeBar.open.toFixed(2)}</span>
          <span>高 {activeBar.high.toFixed(2)}</span>
          <span>低 {activeBar.low.toFixed(2)}</span>
          <span>收 {activeBar.close.toFixed(2)}</span>
          <span
            style={{
              fontWeight: 600,
              color: barChgPct > 0 ? UP_COLOR : barChgPct < 0 ? DOWN_COLOR : 'var(--text-secondary)',
            }}
          >
            {barChgPct > 0 ? '+' : ''}
            {barChgPct.toFixed(2)}%
          </span>
          {activeBar.volume > 0 && <span>量 {formatHands(activeBar.volume)}</span>}
          {showMa && activeMa && (
            <span className="kline-ma-legend">
              {activeMa.ma5 !== null && (
                <span style={{ color: MA5_COLOR }}>MA5:{activeMa.ma5.toFixed(2)}</span>
              )}
              {activeMa.ma10 !== null && (
                <span style={{ color: MA10_COLOR }}>MA10:{activeMa.ma10.toFixed(2)}</span>
              )}
              {activeMa.ma20 !== null && (
                <span style={{ color: MA20_COLOR }}>MA20:{activeMa.ma20.toFixed(2)}</span>
              )}
            </span>
          )}
        </div>
      )}

      {period === 'minute' && activeMinute && (
        <div className={`kline-readout mono ${compact ? 'kline-readout-compact' : ''}`}>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
            {minuteData?.date} {activeMinute.hhmm}
          </span>
          <span>现价 {activeMinute.price.toFixed(2)}</span>
          {activeMinute.avgPrice !== null && (
            <span style={{ color: MA5_COLOR }}>均价 {activeMinute.avgPrice.toFixed(2)}</span>
          )}
          <span
            style={{
              fontWeight: 600,
              color:
                minuteChgPct > 0
                  ? UP_COLOR
                  : minuteChgPct < 0
                    ? DOWN_COLOR
                    : 'var(--text-secondary)',
            }}
          >
            {minuteChgPct > 0 ? '+' : ''}
            {minuteChgPct.toFixed(2)}%
          </span>
          <span>量 {formatHands(activeMinute.volumeHands)}</span>
        </div>
      )}

      {/* Chart Canvas Container */}
      <div className="tv-chart-shell">
        {hasChartData ? (
          <div ref={containerRef} className="tv-chart-canvas" />
        ) : (
          <div className="tv-chart-empty" style={{ height: compact ? 226 : 316 }}>
            {loading ? '正在拉取实时行情…' : errorMsg || '暂无该周期行情数据'}
          </div>
        )}
      </div>

      {/* Footer Toolbar */}
      <div className="tv-chart-footer">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {period !== 'minute' && (
            <button
              type="button"
              className={`btn ${showMa ? 'btn-primary' : ''}`}
              style={{ padding: '1px 6px', fontSize: 10.5, height: 21 }}
              onClick={() => setShowMa((v) => !v)}
            >
              MA5/10/20
            </button>
          )}
          {hasChartData && (
            <button
              type="button"
              className="btn"
              style={{ padding: '1px 6px', fontSize: 10.5, height: 21 }}
              onClick={handleResetZoom}
              title="重置缩放视野"
            >
              <RotateCcw size={10} />
              重置视野
            </button>
          )}
        </div>

        <span className="tv-chart-source">
          {isFallback
            ? '实时源暂不可用 · 已回退榜单快照'
            : period === 'minute'
              ? '腾讯财经当日分时 · 滚轮缩放'
              : `腾讯财经前复权(${activeBars.length}根) · 滚轮缩放/拖拽`}
        </span>
      </div>
    </div>
  );
};
