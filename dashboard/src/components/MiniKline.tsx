import React from 'react';
import type { PickKLine } from '../types';

interface MiniKlineProps {
  bars: PickKLine[] | undefined;
  label: string;
  count?: number;
}

const WIDTH = 35;
const HEIGHT = 36;
const PAD = 2;

function formatPrice(n: number): string {
  return n.toFixed(2);
}

function barTitle(bar: PickKLine): string {
  const pct = bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0;
  const sign = pct > 0 ? '+' : '';
  return `${bar.date} 开${formatPrice(bar.open)} 收${formatPrice(bar.close)} 高${formatPrice(bar.high)} 低${formatPrice(bar.low)} ${sign}${pct.toFixed(2)}%`;
}

/** 近端 K 线缩略图。A 股配色：收盘 >= 开盘为红，否则为绿。 */
export const MiniKline: React.FC<MiniKlineProps> = ({ bars, label, count = 5 }) => {
  const recent = (bars ?? []).slice(-count);
  if (recent.length === 0) {
    return <span className="kline-empty">—</span>;
  }

  const width = recent.length > 5 ? Math.max(WIDTH, Math.round(recent.length * 5)) : WIDTH;

  let min = Infinity;
  let max = -Infinity;
  for (const bar of recent) {
    min = Math.min(min, bar.low, bar.open, bar.close);
    max = Math.max(max, bar.high, bar.open, bar.close);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    max = min + 1;
  }

  const y = (price: number) => {
    const t = (price - min) / (max - min);
    return HEIGHT - PAD - t * (HEIGHT - PAD * 2);
  };

  const slot = width / recent.length;
  const bodyW = Math.min(5.5, Math.max(2, slot * 0.72));

  return (
    <svg
      className="mini-kline"
      width={width}
      height={HEIGHT}
      viewBox={`0 0 ${width} ${HEIGHT}`}
      role="img"
      aria-label={`${label}近${recent.length}根K线`}
    >
      <title>{recent.map(barTitle).join('\n')}</title>
      {recent.map((bar, index) => {
        const cx = slot * index + slot / 2;
        const flat = bar.close === bar.open;
        const up = bar.close > bar.open;
        const color = flat ? '#787774' : up ? '#df5452' : '#2f7d4d';
        const yOpen = y(bar.open);
        const yClose = y(bar.close);
        const top = Math.min(yOpen, yClose);
        const bodyH = Math.max(1.2, Math.abs(yClose - yOpen));
        return (
          <g key={`${bar.date}-${index}`}>
            <line x1={cx} x2={cx} y1={y(bar.high)} y2={y(bar.low)} stroke={color} strokeWidth={1} />
            <rect x={cx - bodyW / 2} y={top} width={bodyW} height={bodyH} fill={color} rx={0.4} />
          </g>
        );
      })}
    </svg>
  );
};
