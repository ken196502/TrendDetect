/**
 * 全球核心宏观资产与 A 股风格指数的多周期趋势抓取与统计模块。
 *
 * 为消除单日/隔夜行情噪音，统一计算：
 * - 最新点位与当日涨跌（收益率口径同步给 bp 变动）
 * - 近 5 日（周度）/ 20 日（月度）/ 60 日（季度）涨跌幅
 * - MA20 / MA60 均线结构定性（多头趋势 / 短期回调 / 弱势反弹 / 空头趋势等）
 * - 近 60 日区间分位与距 60 日高点回撤
 *
 * 数据源优先选用国内节点稳定的多源接口（腾讯行情 / 新浪期货外汇 / 东财数据中心 / Gate.io），
 * 仅对中证2000/北证50/微盘股按需调用东财 push2his 并自带重试与快照回退。
 */

export interface DailyBar {
  date: string;
  close: number;
  high: number;
  low: number;
}

export interface AssetTrendMetrics {
  latestDate: string;
  price: number;
  barCount: number;
  /** 当日相对前一日涨跌幅（%）；若有覆盖值（如 BTC 24h）则使用覆盖值 */
  change1dPct: number | null;
  change5dPct: number | null;
  change20dPct: number | null;
  change60dPct: number | null;
  /** 仅收益率类资产使用：基点变动（1bp = 0.01 个百分点） */
  change1dBp: number | null;
  change5dBp: number | null;
  change20dBp: number | null;
  change60dBp: number | null;
  ma20: number | null;
  ma60: number | null;
  trendLabel: string;
  high60: number | null;
  low60: number | null;
  /** 现价处于近 60 日区间的分位（0–100%） */
  rangePos60Pct: number | null;
  /** 现价距近 60 日高点的回撤（<= 0，%） */
  drawdown60Pct: number | null;
}

export interface MarketTrendItem {
  title: string;
  url: string;
  content: string;
  raw: string;
}

interface ComputeTrendOptions {
  isYield?: boolean;
  /** 可选实时覆盖（例如 BTC 24h 涨跌幅），仍以日线序列计算 5/20/60 日与均线 */
  overridePrice?: number;
  overrideChange1dPct?: number;
}

const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  url: string,
  headers: Record<string, string>,
  retries = 3,
  timeoutMs = 10_000,
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": CHROME_UA, ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await sleep(350 * attempt);
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function avg(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function pctChange(cur: number, base: number): number | null {
  if (!Number.isFinite(cur) || !Number.isFinite(base) || base === 0) return null;
  return ((cur - base) / base) * 100;
}

function bpChange(cur: number, base: number): number | null {
  if (!Number.isFinite(cur) || !Number.isFinite(base)) return null;
  return (cur - base) * 100;
}

function classifyTrend(price: number, ma20: number | null, ma60: number | null, isYield: boolean): string {
  if (ma20 !== null && ma60 !== null) {
    if (isYield) {
      if (price >= ma20 && price >= ma60) {
        return ma20 >= ma60 ? "收益率上行趋势(高于MA20/MA60)" : "收益率转升突破(高于MA20/MA60)";
      }
      if (price < ma20 && price >= ma60) return "收益率中期偏高/短期回落(破MA20/守MA60)";
      if (price >= ma20 && price < ma60) return "收益率中期偏低/短期反弹(站MA20/压MA60)";
      return ma20 > ma60 ? "收益率高位回落(破MA20/MA60)" : "收益率下行趋势(低于MA20/MA60)";
    }
    if (price >= ma20 && price >= ma60) {
      return ma20 >= ma60 ? "多头趋势(站上MA20/MA60)" : "转强突破(站上MA20/MA60)";
    }
    if (price < ma20 && price >= ma60) return "中期偏多/短期回调(破MA20/守MA60)";
    if (price >= ma20 && price < ma60) return "中期偏弱/短期反弹(站MA20/压MA60)";
    return ma20 > ma60 ? "高位转弱(破MA20/MA60)" : "空头趋势(破MA20/MA60)";
  }
  if (ma20 !== null) {
    if (isYield) return price >= ma20 ? "高于MA20" : "低于MA20";
    return price >= ma20 ? "站上MA20" : "跌破MA20";
  }
  return "样本不足";
}

/** 按升序日线计算多周期涨跌幅、MA20/MA60 均线结构及 60 日区间分位。 */
export function computeAssetTrend(rawBars: DailyBar[], opts: ComputeTrendOptions = {}): AssetTrendMetrics | null {
  const byDate = new Map<string, DailyBar>();
  for (const b of rawBars) {
    if (!b.date || !Number.isFinite(b.close) || b.close <= 0) continue;
    const high = Number.isFinite(b.high) && b.high > 0 ? Math.max(b.high, b.close) : b.close;
    const low = Number.isFinite(b.low) && b.low > 0 ? Math.min(b.low, b.close) : b.close;
    byDate.set(b.date, { date: b.date, close: b.close, high, low });
  }
  const bars = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (bars.length === 0) return null;

  const isYield = Boolean(opts.isYield);
  const lastBar = bars[bars.length - 1]!;
  const price =
    typeof opts.overridePrice === "number" && Number.isFinite(opts.overridePrice) && opts.overridePrice > 0
      ? opts.overridePrice
      : lastBar.close;

  const closes = bars.map((b, idx) => (idx === bars.length - 1 ? price : b.close));
  const n = closes.length;
  const closeAtBack = (step: number): number | null => (n - 1 - step >= 0 ? closes[n - 1 - step]! : null);

  const prev1 = closeAtBack(1);
  const prev5 = closeAtBack(5);
  const prev20 = closeAtBack(20);
  const prev60 = closeAtBack(60);

  const change1dPct =
    typeof opts.overrideChange1dPct === "number" && Number.isFinite(opts.overrideChange1dPct)
      ? opts.overrideChange1dPct
      : prev1 !== null
        ? pctChange(price, prev1)
        : null;
  const change5dPct = prev5 !== null ? pctChange(price, prev5) : null;
  const change20dPct = prev20 !== null ? pctChange(price, prev20) : null;
  const change60dPct = prev60 !== null ? pctChange(price, prev60) : null;

  const change1dBp = isYield && prev1 !== null ? bpChange(price, prev1) : null;
  const change5dBp = isYield && prev5 !== null ? bpChange(price, prev5) : null;
  const change20dBp = isYield && prev20 !== null ? bpChange(price, prev20) : null;
  const change60dBp = isYield && prev60 !== null ? bpChange(price, prev60) : null;

  const ma20 = n >= 20 ? avg(closes.slice(-20)) : null;
  const ma60 = n >= 60 ? avg(closes.slice(-60)) : null;
  const trendLabel = classifyTrend(price, ma20, ma60, isYield);

  const window60 = bars.slice(-Math.min(60, n));
  let high60 = -Infinity;
  let low60 = Infinity;
  for (let i = 0; i < window60.length; i += 1) {
    const bar = window60[i]!;
    const hi = i === window60.length - 1 ? Math.max(bar.high, price) : bar.high;
    const lo = i === window60.length - 1 ? Math.min(bar.low, price) : bar.low;
    if (hi > high60) high60 = hi;
    if (lo < low60) low60 = lo;
  }
  const hasRange = window60.length >= 20 && Number.isFinite(high60) && Number.isFinite(low60) && high60 > low60;
  const rangePos60Pct = hasRange ? Math.max(0, Math.min(100, ((price - low60) / (high60 - low60)) * 100)) : null;
  const drawdown60Pct = hasRange && high60 > 0 ? Math.min(0, ((price - high60) / high60) * 100) : null;

  return {
    latestDate: lastBar.date,
    price,
    barCount: n,
    change1dPct,
    change5dPct,
    change20dPct,
    change60dPct,
    change1dBp,
    change5dBp,
    change20dBp,
    change60dBp,
    ma20,
    ma60,
    trendLabel,
    high60: hasRange ? high60 : null,
    low60: hasRange ? low60 : null,
    rangePos60Pct,
    drawdown60Pct,
  };
}

function fmtSignedPct(val: number | null): string | null {
  if (val === null || !Number.isFinite(val)) return null;
  return `${val >= 0 ? "+" : ""}${val.toFixed(2)}%`;
}

function fmtSignedBp(val: number | null): string | null {
  if (val === null || !Number.isFinite(val)) return null;
  const rounded = Math.abs(val) < 10 ? Number(val.toFixed(1)) : Math.round(val);
  return `${rounded >= 0 ? "+" : ""}${rounded}bp`;
}

export function formatTrendLine(
  label: string,
  metrics: AssetTrendMetrics,
  opts: {
    isYield?: boolean;
    decimals?: number;
    dayLabel?: string;
    turnoverYi?: number | null;
  } = {},
): string {
  const isYield = Boolean(opts.isYield);
  const decimals = opts.decimals ?? (isYield ? 3 : 2);
  const dayLabel = opts.dayLabel ?? "当日";
  const priceText = isYield ? `${metrics.price.toFixed(decimals)}%` : metrics.price.toFixed(decimals);

  const headParts: string[] = [];
  if (isYield) {
    const bp1 = fmtSignedBp(metrics.change1dBp);
    if (bp1) headParts.push(`${dayLabel}${bp1}`);
  } else {
    const pct1 = fmtSignedPct(metrics.change1dPct);
    if (pct1) headParts.push(`${dayLabel}${pct1}`);
  }
  if (typeof opts.turnoverYi === "number" && Number.isFinite(opts.turnoverYi) && opts.turnoverYi > 0) {
    headParts.push(`成交${Math.round(opts.turnoverYi)}亿`);
  }

  const horizonParts: string[] = [];
  if (isYield) {
    const b5 = fmtSignedBp(metrics.change5dBp);
    const b20 = fmtSignedBp(metrics.change20dBp);
    const b60 = fmtSignedBp(metrics.change60dBp);
    if (b5) horizonParts.push(`5日${b5}`);
    if (b20) horizonParts.push(`20日${b20}`);
    if (b60) horizonParts.push(`60日${b60}`);
  } else {
    const p5 = fmtSignedPct(metrics.change5dPct);
    const p20 = fmtSignedPct(metrics.change20dPct);
    const p60 = fmtSignedPct(metrics.change60dPct);
    if (p5) horizonParts.push(`5日${p5}`);
    if (p20) horizonParts.push(`20日${p20}`);
    if (p60) horizonParts.push(`60日${p60}`);
  }

  const segments: string[] = [];
  if (headParts.length > 0) segments.push(headParts.join(", "));
  if (horizonParts.length > 0) segments.push(horizonParts.join(" / "));
  if (metrics.trendLabel && metrics.trendLabel !== "样本不足") {
    segments.push(metrics.trendLabel);
  }
  if (isYield && metrics.low60 !== null && metrics.high60 !== null) {
    segments.push(`60日区间${metrics.low60.toFixed(2)}%-${metrics.high60.toFixed(2)}%`);
  } else if (!isYield && metrics.rangePos60Pct !== null) {
    const posStr = `60日分位${Math.round(metrics.rangePos60Pct)}%`;
    const ddStr =
      metrics.drawdown60Pct !== null && metrics.drawdown60Pct <= -0.5
        ? `,距高点${metrics.drawdown60Pct.toFixed(1)}%`
        : "";
    segments.push(`${posStr}${ddStr}`);
  }

  return `${label}: ${priceText}(${segments.join(" | ")})`;
}

// ================= 各数据源日线抓取实现 =================

interface TencentIndexResult {
  bars: DailyBar[];
  turnoverYi: number | null;
}

/** 腾讯财经日 K 线（支持美股指数 us.NDX / us.DJI / us.INX 与 A 股核心指数 sh/sz）。 */
async function fetchTencentDailyBars(symbol: string, count = 75): Promise<TencentIndexResult> {
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},day,,,${count},qfq`;
  const res = await fetchWithRetry(url, { Referer: "https://gu.qq.com/" }, 3, 10_000);
  const json = (await res.json()) as {
    data?: Record<string, { qfqday?: unknown[]; day?: unknown[]; qt?: Record<string, string[]> }>;
  };
  const sd = json.data?.[symbol];
  if (!sd) return { bars: [], turnoverYi: null };
  const raw = sd.qfqday ?? sd.day ?? [];
  const bars: DailyBar[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const date = String(row[0] ?? "").slice(0, 10);
    const close = Number(row[2]);
    const high = Number(row[3]);
    const low = Number(row[4]);
    if (!date || !Number.isFinite(close) || close <= 0) continue;
    bars.push({
      date,
      close,
      high: Number.isFinite(high) && high > 0 ? high : close,
      low: Number.isFinite(low) && low > 0 ? low : close,
    });
  }
  const qt = sd.qt?.[symbol];
  // 腾讯 A 股指数 qt[37] 为当日成交额（万元）
  const amtWan = qt && typeof qt[37] === "string" ? Number(qt[37]) : NaN;
  const turnoverYi = Number.isFinite(amtWan) && amtWan > 0 ? amtWan / 1e4 : null;
  return { bars, turnoverYi };
}

/** 新浪全球期货日 K 线（GC=COMEX黄金, CL=NYMEX原油）。 */
async function fetchSinaGlobalFuturesBars(symbol: string, limit = 75): Promise<DailyBar[]> {
  const url = `https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20x=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=${symbol}`;
  const res = await fetchWithRetry(url, { Referer: "https://finance.sina.com.cn/" }, 3, 12_000);
  const text = await res.text();
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  const list = JSON.parse(text.slice(start, end + 1)) as Array<{
    date?: string;
    close?: string;
    high?: string;
    low?: string;
  }>;
  return list
    .slice(-limit)
    .map((r) => ({
      date: String(r.date ?? "").slice(0, 10),
      close: Number(r.close),
      high: Number(r.high),
      low: Number(r.low),
    }))
    .filter((b) => Boolean(b.date) && Number.isFinite(b.close) && b.close > 0);
}

/** 新浪外汇日 K 线（DINIW=美元指数, fx_susdcnh=美元兑离岸人民币）。格式为 date,open,low,high,close。 */
async function fetchSinaForexBars(symbol: string, limit = 75): Promise<DailyBar[]> {
  const url = `https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var%20x=/NewForexService.getDayKLine?symbol=${symbol}`;
  const res = await fetchWithRetry(url, { Referer: "https://finance.sina.com.cn/" }, 3, 12_000);
  const text = await res.text();
  const match = text.match(/\("([\s\S]*)"\)/);
  if (!match || !match[1]) return [];
  const rows = match[1].split("|").filter((s) => s.trim() !== "");
  const bars: DailyBar[] = [];
  for (const row of rows.slice(-limit)) {
    const parts = row.split(",");
    if (parts.length < 5) continue;
    const date = String(parts[0] ?? "").trim().slice(0, 10);
    const low = Number(parts[2]);
    const high = Number(parts[3]);
    const close = Number(parts[4]);
    if (!date || !Number.isFinite(close) || close <= 0) continue;
    bars.push({
      date,
      close,
      high: Number.isFinite(high) && high > 0 ? high : close,
      low: Number.isFinite(low) && low > 0 ? low : close,
    });
  }
  return bars;
}

/** 东方财富数据中心：美国 10 年期国债收益率历史日序列（RPTA_WEB_TREASURYYIELD）。 */
async function fetchEastmoneyUs10yBars(limit = 75): Promise<DailyBar[]> {
  // 中美交易日并表，部分中国交易日美债为空，拉取 115 条确保至少 65 个有效美债交易日
  const pageSize = Math.max(115, limit + 40);
  const url =
    `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_WEB_TREASURYYIELD` +
    `&columns=SOLAR_DATE,EMG00001310&pageNumber=1&pageSize=${pageSize}&sortColumns=SOLAR_DATE&sortTypes=-1`;
  const res = await fetchWithRetry(url, { Referer: "https://data.eastmoney.com/" }, 3, 10_000);
  const json = (await res.json()) as {
    result?: { data?: Array<{ SOLAR_DATE?: string; EMG00001310?: number | null }> };
  };
  const rows = json.result?.data ?? [];
  const bars: DailyBar[] = [];
  for (const r of rows) {
    const val = r.EMG00001310;
    const date = String(r.SOLAR_DATE ?? "").slice(0, 10);
    if (!date || typeof val !== "number" || !Number.isFinite(val) || val <= 0) continue;
    bars.push({ date, close: val, high: val, low: val });
  }
  return bars.sort((a, b) => a.date.localeCompare(b.date)).slice(-limit);
}

/** 东方财富 push2his 日 K 线（按需调用，带重试）。 */
async function fetchEastmoneyKlineBars(secid: string, limit = 75): Promise<DailyBar[]> {
  const url =
    `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}` +
    `&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f59&klt=101&fqt=1&end=20500101&lmt=${limit}`;
  const res = await fetchWithRetry(url, { Referer: "https://quote.eastmoney.com/" }, 3, 8_000);
  const json = (await res.json()) as { data?: { klines?: string[] } };
  const klines = json.data?.klines ?? [];
  const bars: DailyBar[] = [];
  for (const line of klines) {
    const parts = line.split(",");
    if (parts.length < 5) continue;
    const date = String(parts[0] ?? "").slice(0, 10);
    const close = Number(parts[2]);
    const high = Number(parts[3]);
    const low = Number(parts[4]);
    if (!date || !Number.isFinite(close) || close <= 0) continue;
    bars.push({
      date,
      close,
      high: Number.isFinite(high) && high > 0 ? high : close,
      low: Number.isFinite(low) && low > 0 ? low : close,
    });
  }
  return bars;
}

interface EastmoneySnapshotRow {
  secid: string;
  price: number;
  pct: number;
  turnoverYi: number | null;
}

/** 东方财富 push2 批量快照（用于个别 K 线不可达时的降级回退）。 */
async function fetchEastmoneySnapshotMap(secids: string[]): Promise<Map<string, EastmoneySnapshotRow>> {
  const map = new Map<string, EastmoneySnapshotRow>();
  if (secids.length === 0) return map;
  try {
    const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f12,f13,f14,f2,f3,f4,f6&secids=${secids.join(",")}`;
    const res = await fetchWithRetry(url, { Referer: "https://quote.eastmoney.com/" }, 2, 6_000);
    const json = (await res.json()) as { data?: { diff?: Array<Record<string, unknown>> } };
    for (const d of json.data?.diff ?? []) {
      const secid = `${d.f13}.${d.f12}`;
      const price = Number(d.f2);
      const pct = Number(d.f3);
      if (!Number.isFinite(price) || price <= 0) continue;
      const amt = Number(d.f6);
      map.set(secid, {
        secid,
        price,
        pct: Number.isFinite(pct) ? pct : 0,
        turnoverYi: Number.isFinite(amt) && amt > 0 ? amt / 1e8 : null,
      });
    }
  } catch {
    // 快照回退失败不抛错，由调用方按已有数据继续
  }
  return map;
}

function buildFallbackSnapshotItem(
  name: string,
  role: string | undefined,
  secid: string,
  snap: EastmoneySnapshotRow,
  isYield = false,
  includeTurnover = false,
): MarketTrendItem {
  const label = role ? `${name}(${role})` : name;
  const pctText = `${snap.pct >= 0 ? "+" : ""}${snap.pct.toFixed(2)}%`;
  const extras = [`当日${pctText}`];
  if (includeTurnover && snap.turnoverYi !== null) {
    extras.push(`成交${Math.round(snap.turnoverYi)}亿`);
  }
  const priceText = isYield ? `${snap.price.toFixed(3)}%` : snap.price.toFixed(2);
  return {
    title: `东方财富行情: ${name}`,
    url: `https://quote.eastmoney.com/unify/r/${secid}`,
    content: `${label}: ${priceText}(${extras.join(", ")} | 历史K线暂缺)`,
    raw: `snapshot_fallback f2=${snap.price} f3=${snap.pct}`,
  };
}

function summarizeMetricsRaw(m: AssetTrendMetrics): string {
  const f = (v: number | null) => (v === null ? "null" : Number(v.toFixed(2)));
  return `date=${m.latestDate} bars=${m.barCount} price=${f(m.price)} d1=${f(m.change1dPct)} d5=${f(m.change5dPct)} d20=${f(m.change20dPct)} d60=${f(m.change60dPct)} ma20=${f(m.ma20)} ma60=${f(m.ma60)} pos60=${f(m.rangePos60Pct)}`;
}

// ================= 对外抓取入口 =================

interface GlobalAssetSpec {
  name: string;
  secid: string;
  sourceLabel: string;
  url: string;
  isYield?: boolean;
  decimals?: number;
  fetchPrimary: () => Promise<DailyBar[]>;
}

const GLOBAL_ASSET_SPECS: GlobalAssetSpec[] = [
  {
    name: "纳斯达克100",
    secid: "100.NDX100",
    sourceLabel: "腾讯行情",
    url: "https://gu.qq.com/us.NDX",
    fetchPrimary: async () => (await fetchTencentDailyBars("us.NDX")).bars,
  },
  {
    name: "道琼斯",
    secid: "100.DJIA",
    sourceLabel: "腾讯行情",
    url: "https://gu.qq.com/us.DJI",
    fetchPrimary: async () => (await fetchTencentDailyBars("us.DJI")).bars,
  },
  {
    name: "标普500",
    secid: "100.SPX",
    sourceLabel: "腾讯行情",
    url: "https://gu.qq.com/us.INX",
    fetchPrimary: async () => (await fetchTencentDailyBars("us.INX")).bars,
  },
  {
    name: "美国10年期国债收益率",
    secid: "171.US10Y",
    sourceLabel: "东方财富数据中心",
    url: "https://data.eastmoney.com/cjsj/zmgz.html",
    isYield: true,
    decimals: 3,
    fetchPrimary: () => fetchEastmoneyUs10yBars(),
  },
  {
    name: "COMEX黄金",
    secid: "101.GC00Y",
    sourceLabel: "新浪期货",
    url: "https://finance.sina.com.cn/futures/quotes/GC.shtml",
    fetchPrimary: () => fetchSinaGlobalFuturesBars("GC"),
  },
  {
    name: "NYMEX原油",
    secid: "102.CL00Y",
    sourceLabel: "新浪期货",
    url: "https://finance.sina.com.cn/futures/quotes/CL.shtml",
    fetchPrimary: () => fetchSinaGlobalFuturesBars("CL"),
  },
  {
    name: "美元兑离岸人民币",
    secid: "133.USDCNH",
    sourceLabel: "新浪外汇",
    url: "https://finance.sina.com.cn/money/forex/hq/USDCNH.shtml",
    decimals: 4,
    fetchPrimary: () => fetchSinaForexBars("fx_susdcnh"),
  },
  {
    name: "美元指数",
    secid: "100.UDI",
    sourceLabel: "新浪外汇",
    url: "https://finance.sina.com.cn/money/forex/hq/DINIW.shtml",
    fetchPrimary: () => fetchSinaForexBars("DINIW"),
  },
];

/** 抓取全球核心资产多周期走势（1日/5日/20日/60日 + 均线结构 + 60日分位）。 */
export async function fetchGlobalMacroTrends(): Promise<MarketTrendItem[]> {
  const results = await Promise.all(
    GLOBAL_ASSET_SPECS.map(async (spec): Promise<MarketTrendItem | null> => {
      let bars: DailyBar[] = [];
      let usedSource = spec.sourceLabel;
      let usedUrl = spec.url;
      try {
        bars = await spec.fetchPrimary();
      } catch (err) {
        console.error(
          `[market-trends] ${spec.name} 主源(${spec.sourceLabel})失败，尝试东财回退: ${err instanceof Error ? err.message : err}`,
        );
      }

      if (bars.length === 0) {
        try {
          bars = await fetchEastmoneyKlineBars(spec.secid);
          usedSource = "东方财富行情";
          usedUrl = `https://quote.eastmoney.com/unify/r/${spec.secid}`;
        } catch (err) {
          console.error(
            `[market-trends] ${spec.name} 东财K线回退失败: ${err instanceof Error ? err.message : err}`,
          );
        }
      }

      const metrics = computeAssetTrend(bars, { isYield: spec.isYield });
      if (!metrics) return null;

      return {
        title: `${usedSource}: ${spec.name}(多周期走势)`,
        url: usedUrl,
        content: formatTrendLine(spec.name, metrics, {
          isYield: spec.isYield,
          decimals: spec.decimals,
        }),
        raw: summarizeMetricsRaw(metrics),
      };
    }),
  );

  return results.filter((item): item is MarketTrendItem => item !== null);
}

/** 抓取 BTC/USDT 现货多周期走势（Gate.io 70日日线 + 24h 实时报价）。 */
export async function fetchBtcTrend(): Promise<MarketTrendItem[]> {
  const [candlesRes, tickerRes] = await Promise.allSettled([
    fetchWithRetry(
      "https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=BTC_USDT&interval=1d&limit=75",
      {},
      3,
      10_000,
    ).then((r) => r.json() as Promise<unknown[]>),
    fetchWithRetry(
      "https://api.gateio.ws/api/v4/spot/tickers?currency_pair=BTC_USDT",
      {},
      3,
      8_000,
    ).then((r) => r.json() as Promise<Array<{ last?: string; change_percentage?: string }>>),
  ]);

  const ticker = tickerRes.status === "fulfilled" ? tickerRes.value?.[0] : undefined;
  const livePrice = ticker ? Number(ticker.last) : NaN;
  const livePct24h = ticker ? Number(ticker.change_percentage) : NaN;

  const bars: DailyBar[] = [];
  if (candlesRes.status === "fulfilled" && Array.isArray(candlesRes.value)) {
    for (const row of candlesRes.value) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const ts = Number(row[0]);
      const close = Number(row[2]);
      const high = Number(row[3]);
      const low = Number(row[4]);
      if (!Number.isFinite(ts) || !Number.isFinite(close) || close <= 0) continue;
      const date = new Date(ts * 1000).toISOString().slice(0, 10);
      bars.push({
        date,
        close,
        high: Number.isFinite(high) && high > 0 ? high : close,
        low: Number.isFinite(low) && low > 0 ? low : close,
      });
    }
  }

  const metrics = computeAssetTrend(bars, {
    overridePrice: Number.isFinite(livePrice) && livePrice > 0 ? livePrice : undefined,
    overrideChange1dPct: Number.isFinite(livePct24h) ? livePct24h : undefined,
  });

  if (metrics) {
    return [
      {
        title: "Gate.io 行情: 比特币 BTC/USDT(多周期走势)",
        url: "https://www.gate.com/trade/BTC_USDT",
        content: formatTrendLine("比特币BTC", metrics, { decimals: 0, dayLabel: "24h" }),
        raw: summarizeMetricsRaw(metrics),
      },
    ];
  }

  if (Number.isFinite(livePrice) && livePrice > 0) {
    const pct = Number.isFinite(livePct24h) ? livePct24h : 0;
    return [
      {
        title: "Gate.io 行情: 比特币 BTC/USDT",
        url: "https://www.gate.com/trade/BTC_USDT",
        content: `比特币BTC: ${livePrice.toFixed(0)}(24h${pct >= 0 ? "+" : ""}${pct.toFixed(2)}% | 历史K线暂缺)`,
        raw: `last=${livePrice} change_percentage=${pct}`,
      },
    ];
  }

  return [];
}

interface AShareIndexSpec {
  name: string;
  secid: string;
  tencentSymbol?: string;
  role?: string;
  turnover?: boolean;
}

const ASHARE_INDEX_SPECS: AShareIndexSpec[] = [
  { name: "上证指数", secid: "1.000001", tencentSymbol: "sh000001", turnover: true },
  { name: "深证成指", secid: "0.399001", tencentSymbol: "sz399001", turnover: true },
  { name: "沪深300", secid: "1.000300", tencentSymbol: "sh000300", role: "大盘权重" },
  { name: "创业板指", secid: "0.399006", tencentSymbol: "sz399006", role: "成长权重" },
  { name: "科创50", secid: "1.000688", tencentSymbol: "sh000688", role: "硬科技" },
  { name: "中证红利", secid: "1.000922", tencentSymbol: "sh000922", role: "红利/防御抱团" },
  { name: "中证2000", secid: "2.932000", role: "小盘题材" },
  { name: "北证50", secid: "0.899050", role: "高弹性投机" },
  { name: "微盘股", secid: "90.BK1158", role: "微盘抱团" },
];

/** 抓取 A 股核心与风格指数多周期走势（腾讯为主 + 东财按需顺序抓取并回退快照）。 */
export async function fetchAshareStyleTrends(): Promise<MarketTrendItem[]> {
  const tencentSpecs = ASHARE_INDEX_SPECS.filter((s) => Boolean(s.tencentSymbol));
  const eastmoneyOnlySpecs = ASHARE_INDEX_SPECS.filter((s) => !s.tencentSymbol);

  const itemBySecid = new Map<string, MarketTrendItem>();
  const failedSecids: AShareIndexSpec[] = [];

  // 1. 腾讯覆盖的 6 个核心指数（并发拉取，极稳定）
  await Promise.all(
    tencentSpecs.map(async (spec) => {
      try {
        const { bars, turnoverYi } = await fetchTencentDailyBars(spec.tencentSymbol!);
        const metrics = computeAssetTrend(bars);
        if (!metrics) {
          failedSecids.push(spec);
          return;
        }
        const label = spec.role ? `${spec.name}(${spec.role})` : spec.name;
        itemBySecid.set(spec.secid, {
          title: `腾讯行情: ${spec.name}(多周期走势)`,
          url: `https://gu.qq.com/${spec.tencentSymbol}`,
          content: formatTrendLine(label, metrics, {
            turnoverYi: spec.turnover ? turnoverYi : null,
          }),
          raw: summarizeMetricsRaw(metrics),
        });
      } catch (err) {
        console.error(
          `[market-trends] ${spec.name} 腾讯K线失败: ${err instanceof Error ? err.message : err}`,
        );
        failedSecids.push(spec);
      }
    }),
  );

  // 2. 东财专属 3 个小微盘/北证指数（串行 + 短间隔，避免并发触发东财断连）
  for (const spec of eastmoneyOnlySpecs) {
    try {
      const bars = await fetchEastmoneyKlineBars(spec.secid);
      const metrics = computeAssetTrend(bars);
      if (metrics) {
        const label = spec.role ? `${spec.name}(${spec.role})` : spec.name;
        itemBySecid.set(spec.secid, {
          title: `东方财富行情: ${spec.name}(多周期走势)`,
          url: `https://quote.eastmoney.com/unify/r/${spec.secid}`,
          content: formatTrendLine(label, metrics),
          raw: summarizeMetricsRaw(metrics),
        });
      } else {
        failedSecids.push(spec);
      }
    } catch (err) {
      console.error(
        `[market-trends] ${spec.name} 东财K线失败，将回退实时快照: ${err instanceof Error ? err.message : err}`,
      );
      failedSecids.push(spec);
    }
    await sleep(200);
  }

  // 3. 如有个别指数 K 线失败，批量拉一次东财 push2 快照兜底
  if (failedSecids.length > 0) {
    const snapMap = await fetchEastmoneySnapshotMap(failedSecids.map((s) => s.secid));
    for (const spec of failedSecids) {
      const snap = snapMap.get(spec.secid);
      if (snap) {
        itemBySecid.set(
          spec.secid,
          buildFallbackSnapshotItem(spec.name, spec.role, spec.secid, snap, false, Boolean(spec.turnover)),
        );
      }
    }
  }

  // 按配置原顺序输出
  return ASHARE_INDEX_SPECS.map((s) => itemBySecid.get(s.secid)).filter(
    (item): item is MarketTrendItem => item !== undefined,
  );
}
