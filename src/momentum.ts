import type { KLineBar } from "./tencent.ts";

export type TrendDirection = "多" | "空" | "平";

export interface BarPureMomentum {
  date: string;
  bodyReturn: number;
  shadowRatio: number;
  bullRaw: number;
  bearRaw: number;
}

export interface PerspectiveScore {
  rawScores: number[];
  adjustedScores: number[];
  /** 被惩罚（取反）的 K 线下标；若全部 <= 0 则为 -1 */
  penalizedIndex: number;
  total: number;
}

export interface PeriodMomentum {
  startDate: string;
  endDate: string;
  barCount: number;
  bull: PerspectiveScore;
  bear: PerspectiveScore;
  /** max(bull.total, bear.total)，小数形式（如 0.085 表示 8.5%） */
  momentum: number;
  direction: TrendDirection;
  bars: BarPureMomentum[];
  /** 最近若干根原始 K 线（默认保留 30 根），供榜单与侧边预览绘图使用 */
  ohlc?: KLineBar[];
}

/** 展示用 K 线保留根数（动量计算仍只用 window 根）。 */
export const CHART_OHLC_BARS = 30;

/**
 * 单根 K 线多空纯动量（影线占比统一除以开盘价对齐量纲）：
 * - 实体涨跌幅 = (close - open) / open
 * - 上下影线总占比 = ((high - max(open, close)) + (min(open, close) - low)) / open
 * - 多头视角 = 实体涨跌幅 - 上下影线总占比
 * - 空头视角 = (-实体涨跌幅) - 上下影线总占比
 */
export function calcBarPureMomentum(bar: KLineBar): BarPureMomentum {
  const bodyReturn = (bar.close - bar.open) / bar.open;
  const upperShadow = Math.max(0, bar.high - Math.max(bar.open, bar.close));
  const lowerShadow = Math.max(0, Math.min(bar.open, bar.close) - bar.low);
  const shadowRatio = (upperShadow + lowerShadow) / bar.open;

  return {
    date: bar.date,
    bodyReturn,
    shadowRatio,
    bullRaw: bodyReturn - shadowRatio,
    bearRaw: -bodyReturn - shadowRatio,
  };
}

/**
 * 惩罚单日脉冲：找出最高且严格为正的那一根 K 线得分，将其取反变负，然后加总。
 */
export function applySpikePenalty(rawScores: number[]): PerspectiveScore {
  const adjustedScores = [...rawScores];
  let maxIdx = -1;
  let maxVal = 0;

  for (let i = 0; i < rawScores.length; i += 1) {
    const val = rawScores[i]!;
    if (val > maxVal) {
      maxVal = val;
      maxIdx = i;
    }
  }

  if (maxIdx !== -1) {
    adjustedScores[maxIdx] = -adjustedScores[maxIdx]!;
  }

  const total = adjustedScores.reduce((sum, v) => sum + v, 0);
  return {
    rawScores,
    adjustedScores,
    penalizedIndex: maxIdx,
    total,
  };
}

/**
 * 直接加总得分（不做单根脉冲惩罚），用于空头视角（不怕大阴）。
 */
export function sumWithoutPenalty(rawScores: number[]): PerspectiveScore {
  const adjustedScores = [...rawScores];
  const total = adjustedScores.reduce((sum, v) => sum + v, 0);
  return {
    rawScores,
    adjustedScores,
    penalizedIndex: -1,
    total,
  };
}

/**
 * 基于已算好的单根 K 线纯动量序列，计算周期动量（供在线计算与离线重算共用）：
 * - 多头视角：惩罚最高且为正的单根脉冲（取反变负）后加总，排除大阳脉冲与影线，筛选“小步连阳”。
 * - 空头视角：不做单根脉冲惩罚直接加总（仅扣影线与收阳），不怕大阴，筛选“连阴（不论大小）”。
 * 最终取两者较大值作为动量值并给出方向。
 */
export function calcPeriodMomentumFromBars(bars: BarPureMomentum[], window = 5): PeriodMomentum | null {
  if (bars.length < window) return null;
  const recent = bars.slice(-window);

  const bull = applySpikePenalty(recent.map((b) => b.bullRaw));
  const bear = sumWithoutPenalty(recent.map((b) => b.bearRaw));

  const momentum = Math.max(bull.total, bear.total);
  const direction: TrendDirection =
    bull.total > bear.total ? "多" : bear.total > bull.total ? "空" : "平";

  return {
    startDate: recent[0]!.date,
    endDate: recent[recent.length - 1]!.date,
    barCount: recent.length,
    bull,
    bear,
    momentum,
    direction,
    bars: recent,
  };
}

/**
 * 取最近 window 根（默认 5 根）K 线，计算多空纯动量。
 * 若可用 K 线不足 window 根，返回 null。
 */
export function calcPeriodMomentum(klines: KLineBar[], window = 5): PeriodMomentum | null {
  if (klines.length < window) return null;
  const recent = klines.slice(-window);
  const period = calcPeriodMomentumFromBars(recent.map(calcBarPureMomentum), window);
  if (!period) return null;
  return { ...period, ohlc: klines.slice(-CHART_OHLC_BARS) };
}

export interface CombinedMomentum {
  bullTotal: number;
  bearTotal: number;
  /** max(bullTotal, bearTotal)，小数形式 */
  momentum: number;
  direction: TrendDirection;
}

/**
 * 按多空分别汇总日、周、月三个周期的得分，再取大值：
 * - 总多头 = 日多头总分 + 周多头总分 + 月多头总分
 * - 总空头 = 日空头总分 + 周空头总分 + 月空头总分
 * - 最终总动量 = max(总多头, 总空头)，方向随之确定
 * 任一周期缺失（如次新股不足 5 根月 K）时返回 null。
 */
export function calcCombinedMomentum(
  day: PeriodMomentum | null,
  week: PeriodMomentum | null,
  month: PeriodMomentum | null,
): CombinedMomentum | null {
  if (day === null || week === null || month === null) return null;
  const bullTotal = day.bull.total + week.bull.total + month.bull.total;
  const bearTotal = day.bear.total + week.bear.total + month.bear.total;
  const momentum = Math.max(bullTotal, bearTotal);
  const direction: TrendDirection =
    bullTotal > bearTotal ? "多" : bearTotal > bullTotal ? "空" : "平";
  return { bullTotal, bearTotal, momentum, direction };
}
