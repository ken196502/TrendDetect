import type { Conclusion, PositionStage, Tier, WeeklyPick } from '../types';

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

export const DIMENSION_LABELS: Record<
  'macro_support' | 'policy_support' | 'theme_freshness' | 'industry_outlook' | 'capital_control',
  string
> = {
  macro_support: '宏观支撑',
  policy_support: '政策支持',
  theme_freshness: '题材新颖度',
  industry_outlook: '行业前景',
  capital_control: '资金掌控',
};

export const DIMENSION_KEYS = [
  'macro_support',
  'policy_support',
  'theme_freshness',
  'industry_outlook',
  'capital_control',
] as const;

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
    '位置阶段',
    '多空净优势(%)',
    '命中板块',
    '板块定位',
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
    p.positionStage ?? '',
    (p.bullBearEdge * 100).toFixed(2),
    p.matchedSector?.sector ?? '',
    p.tier,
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
