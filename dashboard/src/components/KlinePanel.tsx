import React from 'react';
import { CandlestickSeries, ColorType, CrosshairMode, createChart } from 'lightweight-charts';
import type { PickKLine, PickKLines } from '../types';

export type KlinePeriod = 'day' | 'week' | 'month';

const PERIOD_TABS: { key: KlinePeriod; label: string }[] = [
  { key: 'day', label: '日K' },
  { key: 'week', label: '周K' },
  { key: 'month', label: '月K' },
];

/** A 股配色：收盘 >= 开盘为红，否则为绿。 */
const COLOR_UP = '#df5452';
const COLOR_DOWN = '#2f7d4d';
const COLOR_AXIS = '#787774';
const COLOR_GRID = '#efeeec';

interface KlinePanelProps {
  klines?: PickKLines;
  height?: number;
}

function toSeriesData(bars: PickKLine[]) {
  return bars
    .filter((bar) => bar.date && Number.isFinite(bar.open) && Number.isFinite(bar.close))
    .map((bar) => ({
      time: bar.date,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    }))
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** 侧边预览用 K 线图：TradingView lightweight-charts，日/周/月切换，数据来自榜单 JSON。 */
export const KlinePanel: React.FC<KlinePanelProps> = ({ klines, height = 190 }) => {
  const [period, setPeriod] = React.useState<KlinePeriod>('day');
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const bars = klines?.[period] ?? [];
  const data = React.useMemo(() => toSeriesData(bars), [bars]);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || data.length === 0) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: COLOR_AXIS,
        fontSize: 10,
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: COLOR_GRID },
      },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, tickMarkMaxCharacterLength: 6 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#b8b7b4', width: 1, style: 3, labelBackgroundColor: '#37352f' },
        horzLine: { color: '#b8b7b4', width: 1, style: 3, labelBackgroundColor: '#37352f' },
      },
      handleScroll: false,
      handleScale: false,
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: COLOR_UP,
      downColor: COLOR_DOWN,
      borderVisible: false,
      wickUpColor: COLOR_UP,
      wickDownColor: COLOR_DOWN,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    });
    series.setData(data);
    chart.timeScale().fitContent();

    return () => chart.remove();
  }, [data]);

  return (
    <div className="kline-panel">
      <div className="kline-tabs">
        {PERIOD_TABS.map((tab) => {
          const count = klines?.[tab.key]?.length ?? 0;
          return (
            <button
              key={tab.key}
              type="button"
              className={`kline-tab ${period === tab.key ? 'active' : ''}`}
              onClick={() => setPeriod(tab.key)}
            >
              {tab.label}
              {count > 0 && <span className="kline-tab-count">{count}</span>}
            </button>
          );
        })}
      </div>
      {data.length > 0 ? (
        <div className="kline-canvas" ref={containerRef} style={{ height }} />
      ) : (
        <div className="kline-placeholder" style={{ height }}>
          暂无{PERIOD_TABS.find((t) => t.key === period)?.label}数据，重跑榜单流水线后展示
        </div>
      )}
    </div>
  );
};
