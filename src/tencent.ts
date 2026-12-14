export type KLinePeriod = "day" | "week" | "month";

export interface KLineBar {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
}

const TENCENT_HEADERS = {
  Referer: "https://gu.qq.com/",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
};

/** 将 6 位 A 股代码转为腾讯行情代码（sh / sz / bj）。 */
export function toTencentSymbol(code: string): string {
  const trimmed = code.trim();
  if (/^(sh|sz|bj)\d{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (trimmed.startsWith("6")) return `sh${trimmed}`;
  if (trimmed.startsWith("0") || trimmed.startsWith("3")) return `sz${trimmed}`;
  if (trimmed.startsWith("4") || trimmed.startsWith("8") || trimmed.startsWith("9")) return `bj${trimmed}`;
  throw new Error(`无法识别的股票代码前缀: ${code}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseBars(raw: unknown): KLineBar[] {
  if (!Array.isArray(raw)) return [];
  const byDate = new Map<string, KLineBar>();
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 5) continue;
    const date = String(item[0] ?? "");
    const open = Number(item[1]);
    const close = Number(item[2]);
    const high = Number(item[3]);
    const low = Number(item[4]);
    const volume = item.length >= 6 ? Number(item[5]) : 0;
    if (!date || !Number.isFinite(open) || open <= 0) continue;
    if (!Number.isFinite(close) || !Number.isFinite(high) || !Number.isFinite(low)) continue;
    byDate.set(date, {
      date,
      open,
      close,
      high,
      low,
      volume: Number.isFinite(volume) ? volume : 0,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 拉取腾讯财经前复权（qfq）日/周/月 K 线，按日期升序返回。
 * 某些无除权记录或次新股接口可能返回不带 qfq 前缀的字段，自动回退兼容。
 */
export async function fetchTencentKLine(
  code: string,
  period: KLinePeriod,
  count = 8,
  retries = 3,
): Promise<KLineBar[]> {
  const symbol = toTencentSymbol(code);
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},${period},,,${count},qfq`;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: TENCENT_HEADERS,
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        code?: number;
        data?: Record<string, Record<string, unknown>>;
      };
      const stockData = json.data?.[symbol];
      if (!stockData) return [];
      const raw = stockData[`qfq${period}`] ?? stockData[period];
      return parseBars(raw);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await sleep(600 * attempt);
      }
    }
  }
  throw new Error(`腾讯 ${period} K 线拉取失败 (${symbol}): ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

export interface MultiPeriodKLines {
  day: KLineBar[];
  week: KLineBar[];
  month: KLineBar[];
}

export async function fetchStockMultiPeriodKLines(code: string, count = 8): Promise<MultiPeriodKLines> {
  // 单股内串行拉取日/周/月，避免与外层并发叠加触发腾讯接口限流（HTTP 501）
  const day = await fetchTencentKLine(code, "day", count, 5);
  const week = await fetchTencentKLine(code, "week", count, 5);
  const month = await fetchTencentKLine(code, "month", count, 5);
  return { day, week, month };
}
