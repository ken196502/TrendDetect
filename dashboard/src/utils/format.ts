import type { Conclusion, ControlLevel, PositionStage, SectorDimensionScores, SectorReport, Tier, WeeklyPick, WeeklyPicksData } from '../types';

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return '-';
  return dateStr.length >= 10 ? dateStr.slice(5, 10) : dateStr;
}

export function formatPct(val: number, digits = 1): string {
  const num = val * 100;
  const sign = num > 0 ? '+' : '';
  return `${sign}${num.toFixed(digits)}%`;
}

export function isLeaderPick(pick: WeeklyPick): boolean {
  // 龙头须被报告点名，且连板回溯窗口内曾进入连板梯队（ladderMaxBoard >= 2）
  return (
    Math.max(pick.maxBoardCount, pick.ladderMaxBoard ?? 0) >= 2 &&
    Boolean(pick.matchedSector?.isDirectLeader || pick.tags.includes('报告点名龙头'))
  );
}

export function getSectorTier(sectorName: string, conclusion: Conclusion): Tier {
  if (conclusion.focus_sectors.includes(sectorName)) return '主攻';
  if (conclusion.watch_sectors.includes(sectorName)) return '观察';
  if (conclusion.avoid_sectors.includes(sectorName)) return '规避';
  return '未命中';
}

export function getTierTagClass(tier: Tier): string {
  switch (tier) {
    case '主攻':
      return 'tag tag-green';
    case '观察':
      return 'tag tag-amber';
    case '规避':
      return 'tag tag-red';
    default:
      return 'tag tag-gray';
  }
}

export function getPositionStageTagClass(stage?: PositionStage): string {
  switch (stage) {
    case '低位蓄势':
      return 'tag tag-green';
    case '刚启动':
      return 'tag tag-blue';
    case '中位接力':
      return 'tag tag-amber';
    case '高位预警':
      return 'tag tag-red';
    default:
      return 'tag tag-gray';
  }
}

export function getControlLevelTagClass(level?: ControlLevel): string {
  switch (level) {
    case '强控盘':
      return 'tag tag-green';
    case '较强控盘':
      return 'tag tag-blue';
    case '中性分歧':
      return 'tag tag-amber';
    case '筹码发散':
    case '主力派发':
      return 'tag tag-red';
    default:
      return 'tag tag-gray';
  }
}

export function formatNetAmtWan(netAmtWan: number): string {
  const sign = netAmtWan > 0 ? '+' : '';
  if (Math.abs(netAmtWan) >= 10000) {
    return `${sign}${(netAmtWan / 10000).toFixed(2)}亿`;
  }
  return `${sign}${netAmtWan}万`;
}

export function getSignalTagClass(signal: string): string {
  if (signal.includes('多')) return 'tag tag-green';
  if (signal.includes('空')) return 'tag tag-red';
  return 'tag tag-gray';
}

/** 将 A 股代码转为雪球个股代码（SH / SZ / BJ + 6 位代码）。 */
export function toXueqiuSymbol(code: string): string {
  const trimmed = code.trim();
  if (/^(sh|sz|bj)\d{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  if (trimmed.startsWith('6')) return `SH${trimmed}`;
  if (trimmed.startsWith('0') || trimmed.startsWith('3')) return `SZ${trimmed}`;
  if (trimmed.startsWith('4') || trimmed.startsWith('8') || trimmed.startsWith('9')) return `BJ${trimmed}`;
  return trimmed.toUpperCase();
}

/** 生成雪球个股页面 URL。 */
export function getXueqiuStockUrl(code: string): string {
  return `https://xueqiu.com/S/${toXueqiuSymbol(code)}`;
}

/** 在新窗口打开雪球个股页面。 */
export function openXueqiuStock(code: string): void {
  window.open(getXueqiuStockUrl(code), '_blank', 'noopener,noreferrer');
}

/** 合并榜单 picks 与后端附带的 stockCodes，生成「股票简称 → 6位代码」映射。 */
export function buildStockCodeMap(data: Pick<WeeklyPicksData, 'picks' | 'stockCodes'>): Record<string, string> {
  const map: Record<string, string> = {};
  if (data.stockCodes) {
    for (const [name, code] of Object.entries(data.stockCodes)) {
      if (name && code) map[name] = code;
    }
  }
  for (const p of data.picks) {
    if (p.name && p.code) map[p.name] = p.code;
  }
  return map;
}

export type DimensionKey = keyof SectorDimensionScores;

export const DIMENSION_LABELS: Record<DimensionKey, string> = {
  macro_support: '宏观支撑',
  policy_support: '政策支持',
  theme_freshness: '题材新颖度',
  industry_outlook: '行业前景',
  theme_grandeur: '题材宏大度',
  substitution_prospect: '替代前景',
  capital_control: '梯队接力度',
  main_force_control: '主力控盘度',
};

export const DIMENSION_KEYS: readonly DimensionKey[] = [
  'macro_support',
  'policy_support',
  'theme_freshness',
  'industry_outlook',
  'theme_grandeur',
  'substitution_prospect',
  'capital_control',
  'main_force_control',
];

/** 根据实际数据解析生效的评估维度（新数据 7 维，兼容历史 5 维 JSON）。 */
export function getActiveDimensionKeys(sectors: SectorReport[]): DimensionKey[] {
  if (sectors.length === 0) return [...DIMENSION_KEYS];
  const present = DIMENSION_KEYS.filter((k) => sectors.some((s) => Boolean(s.scores[k])));
  return present.length > 0 ? present : [...DIMENSION_KEYS];
}

/** 计算单个板块评分的满分值（每维 5 分，7 维为 35 分，历史 5 维为 25 分）。 */
export function getSectorMaxScore(scores: SectorDimensionScores): number {
  const count = DIMENSION_KEYS.filter((k) => Boolean(scores[k])).length;
  return (count > 0 ? count : DIMENSION_KEYS.length) * 5;
}

export function getMaPullbackLabels(p: WeeklyPick): string[] {
  if (p.maPullbackLabels) return p.maPullbackLabels;
  const bars = p.klines?.day;
  if (!bars || bars.length === 0) return [];
  const latest = bars[bars.length - 1];
  const recent5High = Math.max(...bars.slice(-5).map((b) => b.high));
  if (latest.high >= recent5High) return [];
  const labels: string[] = [];
  for (const n of [5, 10, 20]) {
    if (bars.length < n) continue;
    const ma = bars.slice(-n).reduce((s, b) => s + b.close, 0) / n;
    if (latest.low < ma && latest.close > ma) labels.push(`MA${n}`);
  }
  return labels;
}

export function exportFilteredPicksCsv(picks: WeeklyPick[], filename = 'weekly-picks-filtered.csv'): void {
  const headers = [
    '排名',
    '代码',
    '股票',
    '综合分',
    '动量分',
    '资讯分',
    '活跃度分',
    '风险扣分',
    '均线回踩',
    '位置阶段',
    '多空净优势(%)',
    '命中板块',
    '板块定位',
    '龙虎榜控盘分',
    '龙虎榜解读',
    '近2周涨停次数',
    '最高板数',
    '最近涨停日',
    '涨停原因',
    '标签',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = picks.map((p) => [
    p.rank,
    p.code,
    p.name,
    p.finalScore.toFixed(1),
    p.momentumScore.toFixed(1),
    p.newsScore.toFixed(1),
    p.activityScore.toFixed(1),
    p.riskPenalty ? `-${p.riskPenalty.toFixed(1)}` : '0.0',
    getMaPullbackLabels(p).length > 0
      ? `${getMaPullbackLabels(p).join('/')} (+${p.maPullbackBonus ?? 5})`
      : '',
    p.positionStage ?? '',
    (p.bullBearEdge * 100).toFixed(2),
    p.matchedSector?.sector ?? '',
    p.tier,
    p.lhbControl ? p.lhbControl.controlScore.toFixed(1) : '',
    p.lhbControl ? `${p.lhbControl.controlLevel}·${p.lhbControl.latestSignalTag}` : '',
    p.limitUpCount,
    p.maxBoardCount,
    p.latestLimitUpDate,
    p.latestReason,
    p.tags.join(' | '),
  ]);

  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
