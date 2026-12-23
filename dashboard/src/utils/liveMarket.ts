export type LiveKLinePeriod = 'day' | 'week' | 'month';
export type ChartPeriod = 'minute' | LiveKLinePeriod;

export interface LiveKLineBar {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
}

export interface LiveQuote {
  symbol: string;
  name: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  changePct: number;
  volumeHands: number;
  amountWan: number;
  turnoverRate: number | null;
  timeText: string;
  marketStatus: string;
  isTrading: boolean;
}

export interface LiveMinutePoint {
  hhmm: string;
  /** 伪 UTC 时间戳（按北京时间直接映射为 UTC，确保图表坐标轴恒定展示北京时间） */
  time: number;
  price: number;
  avgPrice: number | null;
  volumeHands: number;
}

export interface LiveKLineResult {
  bars: LiveKLineBar[];
  quote: LiveQuote | null;
  fetchedAt: number;
}

export interface LiveMinuteResult {
  date: string;
  prevClose: number;
  points: LiveMinutePoint[];
  quote: LiveQuote | null;
  fetchedAt: number;
}

const DEFAULT_COUNTS: Record<LiveKLinePeriod, number> = {
  day: 180,
  week: 100,
  month: 60,
};

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const klineCache = new Map<string, CacheEntry<LiveKLineResult>>();
const minuteCache = new Map<string, CacheEntry<LiveMinuteResult>>();

/** 同步读取未过期的 K 线内存缓存（用于切换回已查看个股时零闪烁渲染）。 */
export function getCachedLiveKLines(
  code: string,
  period: LiveKLinePeriod,
  count?: number,
): LiveKLineResult | null {
  const symbol = toTencentSymbol(code);
  const resolvedCount = count ?? DEFAULT_COUNTS[period];
  const cached = klineCache.get(`${symbol}:${period}:${resolvedCount}`);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  return null;
}

/** 同步读取未过期的分时内存缓存。 */
export function getCachedLiveMinute(code: string): LiveMinuteResult | null {
  const symbol = toTencentSymbol(code);
  const cached = minuteCache.get(`${symbol}:minute`);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  return null;
}

/** 将 6 位 A 股代码转为腾讯行情代码（sh / sz / bj）。 */
export function toTencentSymbol(code: string): string {
  const trimmed = code.trim();
  if (/^(sh|sz|bj)\d{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (trimmed.startsWith('6')) return `sh${trimmed}`;
  if (trimmed.startsWith('0') || trimmed.startsWith('3')) return `sz${trimmed}`;
  if (trimmed.startsWith('4') || trimmed.startsWith('8') || trimmed.startsWith('9')) {
    return `bj${trimmed}`;
  }
  return `sh${trimmed}`;
}

/** 判断当前是否处于 A 股交易时段（北京时间周一至周五 09:15–11:35 / 12:55–15:05）。 */
export function isAShareTradingSession(now = new Date()): boolean {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  const bj = new Date(utcMs + 8 * 3600_000);
  const day = bj.getDay();
  if (day === 0 || day === 6) return false;
  const hhmm = bj.getHours() * 100 + bj.getMinutes();
  return (hhmm >= 915 && hhmm <= 1135) || (hhmm >= 1255 && hhmm <= 1505);
}

function getCacheTtlMs(): number {
  return isAShareTradingSession() ? 10_000 : 120_000;
}

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function formatQuoteTime(raw: string): string {
  const cleaned = raw.replace(/\D/g, '');
  if (cleaned.length >= 14) {
    return `${cleaned.slice(4, 6)}-${cleaned.slice(6, 8)} ${cleaned.slice(8, 10)}:${cleaned.slice(10, 12)}:${cleaned.slice(12, 14)}`;
  }
  if (cleaned.length >= 12) {
    return `${cleaned.slice(4, 6)}-${cleaned.slice(6, 8)} ${cleaned.slice(8, 10)}:${cleaned.slice(10, 12)}`;
  }
  return raw;
}

function parseMarketStatus(marketRaw: unknown, symbol: string): { text: string; isTrading: boolean } {
  const line = Array.isArray(marketRaw) ? String(marketRaw[0] ?? '') : '';
  const prefix = symbol.startsWith('sz') ? 'SZ_' : 'SH_';
  const match = line.match(new RegExp(`${prefix}(?:open|close)_([^|]+)`));
  if (match && match[1]) {
    const text = match[1].trim();
    return { text, isTrading: text.includes('交易中') };
  }
  const trading = isAShareTradingSession();
  return { text: trading ? '交易中' : '已收盘', isTrading: trading };
}

function parseQuote(qtObj: unknown, symbol: string): LiveQuote | null {
  if (!qtObj || typeof qtObj !== 'object') return null;
  const rec = qtObj as Record<string, unknown>;
  const arr = rec[symbol];
  if (!Array.isArray(arr) || arr.length < 38) return null;

  const price = toFiniteNumber(arr[3]);
  const prevClose = toFiniteNumber(arr[4]);
  if (price === null || price <= 0 || prevClose === null || prevClose <= 0) return null;

  const open = toFiniteNumber(arr[5]) ?? price;
  const volumeHands = toFiniteNumber(arr[6]) ?? 0;
  const change = toFiniteNumber(arr[31]) ?? price - prevClose;
  const changePct = toFiniteNumber(arr[32]) ?? ((price - prevClose) / prevClose) * 100;
  const high = toFiniteNumber(arr[33]) ?? Math.max(open, price);
  const low = toFiniteNumber(arr[34]) ?? Math.min(open, price);
  const amountWan = toFiniteNumber(arr[37]) ?? 0;
  const turnoverRate = toFiniteNumber(arr[38]);
  const timeText = formatQuoteTime(String(arr[30] ?? ''));
  const { text: marketStatus, isTrading } = parseMarketStatus(rec.market, symbol);

  return {
    symbol,
    name: String(arr[1] ?? ''),
    price,
    prevClose,
    open,
    high,
    low,
    change,
    changePct,
    volumeHands,
    amountWan,
    turnoverRate,
    timeText,
    marketStatus,
    isTrading,
  };
}

function parseBars(raw: unknown): LiveKLineBar[] {
  if (!Array.isArray(raw)) return [];
  const byDate = new Map<string, LiveKLineBar>();
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 5) continue;
    const date = String(item[0] ?? '').trim();
    const open = Number(item[1]);
    const close = Number(item[2]);
    const high = Number(item[3]);
    const low = Number(item[4]);
    const volume = item.length >= 6 ? Number(item[5]) : 0;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!Number.isFinite(open) || open <= 0) continue;
    if (!Number.isFinite(close) || !Number.isFinite(high) || !Number.isFinite(low)) continue;
    byDate.set(date, {
      date,
      open,
      close,
      high,
      low,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function parseDateYmd(raw: string): [number, number, number] | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8) return null;
  const y = Number(digits.slice(0, 4));
  const m = Number(digits.slice(4, 6));
  const d = Number(digits.slice(6, 8));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return [y, m, d];
}

/**
 * 浏览器直连腾讯财经获取前复权日/周/月 K 线与实时报价。
 * 使用简单 GET 请求（不附加自定义请求头），避免触发 CORS 预检。
 */
export async function fetchLiveKLines(
  code: string,
  period: LiveKLinePeriod,
  options?: { count?: number; force?: boolean; signal?: AbortSignal },
): Promise<LiveKLineResult> {
  const symbol = toTencentSymbol(code);
  const count = options?.count ?? DEFAULT_COUNTS[period];
  const cacheKey = `${symbol}:${period}:${count}`;

  if (!options?.force) {
    const cached = klineCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${encodeURIComponent(`${symbol},${period},,,${count},qfq`)}`;
  const res = await fetch(url, {
    method: 'GET',
    mode: 'cors',
    signal: options?.signal,
  });
  if (!res.ok) {
    throw new Error(`行情接口返回 HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    code?: number;
    data?: Record<string, Record<string, unknown>>;
  };
  const stockData = json.data?.[symbol];
  if (!stockData) {
    throw new Error('未返回该标的 K 线数据');
  }

  const rawBars = stockData[`qfq${period}`] ?? stockData[period];
  const bars = parseBars(rawBars);
  const quote = parseQuote(stockData.qt, symbol);

  const result: LiveKLineResult = {
    bars,
    quote,
    fetchedAt: Date.now(),
  };

  if (bars.length > 0 || quote) {
    klineCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + getCacheTtlMs(),
    });
  }

  return result;
}

/**
 * 浏览器直连腾讯财经获取当日实时分时走势与实时报价。
 */
export async function fetchLiveMinute(
  code: string,
  options?: { force?: boolean; signal?: AbortSignal },
): Promise<LiveMinuteResult> {
  const symbol = toTencentSymbol(code);
  const cacheKey = `${symbol}:minute`;

  if (!options?.force) {
    const cached = minuteCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${encodeURIComponent(symbol)}`;
  const res = await fetch(url, {
    method: 'GET',
    mode: 'cors',
    signal: options?.signal,
  });
  if (!res.ok) {
    throw new Error(`分时接口返回 HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    code?: number;
    data?: Record<string, Record<string, unknown>>;
  };
  const stockData = json.data?.[symbol];
  if (!stockData) {
    throw new Error('未返回该标的分时数据');
  }

  const quote = parseQuote(stockData.qt, symbol);
  const minuteWrap = stockData.data as { date?: string; data?: unknown[] } | undefined;
  const rawList = Array.isArray(minuteWrap?.data) ? minuteWrap.data : [];
  const rawDate = String(minuteWrap?.date ?? '');
  const ymd = parseDateYmd(rawDate) ?? (() => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()] as [number, number, number];
  })();
  const dateStr = `${ymd[0]}-${String(ymd[1]).padStart(2, '0')}-${String(ymd[2]).padStart(2, '0')}`;

  const points: LiveMinutePoint[] = [];
  let prevCumVol = 0;
  let lastTime = -1;

  for (const row of rawList) {
    if (typeof row !== 'string') continue;
    const parts = row.trim().split(/\s+/);
    if (parts.length < 3) continue;
    const hhmmRaw = parts[0];
    if (!/^\d{4}$/.test(hhmmRaw)) continue;

    const hhmmNum = Number(hhmmRaw);
    // 过滤 15:00 之后的盘后定价交易数据，保持 A 股标准 09:30–15:00 分时视图
    if (hhmmNum > 1500) continue;

    const hh = Number(hhmmRaw.slice(0, 2));
    const mm = Number(hhmmRaw.slice(2, 4));
    const price = Number(parts[1]);
    const cumVol = Number(parts[2]);
    const cumAmt = parts.length >= 4 ? Number(parts[3]) : NaN;
    if (!Number.isFinite(price) || price <= 0) continue;

    const time = Math.floor(Date.UTC(ymd[0], ymd[1] - 1, ymd[2], hh, mm, 0) / 1000);
    if (time <= lastTime) continue;
    lastTime = time;

    const deltaVol = Number.isFinite(cumVol) ? Math.max(0, cumVol - prevCumVol) : 0;
    if (Number.isFinite(cumVol)) {
      prevCumVol = cumVol;
    }

    let avgPrice: number | null = null;
    if (Number.isFinite(cumAmt) && cumAmt > 0 && Number.isFinite(cumVol) && cumVol > 0) {
      const candidate = cumAmt / (cumVol * 100);
      if (Number.isFinite(candidate) && Math.abs(candidate - price) / price < 0.25) {
        avgPrice = Number(candidate.toFixed(3));
      }
    }

    points.push({
      hhmm: `${hhmmRaw.slice(0, 2)}:${hhmmRaw.slice(2, 4)}`,
      time,
      price,
      avgPrice,
      volumeHands: deltaVol,
    });
  }

  const prevClose = quote?.prevClose ?? points[0]?.price ?? 0;
  const result: LiveMinuteResult = {
    date: dateStr,
    prevClose,
    points,
    quote,
    fetchedAt: Date.now(),
  };

  if (points.length > 0 || quote) {
    minuteCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + getCacheTtlMs(),
    });
  }

  return result;
}
