import { DatabaseSync } from "node:sqlite";
import {
  getDatesMissingReasonInfo,
  getTradingDates,
  saveDayToDb,
  updateDayReasonInfo,
} from "./sqlite.ts";
import type { BlockResponse, LimitUpRow, PoolResponse, PoolStock } from "./types.ts";
import { boardCount, formatShanghaiTime, sealTimeBucket } from "./time-bucket.ts";

const HEADERS = {
  Accept: "application/json, text/plain, */*",
  Referer:
    "https://data.10jqka.com.cn/datacenterph/limitup/limtupInfo.html?client_userid=nM9Y3&back_source=hyperlink&share_hxapp=isc&fontzoom=no",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
};

const POOL_FIELDS =
  "199112,10,9001,330323,330324,330325,9002,330329,133971,133970,1968584,3475914,9003,9004";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function getJson(url: string): Promise<unknown> {
  console.log(`[jqka] GET ${url}`);
  const response = await fetch(url, { headers: HEADERS });
  const text = await response.text();
  console.log(`[jqka] HTTP ${response.status} bytes=${text.length}`);
  if (!response.ok) {
    console.error(`[jqka] 响应片段: ${text.slice(0, 200)}`);
    throw new Error(`同花顺 HTTP ${response.status}: ${url}`);
  }
  if (text.includes("<!DOCTYPE") || text.includes("<h1>")) {
    console.error(`[jqka] 返回 HTML: ${text.slice(0, 200)}`);
    throw new Error(`同花顺返回 HTML 而非 JSON: ${url}`);
  }
  return JSON.parse(text) as unknown;
}

function isPoolResponse(value: unknown): value is PoolResponse {
  return typeof value === "object" && value !== null && "status_code" in value;
}

function isBlockResponse(value: unknown): value is BlockResponse {
  return typeof value === "object" && value !== null && "status_code" in value;
}

/** 涨停池，按页拉全。接口单页 limit 与 kline_note 一致，默认 200。 */
export async function fetchLimitUpPool(date: string): Promise<PoolStock[]> {
  const apiDate = date.replace(/-/g, "");
  const stocks: PoolStock[] = [];
  let page = 1;
  const limit = 200;

  while (true) {
    const url =
      `https://data.10jqka.com.cn/dataapi/limit_up/limit_up_pool` +
      `?page=${page}&limit=${limit}&field=${POOL_FIELDS}` +
      `&filter=HS,GEM2STAR&order_field=330324&order_type=0&date=${apiDate}`;
    const payload = await getJson(url);
    if (!isPoolResponse(payload)) {
      throw new Error(`涨停池返回结构异常: ${date}`);
    }
    if (payload.status_code !== 0) {
      console.error(`[jqka] 涨停池 status_code=${payload.status_code} msg=${payload.status_msg ?? ""} date=${date}`);
      throw new Error(`涨停池失败 date=${date} status=${payload.status_code}`);
    }
    const info = payload.data?.info ?? [];
    const total = payload.data?.page?.total ?? info.length;
    console.log(`[jqka] 涨停池 ${date} page=${page} 本页=${info.length} 总计=${total}`);
    stocks.push(...info);
    if (info.length === 0 || stocks.length >= total) break;
    page += 1;
    await sleep(200);
  }

  return stocks;
}

export interface BlockTopStockInfo {
  sectors: string[];
  reasonInfo: string;
}

/** 板块涨停。接口固定返回热门板块，用来补所属板块与个股介绍说明（reason_info）。 */
export async function fetchBlockTopDetails(date: string): Promise<Map<string, BlockTopStockInfo>> {
  const apiDate = date.replace(/-/g, "");
  const url = `https://data.10jqka.com.cn/dataapi/limit_up/block_top?filter=HS,GEM2STAR&date=${apiDate}`;
  const payload = await getJson(url);
  if (!isBlockResponse(payload)) {
    throw new Error(`板块涨停返回结构异常: ${date}`);
  }
  if (payload.status_code !== 0) {
    console.error(`[jqka] 板块涨停 status_code=${payload.status_code} msg=${payload.status_msg ?? ""} date=${date}`);
    throw new Error(`板块涨停失败 date=${date} status=${payload.status_code}`);
  }
  const details = new Map<string, BlockTopStockInfo>();
  const blocks = payload.data ?? [];
  for (const block of blocks) {
    for (const stock of block.stock_list ?? []) {
      const entry = details.get(stock.code) ?? { sectors: [], reasonInfo: "" };
      if (!entry.sectors.includes(block.name)) entry.sectors.push(block.name);
      const info = (stock.reason_info ?? "").trim();
      if (info && !entry.reasonInfo) {
        entry.reasonInfo = info;
      }
      details.set(stock.code, entry);
    }
  }
  console.log(`[jqka] 板块涨停 ${date} 板块=${blocks.length} 覆盖股票=${details.size}`);
  return details;
}

/** 板块涨停。接口固定返回热门板块，用来补所属板块。 */
export async function fetchBlockTop(date: string): Promise<Map<string, string[]>> {
  const details = await fetchBlockTopDetails(date);
  const sectors = new Map<string, string[]>();
  for (const [code, info] of details.entries()) {
    sectors.set(code, info.sectors);
  }
  return sectors;
}

/** 腾讯财经·上证指数日K：取最近 count 个交易日（YYYY-MM-DD，升序）。 */
export async function fetchTencentTradingDates(count: number): Promise<string[]> {
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000001,day,,,${count},qfq`;
  console.log(`[tencent] GET ${url}`);
  const res = await fetch(url, {
    headers: { Referer: "https://gu.qq.com/", "User-Agent": HEADERS["User-Agent"] },
  });
  if (!res.ok) throw new Error(`腾讯日K HTTP ${res.status}`);
  const json = (await res.json()) as { data?: { sh000001?: { day?: string[][] } } };
  const klines = json.data?.sh000001?.day ?? [];
  if (klines.length === 0) throw new Error("腾讯日K返回为空");
  const dates = klines
    .map((row) => row[0])
    .filter((d): d is string => Boolean(d))
    .sort()
    .slice(-count);
  console.log(`[tencent] 交易日 ${dates[0]} ~ ${dates[dates.length - 1]} 共${dates.length}天`);
  return dates;
}

function toRow(
  date: string,
  stock: PoolStock,
  blockDetails: Map<string, BlockTopStockInfo>,
): LimitUpRow {
  const unix = Number(stock.first_limit_up_time);
  const sealTime = Number.isFinite(unix) && unix > 0 ? formatShanghaiTime(unix) : "";
  if (!sealTime) {
    console.error(`[jqka] ${date} ${stock.code} ${stock.name} 缺少 first_limit_up_time=${stock.first_limit_up_time}`);
  }
  const boards = stock.high_days ?? "";
  const count = boardCount(boards);
  if (count === 0) {
    console.error(`[jqka] ${date} ${stock.code} ${stock.name} 无法解析连板 high_days=${boards}`);
  }
  const detail = blockDetails.get(stock.code);
  const sectorNames = detail?.sectors ?? [];
  if (sectorNames.length === 0) {
    console.log(`[jqka] ${date} ${stock.code} ${stock.name} 不在热门板块列表里，所属板块为空`);
  }
  return {
    date,
    code: stock.code,
    name: stock.name,
    boards,
    boardCount: count,
    sealTime,
    sealBucket: sealTime ? sealTimeBucket(sealTime) : "",
    reason: (stock.reason_type ?? "").replace(/\s+/g, " ").trim(),
    sectors: sectorNames.join("、"),
    reasonInfo: detail?.reasonInfo ?? "",
  };
}

async function backfillReasonInfoForDates(db: DatabaseSync, dates: string[]): Promise<number> {
  const needDates = getDatesMissingReasonInfo(db, dates);
  if (needDates.length === 0) return 0;
  console.log(`[sync] 补齐 ${needDates.length} 个已有交易日的同花顺 block_top 个股介绍说明…`);
  let updated = 0;
  for (const date of needDates) {
    try {
      const details = await fetchBlockTopDetails(date);
      const reasonInfoByCode = new Map<string, string>();
      for (const [code, info] of details.entries()) {
        if (info.reasonInfo) reasonInfoByCode.set(code, info.reasonInfo);
      }
      updateDayReasonInfo(db, date, reasonInfoByCode);
      updated += 1;
      await sleep(150);
    } catch (err) {
      console.error(
        `[sync] ${date} 回填 block_top 个股说明失败（非致命）: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
  return updated;
}

/** 为库内最近 days 个交易日中缺失 reason_info 的记录回填 block_top 说明。 */
export async function backfillRecentReasonInfo(db: DatabaseSync, days: number): Promise<void> {
  const recentDates = getTradingDates(db).slice(-days);
  await backfillReasonInfoForDates(db, recentDates);
}

/**
 * 自动补齐 SQLite：以腾讯上证指数日K取最近 days 个交易日作为目标日历，
 * 与库内去重日期序列比对，缺失的日期（含区间中部空洞与新增日期）全部补拉。
 * 库内存全量涨停（不过滤板数），统计口径在查询时过滤。
 */
export async function syncMissingDays(db: DatabaseSync, days: number): Promise<void> {
  const target = await fetchTencentTradingDates(days);
  const have = new Set(getTradingDates(db));
  const missing = target.filter((d) => !have.has(d));
  console.log(`[sync] 目标 ${target[0]} ~ ${target[target.length - 1]} 共${target.length}个交易日，库内已有 ${target.length - missing.length}，待补 ${missing.length}`);
  let saved = 0;

  for (const date of missing) {
    const stocks = await fetchLimitUpPool(date);
    await sleep(200);
    if (stocks.length === 0) {
      console.log(`[sync] ${date} 在交易日历内但涨停池为空，跳过`);
      continue;
    }
    const blockDetails = await fetchBlockTopDetails(date);
    const seen = new Set<string>();
    const rows: LimitUpRow[] = [];
    for (const stock of stocks) {
      if (seen.has(stock.code)) {
        console.log(`[jqka] ${date} 重复股票 ${stock.code}，跳过`);
        continue;
      }
      seen.add(stock.code);
      rows.push(toRow(date, stock, blockDetails));
    }
    saveDayToDb(db, date, rows);
    saved += 1;
    console.log(`[sync] ${date} 落库 ${rows.length} 只涨停`);
    await sleep(200);
  }

  await backfillReasonInfoForDates(db, target);

  console.log(`[sync] 补齐完成：本次落库 ${saved} 个交易日`);
}
