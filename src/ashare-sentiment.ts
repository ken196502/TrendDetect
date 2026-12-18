/**
 * A 股短线情绪与「昨日涨停表现」数据源（东方财富涨停板专题 + 昨日涨停/连板指数）。
 *
 * 采集近 5 个交易日：
 * - 昨日涨停今日表现（家数、平均溢价率/涨跌幅、红盘率、大面率 <=-5%、昨日连板股溢价率、晋级连板率）
 * - 今日盘面情绪广度（涨停家数、炸板家数、封板率、跌停家数、最高连板）
 * - 东方财富 昨日涨停(BK0815) / 昨日连板(BK0816) 指数走势（非致命容错）
 */

export interface SentimentSourceItem {
  title: string;
  url: string;
  content: string;
  raw: string;
}

export interface DailyAshareSentiment {
  date: string;
  yesterdayZtCount: number;
  yesterdayZtAvgPct: number | null;
  yesterdayZtWinRatePct: number | null;
  yesterdayZtBigLossCount: number;
  yesterdayZtBigLossPct: number | null;
  yesterdayConsecCount: number;
  yesterdayConsecAvgPct: number | null;
  promotedCount: number;
  promotionRatePct: number | null;
  todayZtCount: number;
  todayZbCount: number;
  sealRatePct: number | null;
  todayDtCount: number;
  maxBoard: number;
  topPerformers: string[];
  worstPerformers: string[];
}

export interface AshareSentimentResult {
  days: DailyAshareSentiment[];
  items: SentimentSourceItem[];
}

const EASTMONEY_POOL_UT = "7eea3edcaed734bea9cbfc24409ed989";
const EASTMONEY_ZTB_URL = "https://quote.eastmoney.com/ztb/detail#type=zbgc";
const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

interface PoolApiItem {
  c?: string;
  n?: string;
  zdp?: number;
  ylbc?: number;
  lbc?: number;
}

interface PoolApiResponse {
  data?: {
    qdate?: number;
    tc?: number;
    pool?: PoolApiItem[];
  } | null;
}

function formatQdate(qdate: number | string): string {
  const s = String(qdate).replace(/-/g, "");
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return String(qdate);
}

function toApiDate(dateStr: string): string {
  return dateStr.replace(/-/g, "");
}

function formatSignedPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "-";
  const sign = val > 0 ? "+" : "";
  return `${sign}${val.toFixed(2)}%`;
}

async function fetchJsonWithRetry<T>(url: string, referer: string, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": CHROME_UA, Referer: referer },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * attempt));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function fetchPool(endpoint: string, apiDate: string, sort: string): Promise<{ qdate: string; tc: number; pool: PoolApiItem[] }> {
  const url =
    `https://push2ex.eastmoney.com/${endpoint}` +
    `?ut=${EASTMONEY_POOL_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=200&sort=${sort}&date=${apiDate}`;
  const json = await fetchJsonWithRetry<PoolApiResponse>(url, "https://quote.eastmoney.com/");
  const data = json.data;
  if (!data) {
    return { qdate: formatQdate(apiDate), tc: 0, pool: [] };
  }
  return {
    qdate: data.qdate ? formatQdate(data.qdate) : formatQdate(apiDate),
    tc: typeof data.tc === "number" ? data.tc : (data.pool?.length ?? 0),
    pool: Array.isArray(data.pool) ? data.pool : [],
  };
}

async function fetchDaySentiment(apiDate: string): Promise<DailyAshareSentiment | null> {
  const [yzt, zt, zb, dt] = await Promise.all([
    fetchPool("getYesterdayZTPool", apiDate, "zdp:desc"),
    fetchPool("getTopicZTPool", apiDate, "fbt:asc"),
    fetchPool("getTopicZBPool", apiDate, "fbt:asc"),
    fetchPool("getTopicDTPool", apiDate, "fund:asc"),
  ]);

  const requestedDate = formatQdate(apiDate);
  const serverLatestDate = zt.qdate || yzt.qdate;
  // 东财接口返回的 qdate 恒为最近已收盘交易日；仅当请求日期晚于 qdate（如盘前/周末）才对齐到 qdate
  const actualDate =
    serverLatestDate && requestedDate > serverLatestDate ? serverLatestDate : requestedDate;
  const yPool = yzt.pool;
  const ztPool = zt.pool;

  if (yPool.length === 0 && zt.tc === 0 && zb.tc === 0) {
    return null;
  }

  const ztCodes = new Set(ztPool.map((x) => x.c).filter((c): c is string => Boolean(c)));
  const yCount = yPool.length;
  const pctList = yPool.map((x) => Number(x.zdp)).filter((v) => Number.isFinite(v));
  const avgPct = pctList.length > 0 ? pctList.reduce((s, v) => s + v, 0) / pctList.length : null;
  const winCount = pctList.filter((v) => v > 0).length;
  const winRate = pctList.length > 0 ? (winCount / pctList.length) * 100 : null;
  const bigLossList = yPool.filter((x) => Number.isFinite(x.zdp) && Number(x.zdp) <= -5);
  const bigLossPct = yCount > 0 ? (bigLossList.length / yCount) * 100 : null;

  const consecPool = yPool.filter((x) => Number(x.ylbc ?? 0) >= 2);
  const consecPctList = consecPool.map((x) => Number(x.zdp)).filter((v) => Number.isFinite(v));
  const consecAvg =
    consecPctList.length > 0 ? consecPctList.reduce((s, v) => s + v, 0) / consecPctList.length : null;

  const promotedCount = yPool.filter((x) => x.c && ztCodes.has(x.c)).length;
  const promotionRate = yCount > 0 ? (promotedCount / yCount) * 100 : null;

  const todayZtCount = zt.tc || ztPool.length;
  const todayZbCount = zb.tc || zb.pool.length;
  const totalAttempt = todayZtCount + todayZbCount;
  const sealRate = totalAttempt > 0 ? (todayZtCount / totalAttempt) * 100 : null;
  const todayDtCount = dt.tc || dt.pool.length;
  const maxBoard = ztPool.reduce((m, x) => Math.max(m, Number(x.lbc ?? 1)), 0);

  const sortedByZdp = [...yPool]
    .filter((x) => x.n && Number.isFinite(x.zdp))
    .sort((a, b) => Number(b.zdp) - Number(a.zdp));

  const topPerformers = sortedByZdp
    .slice(0, 3)
    .map((x) => `${x.n}(${Number(x.ylbc ?? 1)}板,${formatSignedPct(Number(x.zdp))})`);

  const worstPerformers = [...sortedByZdp]
    .reverse()
    .filter((x) => Number(x.zdp) <= -3)
    .slice(0, 3)
    .map((x) => `${x.n}(${Number(x.ylbc ?? 1)}板,${formatSignedPct(Number(x.zdp))})`);

  return {
    date: actualDate,
    yesterdayZtCount: yCount,
    yesterdayZtAvgPct: avgPct,
    yesterdayZtWinRatePct: winRate,
    yesterdayZtBigLossCount: bigLossList.length,
    yesterdayZtBigLossPct: bigLossPct,
    yesterdayConsecCount: consecPool.length,
    yesterdayConsecAvgPct: consecAvg,
    promotedCount,
    promotionRatePct: promotionRate,
    todayZtCount,
    todayZbCount,
    sealRatePct: sealRate,
    todayDtCount,
    maxBoard,
    topPerformers,
    worstPerformers,
  };
}

interface IndexBkResult {
  item: SentimentSourceItem | null;
  dates: string[];
}

async function fetchEastmoneyBkIndex(bkCode: "BK0815" | "BK0816", name: string): Promise<IndexBkResult> {
  const url =
    `https://push2his.eastmoney.com/api/qt/stock/kline/get` +
    `?secid=90.${bkCode}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61` +
    `&klt=101&fqt=1&end=20500101&lmt=25`;
  try {
    const json = await fetchJsonWithRetry<{ data?: { klines?: string[] } }>(url, "https://quote.eastmoney.com/");
    const klines = json.data?.klines ?? [];
    if (klines.length === 0) return { item: null, dates: [] };

    const bars = klines
      .map((line) => {
        const parts = line.split(",");
        return {
          date: parts[0] ?? "",
          close: Number(parts[2]),
          pct1d: Number(parts[8]),
        };
      })
      .filter((b) => b.date && Number.isFinite(b.close));

    if (bars.length === 0) return { item: null, dates: [] };
    const latest = bars[bars.length - 1]!;
    const prev5 = bars.length >= 6 ? bars[bars.length - 6]! : bars[0]!;
    const prev20 = bars.length >= 21 ? bars[bars.length - 21]! : bars[0]!;
    const pct5 = prev5.close > 0 ? ((latest.close - prev5.close) / prev5.close) * 100 : null;
    const pct20 = prev20.close > 0 ? ((latest.close - prev20.close) / prev20.close) * 100 : null;
    const recent20 = bars.slice(-20);
    const ma20 = recent20.reduce((s, b) => s + b.close, 0) / recent20.length;
    const pos = latest.close >= ma20 ? "站上MA20" : "低于MA20";

    const content =
      `${name}(${bkCode}, ${latest.date}): 收${latest.close.toFixed(2)} | ` +
      `当日${formatSignedPct(Number.isFinite(latest.pct1d) ? latest.pct1d : null)} | ` +
      `5日${formatSignedPct(pct5)} | ${bars.length >= 21 ? "20日" : `${bars.length - 1}日`}${formatSignedPct(pct20)} | ` +
      `${pos}(MA20=${ma20.toFixed(2)})`;

    return {
      dates: bars.map((b) => b.date),
      item: {
        title: `东方财富 ${name}(${bkCode}) 多周期走势`,
        url: `https://quote.eastmoney.com/bk/90.${bkCode}.html`,
        content,
        raw: klines.slice(-5).join(" ; "),
      },
    };
  } catch (err) {
    console.error(`[sentiment] ${name}(${bkCode}) K线获取失败（非致命）: ${err instanceof Error ? err.message : err}`);
    return { item: null, dates: [] };
  }
}

/**
 * 抓取近 5 个交易日「昨日涨停表现 + 短线情绪广度」及 BK0815/BK0816 指数走势。
 * @param knownTradingDates 已知交易日序列（通常来自 SQLite limit_up），用于无须再额外请求行情日历即可覆盖近 5 天。
 */
export async function fetchAshareShortTermSentiment(
  knownTradingDates: string[] = [],
  lookbackDays = 5,
): Promise<AshareSentimentResult> {
  const [bk815, bk816] = await Promise.all([
    fetchEastmoneyBkIndex("BK0815", "昨日涨停指数"),
    fetchEastmoneyBkIndex("BK0816", "昨日连板指数"),
  ]);

  // 合并指数交易日、本地库交易日与上海当日日期（盘前/周末请求东财会自动对齐到最近已收盘交易日）
  const shanghaiToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
  }).format(new Date());
  const candidateDates = Array.from(
    new Set([shanghaiToday, ...bk815.dates, ...knownTradingDates].filter(Boolean)),
  )
    .sort((a, b) => b.localeCompare(a))
    .slice(0, lookbackDays + 2);

  const rawDays = await Promise.all(
    candidateDates.map((d) =>
      fetchDaySentiment(toApiDate(d)).catch((err) => {
        console.error(`[sentiment] ${d} 昨日涨停表现抓取失败: ${err instanceof Error ? err.message : err}`);
        return null;
      }),
    ),
  );

  // 按东财返回的真实 qdate 去重并降序取最近 lookbackDays 天
  const deduped = new Map<string, DailyAshareSentiment>();
  for (const day of rawDays) {
    if (!day) continue;
    if (!deduped.has(day.date)) {
      deduped.set(day.date, day);
    }
  }
  const days = Array.from(deduped.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, lookbackDays);

  const items: SentimentSourceItem[] = [];
  if (bk815.item) items.push(bk815.item);
  if (bk816.item) items.push(bk816.item);

  for (let i = 0; i < days.length; i += 1) {
    const d = days[i]!;
    const shortD = d.date.slice(5);
    const consecStr =
      d.yesterdayConsecCount > 0
        ? `昨日连板${d.yesterdayConsecCount}只均${formatSignedPct(d.yesterdayConsecAvgPct)}`
        : "昨日连板0只";
    const bigLossStr = `大面(≤-5%)${d.yesterdayZtBigLossCount}只(${d.yesterdayZtBigLossPct !== null ? d.yesterdayZtBigLossPct.toFixed(0) : "-"}%)`;
    const promoStr = `晋级${d.promotedCount}只(${d.promotionRatePct !== null ? d.promotionRatePct.toFixed(0) : "-"}%)`;
    const sealStr = `今日涨停${d.todayZtCount}/炸板${d.todayZbCount}(封板率${d.sealRatePct !== null ? d.sealRatePct.toFixed(0) : "-"}%)/跌停${d.todayDtCount}/最高${d.maxBoard}板`;

    let sampleStr = "";
    if (i === 0) {
      const parts: string[] = [];
      if (d.topPerformers.length > 0) parts.push(`领涨:${d.topPerformers.join("、")}`);
      if (d.worstPerformers.length > 0) parts.push(`大面:${d.worstPerformers.join("、")}`);
      if (parts.length > 0) sampleStr = ` | ${parts.join("；")}`;
    }

    const content =
      `${shortD} 短线情绪: 昨日涨停${d.yesterdayZtCount}只均${formatSignedPct(d.yesterdayZtAvgPct)}` +
      `(红盘率${d.yesterdayZtWinRatePct !== null ? d.yesterdayZtWinRatePct.toFixed(0) : "-"}%, ${bigLossStr}, ${promoStr}) | ` +
      `${consecStr} | ${sealStr}${sampleStr}`;

    items.push({
      title: `东方财富 A股短线情绪与昨日涨停表现 (${d.date})`,
      url: EASTMONEY_ZTB_URL,
      content,
      raw: JSON.stringify(d),
    });
  }

  return { days, items };
}
