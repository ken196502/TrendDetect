import type { LimitUpRow } from "./types.ts";

/**
 * 东方财富龙虎榜（https://data.eastmoney.com/stock/tradedetail.html）
 * 数据抓取、清洗（去重/剥离三日榜重复/解析解读列与拉萨散户席位）与主力控盘度评判模块。
 */

const EASTMONEY_LHB_API = "https://datacenter-web.eastmoney.com/api/data/v1/get";
export const EASTMONEY_LHB_PAGE_URL = "https://data.eastmoney.com/stock/tradedetail.html";

const LHB_HEADERS = {
  Referer: EASTMONEY_LHB_PAGE_URL,
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
};

export type LhbSignalType =
  | "multi_inst_buy"
  | "top1_buy"
  | "single_inst_buy"
  | "hot_money_buy"
  | "lhasa_sell"
  | "normal_buy"
  | "main_t"
  | "unknown"
  | "normal_sell"
  | "hot_money_sell"
  | "lhasa_buy"
  | "top1_sell"
  | "inst_sell";

export type ControlLevel = "强控盘" | "较强控盘" | "中性分歧" | "筹码发散" | "主力派发";

export interface RawEastmoneyLhbRow {
  TRADE_DATE?: string;
  SECURITY_CODE?: string;
  SECURITY_NAME_ABBR?: string;
  EXPLAIN?: string;
  EXPLANATION?: string;
  BILLBOARD_NET_AMT?: number | null;
  BILLBOARD_BUY_AMT?: number | null;
  BILLBOARD_SELL_AMT?: number | null;
  BILLBOARD_DEAL_AMT?: number | null;
  DEAL_NET_RATIO?: number | null;
  DEAL_AMOUNT_RATIO?: number | null;
  TURNOVERRATE?: number | null;
  CHANGE_RATE?: number | null;
  CLOSE_PRICE?: number | null;
}

export interface ParsedExplain {
  raw: string;
  /** 清洗后的核心解读标签（去除尾部“，成功率XX%”） */
  label: string;
  /** 东财统计的历史成功率（百分比数值，如 50.53） */
  successRate: number | null;
  signalType: LhbSignalType;
  /** 涉及机构家数（仅机构买入/卖出时 > 0） */
  instCount: number;
  /** 是否为西藏/拉萨东财散户席位 */
  isLhasaRetail: boolean;
  /** 标准化中文判读标签 */
  signalTag: string;
}

export interface CleanedLhbRecord {
  date: string;
  code: string;
  name: string;
  /** 是否仅来自三日累计榜 */
  isThreeDayOnly: boolean;
  /** 当日是否同时触发三日榜 */
  hasThreeDay: boolean;
  /** 合并去重后的上榜原因 */
  reasons: string[];
  explain: ParsedExplain;
  /** 龙虎榜净买额（元） */
  netAmt: number;
  /** 龙虎榜买入额（元） */
  buyAmt: number;
  /** 龙虎榜卖出额（元） */
  sellAmt: number;
  /** 龙虎榜净买额占总成交额比（%） */
  netRatio: number;
  /** 龙虎榜总成交占比（%） */
  amountRatio: number;
  /** 换手率（%） */
  turnoverRate: number;
  /** 涨跌幅（%） */
  changeRate: number;
  /** 主力控盘度得分（0-100） */
  controlScore: number;
  /** 主力控盘度等级 */
  controlLevel: ControlLevel;
  /** 1-5 分评级 */
  rating: 1 | 2 | 3 | 4 | 5;
  /** 资金行为备注（例如“机构买入但整体净卖出分歧”） */
  note: string;
  /** 东方财富个股龙虎榜页链接 */
  detailUrl: string;
}

export interface StockLhbControl {
  /** 近窗期内上榜天数（已按日去重） */
  appearances: number;
  latestDate: string;
  /** 最新一次上榜清洗后的解读标签（如“3家机构买入”） */
  latestExplain: string;
  /** 标准化信号标签（如“多机构买入”、“拉萨散户接盘”） */
  latestSignalTag: string;
  latestSignalType: LhbSignalType;
  latestSuccessRate: number | null;
  /** 窗口内累计龙虎榜净买额（万元） */
  totalNetAmtWan: number;
  /** 最近一次净买占比（%） */
  latestNetRatio: number;
  /** 综合主力控盘度得分（0-100） */
  controlScore: number;
  /** 主力控盘度等级 */
  controlLevel: ControlLevel;
  /** 1-5 档控盘评级 */
  rating: 1 | 2 | 3 | 4 | 5;
  note: string;
  detailUrl: string;
}

export interface SectorLhbSummary {
  sector: string;
  stockCount: number;
  appearances: number;
  avgControlScore: number;
  totalNetAmtYi: number;
  instBuyCount: number;
  hotMoneyOrTop1BuyCount: number;
  mainTCount: number;
  lhasaRetailBuyCount: number;
  sellOrDistributeCount: number;
  topStocks: Array<{
    code: string;
    name: string;
    date: string;
    explain: string;
    signalTag: string;
    netAmtWan: number;
    controlScore: number;
    controlLevel: ControlLevel;
  }>;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function toNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function isThreeDayReason(reason: string): boolean {
  return /连续三个交易日|三个交易日内/.test(reason);
}

/** 解析并清洗东财龙虎榜“解读”列（EXPLAIN）。 */
export function parseLhbExplain(rawExplain: unknown): ParsedExplain {
  const raw = String(rawExplain ?? "").trim();
  if (!raw) {
    return {
      raw: "",
      label: "无解读",
      successRate: null,
      signalType: "unknown",
      instCount: 0,
      isLhasaRetail: false,
      signalTag: "无解读",
    };
  }

  const rateMatch = raw.match(/[，,]\s*成功率\s*([\d.]+)%/);
  const successRate = rateMatch?.[1] ? Number(rateMatch[1]) : null;
  const label = raw.replace(/[，,]\s*成功率\s*[\d.]+%.*$/, "").trim() || "无解读";

  const instBuy = label.match(/^(\d+)家机构买入$/);
  if (instBuy?.[1]) {
    const instCount = Number(instBuy[1]);
    return {
      raw,
      label,
      successRate,
      signalType: instCount >= 2 ? "multi_inst_buy" : "single_inst_buy",
      instCount,
      isLhasaRetail: false,
      signalTag: instCount >= 2 ? `${instCount}家机构共振买` : "单机构买入",
    };
  }

  const instSell = label.match(/^(\d+)家机构卖出$/);
  if (instSell?.[1]) {
    const instCount = Number(instSell[1]);
    return {
      raw,
      label,
      successRate,
      signalType: "inst_sell",
      instCount,
      isLhasaRetail: false,
      signalTag: `${instCount}家机构卖出`,
    };
  }

  if (label === "买一主买") {
    return {
      raw,
      label,
      successRate,
      signalType: "top1_buy",
      instCount: 0,
      isLhasaRetail: false,
      signalTag: "买一强势主买",
    };
  }

  if (label === "卖一主卖") {
    return {
      raw,
      label,
      successRate,
      signalType: "top1_sell",
      instCount: 0,
      isLhasaRetail: false,
      signalTag: "卖一集中主卖",
    };
  }

  if (label === "主力做T") {
    return {
      raw,
      label,
      successRate,
      signalType: "main_t",
      instCount: 0,
      isLhasaRetail: false,
      signalTag: "主力做T分歧",
    };
  }

  if (/^西藏.*资金买入$/.test(label)) {
    return {
      raw,
      label,
      successRate,
      signalType: "lhasa_buy",
      instCount: 0,
      isLhasaRetail: true,
      signalTag: "拉萨散户接盘",
    };
  }

  if (/^西藏.*资金卖出$/.test(label)) {
    return {
      raw,
      label,
      successRate,
      signalType: "lhasa_sell",
      instCount: 0,
      isLhasaRetail: true,
      signalTag: "拉萨散户交筹",
    };
  }

  if (label === "普通席位买入") {
    return {
      raw,
      label,
      successRate,
      signalType: "normal_buy",
      instCount: 0,
      isLhasaRetail: false,
      signalTag: "普通席位买入",
    };
  }

  if (label === "普通席位卖出") {
    return {
      raw,
      label,
      successRate,
      signalType: "normal_sell",
      instCount: 0,
      isLhasaRetail: false,
      signalTag: "普通席位卖出",
    };
  }

  const regionBuy = label.match(/^(.+?)资金买入$/);
  if (regionBuy?.[1]) {
    return {
      raw,
      label,
      successRate,
      signalType: "hot_money_buy",
      instCount: 0,
      isLhasaRetail: false,
      signalTag: `${regionBuy[1]}游资主买`,
    };
  }

  const regionSell = label.match(/^(.+?)资金卖出$/);
  if (regionSell?.[1]) {
    return {
      raw,
      label,
      successRate,
      signalType: "hot_money_sell",
      instCount: 0,
      isLhasaRetail: false,
      signalTag: `${regionSell[1]}游资卖出`,
    };
  }

  return {
    raw,
    label,
    successRate,
    signalType: "unknown",
    instCount: 0,
    isLhasaRetail: false,
    signalTag: label,
  };
}

export function scoreToControlLevel(score: number): { level: ControlLevel; rating: 1 | 2 | 3 | 4 | 5 } {
  if (score >= 75) return { level: "强控盘", rating: 5 };
  if (score >= 60) return { level: "较强控盘", rating: 4 };
  if (score >= 45) return { level: "中性分歧", rating: 3 };
  if (score >= 30) return { level: "筹码发散", rating: 2 };
  return { level: "主力派发", rating: 1 };
}

/** 结合清洗后的“解读”列、净买占比、净买额与成功率评判单日主力控盘度（0-100）。 */
export function evaluateRecordControl(
  explain: ParsedExplain,
  netAmt: number,
  netRatio: number,
): { controlScore: number; controlLevel: ControlLevel; rating: 1 | 2 | 3 | 4 | 5; note: string } {
  let base: number;
  switch (explain.signalType) {
    case "multi_inst_buy":
      base = 80 + Math.min(10, (explain.instCount - 2) * 4);
      break;
    case "top1_buy":
      base = 78;
      break;
    case "single_inst_buy":
      base = 72;
      break;
    case "hot_money_buy":
      base = 68;
      break;
    case "lhasa_sell":
      base = 62;
      break;
    case "normal_buy":
      base = 54;
      break;
    case "main_t":
      base = 50;
      break;
    case "unknown":
      base = 48;
      break;
    case "normal_sell":
      base = 38;
      break;
    case "hot_money_sell":
      base = 32;
      break;
    case "lhasa_buy":
      base = 28;
      break;
    case "top1_sell":
      base = 24;
      break;
    case "inst_sell":
      base = Math.max(12, 28 - Math.max(0, explain.instCount - 1) * 5);
      break;
  }

  // 1. 龙虎榜净买占比交叉校验（防止“机构买入但整体大幅净流出”误判）
  let ratioAdj = 0;
  if (netRatio >= 10) ratioAdj = 10;
  else if (netRatio >= 5) ratioAdj = 6;
  else if (netRatio > 0) ratioAdj = 3;
  else if (netRatio <= -10) ratioAdj = -12;
  else if (netRatio <= -5) ratioAdj = -8;
  else if (netRatio < 0) ratioAdj = -4;

  // 2. 东财历史成功率微调
  let rateAdj = 0;
  if (explain.successRate !== null) {
    if (explain.successRate >= 50) rateAdj = 5;
    else if (explain.successRate >= 42) rateAdj = 2;
    else if (explain.successRate < 30) rateAdj = -4;
  }

  const notes: string[] = [];
  const isBuySignal =
    explain.signalType === "multi_inst_buy" ||
    explain.signalType === "single_inst_buy" ||
    explain.signalType === "top1_buy" ||
    explain.signalType === "hot_money_buy";
  const isSellSignal =
    explain.signalType === "inst_sell" ||
    explain.signalType === "top1_sell" ||
    explain.signalType === "hot_money_sell";

  let contradictionAdj = 0;
  if (isBuySignal && netAmt < 0) {
    contradictionAdj = -10;
    notes.push("解读偏买但龙虎榜整体净卖出(分歧)");
  } else if (isSellSignal && netAmt > 0 && netRatio >= 3) {
    contradictionAdj = 6;
    notes.push("虽有席位卖出但整体净买入承接");
  } else if (explain.isLhasaRetail && explain.signalType === "lhasa_buy") {
    notes.push("东财拉萨散户主买，筹码偏散");
  } else if (explain.isLhasaRetail && explain.signalType === "lhasa_sell" && netAmt > 0) {
    ratioAdj += 4;
    notes.push("散户交筹且整体净买入，筹码向主力集中");
  }

  const controlScore = round1(clamp(base + ratioAdj + rateAdj + contradictionAdj, 0, 100));
  const { level, rating } = scoreToControlLevel(controlScore);
  return {
    controlScore,
    controlLevel: level,
    rating,
    note: notes.join("；"),
  };
}

/**
 * 清洗原始龙虎榜数据：
 * 1. 按 (date, code) 合并同一日因多个异动条件重复上榜的记录；
 * 2. 优先取当日单日榜作为主信号，三日榜仅作为补充或兜底；
 * 3. 解析“解读”列并完成主力控盘度评分。
 */
export function cleanLhbRows(rawRows: RawEastmoneyLhbRow[]): CleanedLhbRecord[] {
  const grouped = new Map<string, RawEastmoneyLhbRow[]>();

  for (const row of rawRows) {
    const date = String(row.TRADE_DATE ?? "").slice(0, 10);
    const code = String(row.SECURITY_CODE ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{6}$/.test(code)) continue;
    const key = `${date}_${code}`;
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }

  const cleaned: CleanedLhbRecord[] = [];
  for (const group of grouped.values()) {
    const singleDay = group.filter((r) => !isThreeDayReason(String(r.EXPLANATION ?? "")));
    const threeDay = group.filter((r) => isThreeDayReason(String(r.EXPLANATION ?? "")));
    const candidates = singleDay.length > 0 ? singleDay : threeDay;

    // 同一天多条单日记录通常金额相同，优先取含非空 EXPLAIN 且成交额更大的记录
    const primary = [...candidates].sort((a, b) => {
      const aHas = String(a.EXPLAIN ?? "").trim() ? 1 : 0;
      const bHas = String(b.EXPLAIN ?? "").trim() ? 1 : 0;
      if (bHas !== aHas) return bHas - aHas;
      return Math.abs(toNum(b.BILLBOARD_DEAL_AMT)) - Math.abs(toNum(a.BILLBOARD_DEAL_AMT));
    })[0]!;

    const date = String(primary.TRADE_DATE ?? "").slice(0, 10);
    const code = String(primary.SECURITY_CODE ?? "").trim();
    const name = String(primary.SECURITY_NAME_ABBR ?? "").trim() || code;
    const reasons = Array.from(
      new Set(group.map((r) => String(r.EXPLANATION ?? "").trim()).filter(Boolean)),
    );
    const explain = parseLhbExplain(primary.EXPLAIN);
    const netAmt = toNum(primary.BILLBOARD_NET_AMT);
    const buyAmt = toNum(primary.BILLBOARD_BUY_AMT);
    const sellAmt = toNum(primary.BILLBOARD_SELL_AMT);
    const netRatio = toNum(primary.DEAL_NET_RATIO);
    const amountRatio = toNum(primary.DEAL_AMOUNT_RATIO);
    const turnoverRate = toNum(primary.TURNOVERRATE);
    const changeRate = toNum(primary.CHANGE_RATE);

    const evaluation = evaluateRecordControl(explain, netAmt, netRatio);
    cleaned.push({
      date,
      code,
      name,
      isThreeDayOnly: singleDay.length === 0,
      hasThreeDay: threeDay.length > 0,
      reasons,
      explain,
      netAmt,
      buyAmt,
      sellAmt,
      netRatio: round1(netRatio),
      amountRatio: round1(amountRatio),
      turnoverRate: round1(turnoverRate),
      changeRate: round1(changeRate),
      controlScore: evaluation.controlScore,
      controlLevel: evaluation.controlLevel,
      rating: evaluation.rating,
      note: evaluation.note,
      detailUrl: `https://data.eastmoney.com/stock/lhb,${date},${code}.html`,
    });
  }

  return cleaned.sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return b.controlScore - a.controlScore;
  });
}

/**
 * 从东方财富拉取最近 tradingDays 个交易日的全市场龙虎榜数据并清洗。
 * 默认按页拉取（每页 500 条），凑够目标交易日数即停止，通常 1-2 次请求完成。
 */
export async function fetchRecentLhbRecords(tradingDays = 10, maxPages = 6): Promise<CleanedLhbRecord[]> {
  const rawAll: RawEastmoneyLhbRow[] = [];
  const seenDates = new Set<string>();

  for (let page = 1; page <= maxPages; page += 1) {
    const params = new URLSearchParams({
      sortColumns: "TRADE_DATE,SECURITY_CODE",
      sortTypes: "-1,1",
      pageSize: "500",
      pageNumber: String(page),
      reportName: "RPT_DAILYBILLBOARD_DETAILSNEW",
      columns:
        "TRADE_DATE,SECURITY_CODE,SECURITY_NAME_ABBR,EXPLAIN,EXPLANATION,BILLBOARD_NET_AMT,BILLBOARD_BUY_AMT,BILLBOARD_SELL_AMT,BILLBOARD_DEAL_AMT,DEAL_NET_RATIO,DEAL_AMOUNT_RATIO,TURNOVERRATE,CHANGE_RATE,CLOSE_PRICE",
      source: "WEB",
      client: "WEB",
    });

    const res = await fetch(`${EASTMONEY_LHB_API}?${params.toString()}`, {
      headers: LHB_HEADERS,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`东方财富龙虎榜 HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      success?: boolean;
      result?: { data?: RawEastmoneyLhbRow[]; pages?: number };
    };
    const list = json.result?.data ?? [];
    if (list.length === 0) break;

    for (const row of list) {
      const d = String(row.TRADE_DATE ?? "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        seenDates.add(d);
      }
      rawAll.push(row);
    }

    if (seenDates.size > tradingDays) break;
    const totalPages = json.result?.pages ?? page;
    if (page >= totalPages) break;
  }

  const targetDates = new Set(
    Array.from(seenDates)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, tradingDays),
  );
  const filtered = rawAll.filter((r) => targetDates.has(String(r.TRADE_DATE ?? "").slice(0, 10)));
  return cleanLhbRows(filtered);
}

/** 将清洗后的龙虎榜记录按个股聚合，生成每只股票的主力控盘度摘要（近端权重更高）。 */
export function aggregateLhbByStock(records: CleanedLhbRecord[]): Map<string, StockLhbControl> {
  const byCode = new Map<string, CleanedLhbRecord[]>();
  for (const r of records) {
    const list = byCode.get(r.code) ?? [];
    list.push(r);
    byCode.set(r.code, list);
  }

  const result = new Map<string, StockLhbControl>();
  for (const [code, list] of byCode) {
    const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date));
    const latest = sorted[0]!;

    // 指数衰减加权（最近一次权重 1.0，之前逐次 0.65 衰减）
    let weightedSum = 0;
    let weightSum = 0;
    let totalNetAmt = 0;
    sorted.forEach((item, idx) => {
      const w = Math.pow(0.65, idx);
      weightedSum += item.controlScore * w;
      weightSum += w;
      totalNetAmt += item.netAmt;
    });

    // 连续多次上榜且均维持偏强控盘给予小幅锁筹加分；连续出货扣分
    const avgRaw = weightSum > 0 ? weightedSum / weightSum : latest.controlScore;
    let streakAdj = 0;
    if (sorted.length >= 2) {
      const recent2Strong = sorted.slice(0, 2).every((x) => x.controlScore >= 65 && x.netAmt > 0);
      const recent2Weak = sorted.slice(0, 2).every((x) => x.controlScore <= 35 && x.netAmt < 0);
      if (recent2Strong) streakAdj = 4;
      else if (recent2Weak) streakAdj = -4;
    }

    const controlScore = round1(clamp(avgRaw + streakAdj, 0, 100));
    const { level, rating } = scoreToControlLevel(controlScore);

    result.set(code, {
      appearances: sorted.length,
      latestDate: latest.date,
      latestExplain: latest.explain.label,
      latestSignalTag: latest.explain.signalTag,
      latestSignalType: latest.explain.signalType,
      latestSuccessRate: latest.explain.successRate,
      totalNetAmtWan: Math.round(totalNetAmt / 1e4),
      latestNetRatio: latest.netRatio,
      controlScore,
      controlLevel: level,
      rating,
      note: latest.note,
      detailUrl: latest.detailUrl,
    });
  }

  return result;
}

/** 关联涨停板块数据，按热门板块汇总龙虎榜主力控盘度，供 LLM 评估 prompt 使用。 */
export function summarizeLhbBySector(
  records: CleanedLhbRecord[],
  limitUpRows: LimitUpRow[],
): SectorLhbSummary[] {
  const stockSectors = new Map<string, Set<string>>();
  for (const row of limitUpRows) {
    const secs = String(row.sectors ?? "")
      .split("、")
      .map((s) => s.trim())
      .filter(Boolean);
    if (secs.length === 0) continue;
    const set = stockSectors.get(row.code) ?? new Set<string>();
    for (const s of secs) set.add(s);
    stockSectors.set(row.code, set);
  }

  const sectorBuckets = new Map<string, CleanedLhbRecord[]>();
  for (const rec of records) {
    const secs = stockSectors.get(rec.code);
    if (!secs) continue;
    for (const sec of secs) {
      const arr = sectorBuckets.get(sec) ?? [];
      arr.push(rec);
      sectorBuckets.set(sec, arr);
    }
  }

  const summaries: SectorLhbSummary[] = [];
  for (const [sector, recs] of sectorBuckets) {
    const uniqueCodes = new Set(recs.map((r) => r.code));
    let scoreSum = 0;
    let netSum = 0;
    let instBuyCount = 0;
    let hotMoneyOrTop1BuyCount = 0;
    let mainTCount = 0;
    let lhasaRetailBuyCount = 0;
    let sellOrDistributeCount = 0;

    for (const r of recs) {
      scoreSum += r.controlScore;
      netSum += r.netAmt;
      const t = r.explain.signalType;
      if (t === "multi_inst_buy" || t === "single_inst_buy") instBuyCount += 1;
      else if (t === "top1_buy" || t === "hot_money_buy") hotMoneyOrTop1BuyCount += 1;
      else if (t === "main_t") mainTCount += 1;
      else if (t === "lhasa_buy") lhasaRetailBuyCount += 1;
      else if (t === "inst_sell" || t === "top1_sell" || t === "hot_money_sell" || t === "normal_sell") {
        sellOrDistributeCount += 1;
      }
    }

    // 板块内按控盘分与最新日期选出最具代表性的 3 只个股
    const perStockLatest = new Map<string, CleanedLhbRecord>();
    for (const r of recs) {
      const prev = perStockLatest.get(r.code);
      if (!prev || r.date > prev.date) perStockLatest.set(r.code, r);
    }
    const topStocks = [...perStockLatest.values()]
      .sort((a, b) => b.controlScore - a.controlScore || b.netAmt - a.netAmt)
      .slice(0, 3)
      .map((r) => ({
        code: r.code,
        name: r.name,
        date: r.date,
        explain: r.explain.label,
        signalTag: r.explain.signalTag,
        netAmtWan: Math.round(r.netAmt / 1e4),
        controlScore: r.controlScore,
        controlLevel: r.controlLevel,
      }));

    summaries.push({
      sector,
      stockCount: uniqueCodes.size,
      appearances: recs.length,
      avgControlScore: round1(scoreSum / recs.length),
      totalNetAmtYi: Number((netSum / 1e8).toFixed(2)),
      instBuyCount,
      hotMoneyOrTop1BuyCount,
      mainTCount,
      lhasaRetailBuyCount,
      sellOrDistributeCount,
      topStocks,
    });
  }

  return summaries.sort(
    (a, b) => b.appearances - a.appearances || b.avgControlScore - a.avgControlScore,
  );
}

export function formatNetAmtWan(netAmtWan: number): string {
  const sign = netAmtWan > 0 ? "+" : "";
  if (Math.abs(netAmtWan) >= 10000) {
    return `${sign}${(netAmtWan / 10000).toFixed(2)}亿`;
  }
  return `${sign}${netAmtWan}万`;
}
