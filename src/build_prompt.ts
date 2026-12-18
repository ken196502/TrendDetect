import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Citation } from "./citations.ts";
import { fetchAshareShortTermSentiment } from "./ashare-sentiment.ts";
import type { GlobalMarketAnalysis } from "./evaluation.ts";
import {
  EASTMONEY_LHB_PAGE_URL,
  fetchRecentLhbRecords,
  formatNetAmtWan,
  summarizeLhbBySector,
  type CleanedLhbRecord,
} from "./eastmoney-lhb.ts";
import {
  fetchAshareStyleTrends,
  fetchBtcTrend,
  fetchGlobalMacroTrends,
} from "./market-trends.ts";
import { readAllLimitUpRows } from "./sqlite.ts";
import type { LimitUpRow } from "./types.ts";

// ================= 配置区 =================
const CSV_PATH = "output/consecutive.csv";
const DB_PATH = "output/trend-detect.db";
const OUTPUT_PATH = "output/prompt_ready.txt";

const MACRO_KEYWORDS =
  /美联储|鲍威尔|CPI|PCE|非农|美债|黄金|金价|纳斯达克|纳指|标普|英伟达|特斯拉|降息|加息|关税|人民币|汇率|原油/i;
const TECH_KEYWORDS =
  /AI|大模型|OpenAI|英伟达|算力|芯片|半导体|人形机器人|机器人|低空|量子|液冷|自动驾驶|苹果|华为/i;
const BTC_KEYWORDS =
  /BTC|比特币|ETF|贝莱德|微策略|MicroStrategy|美联储|流动性|监管|SEC|巨鲸|清算/i;

const UA_HEADER = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
};

/** 未编号的引用素材，编号在组装 prompt 时统一分配。 */
interface SourceItem {
  title: string;
  url: string;
  content: string;
  /** 接口返回的原始内容，便于核对清洗是否失真 */
  raw: string;
}

interface ConsecutiveRow {
  日期: string;
  股票: string;
  代码: string;
  连板: string;
  封板在开盘第几分钟: string;
  涨停原因: string;
  所属板块: string;
}

function decodeEntities(text: string): string {
  return String(text ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** 只做解码、剥标签、压空白，不截断。 */
function cleanText(text: string): string {
  // 先解实体再剥标签，否则转义后的标签会在剥标签后原样残留
  return decodeEntities(String(text ?? ""))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}


// ================= 1. 全球宏观与 A 股风格多周期趋势 =================
// 抓取与多周期统计（1日/5日/20日/60日 + MA20/MA60均线结构 + 60日分位）见 ./market-trends.ts

// ================= 2. 压缩涨停与抱团特征数据 =================
interface BoardPattern {
  days: number;
  boards: number;
  /** N天M板且N>M：断板反包/趋势抱团形态 */
  isBroken: boolean;
}

function parseBoardPattern(val: string): BoardPattern {
  const text = String(val ?? "");
  const nm = text.match(/(\d+)\s*天\s*(\d+)\s*板/);
  if (nm && nm[1] !== undefined && nm[2] !== undefined) {
    const days = Number(nm[1]);
    const boards = Number(nm[2]);
    return { days, boards, isBroken: days > boards };
  }
  const m = text.match(/(\d+)\s*板/);
  if (m && m[1] !== undefined) {
    const boards = Number(m[1]);
    return { days: boards, boards, isBroken: false };
  }
  if (text.includes("首板")) {
    return { days: 1, boards: 1, isBroken: false };
  }
  return { days: 0, boards: 0, isBroken: false };
}

function splitSectors(sectors: string): string[] {
  return String(sectors ?? "")
    .split("、")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 计算当日全量涨停中，与指定标的共享至少一个热门板块的其他涨停家数（板块助攻度）。 */
function countSectorAssists(target: LimitUpRow, dayAll: LimitUpRow[]): number {
  const targetSecs = new Set(splitSectors(target.sectors));
  if (targetSecs.size === 0) return 0;
  let count = 0;
  for (const r of dayAll) {
    if (r.code === target.code) continue;
    if (splitSectors(r.sectors).some((s) => targetSecs.has(s))) {
      count += 1;
    }
  }
  return count;
}

/** 按全量涨停中 Top1 板块覆盖率判定主线清晰度。 */
function classifyMainlineClarity(top1Pct: number): string {
  if (top1Pct >= 40) return "主线清晰";
  if (top1Pct >= 25) return "轮动偏散";
  return "无主线/散乱";
}

function shortDate(date: string): string {
  // 2026-12-11 -> 261211；若已是 261211 原样返回
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m && m[1] && m[2] && m[3] ? `${m[1].slice(2)}${m[2]}${m[3]}` : date;
}

/** 按 CSV 语法切一行：双引号包裹的字段内可含逗号，双引号转义为 ""。 */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

/** 解析 toCsv 生成的 CSV（UTF-8 BOM + 表头行）。 */
function parseCsv(text: string): ConsecutiveRow[] {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split("\n")
    .filter((line) => line.trim() !== "");
  const header = lines[0] ? splitCsvLine(lines[0]) : [];
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    header.forEach((h, i) => {
      row[h] = cells[i] ?? "";
    });
    return row as unknown as ConsecutiveRow;
  });
}

function csvToLimitUpRows(csvPath: string): LimitUpRow[] {
  return parseCsv(fs.readFileSync(csvPath, "utf-8")).map((r) => ({
    date: r.日期,
    code: r.代码,
    name: r.股票,
    boards: r.连板,
    boardCount: parseBoardPattern(r.连板).boards,
    sealTime: "",
    sealBucket: r.封板在开盘第几分钟,
    reason: r.涨停原因,
    sectors: r.所属板块,
  }));
}

function pickTopRow(rows: LimitUpRow[]): LimitUpRow {
  return rows.reduce((best, cur) => {
    const pBest = parseBoardPattern(best.boards);
    const pCur = parseBoardPattern(cur.boards);
    if (pCur.boards !== pBest.boards) return pCur.boards > pBest.boards ? cur : best;
    return pCur.days > pBest.days ? cur : best;
  });
}

interface CompressedLimitUpData {
  /** 仅近 N 日情绪周期与主线集中度概览（供宏观阶段研判 A 股情绪周期与运行模式） */
  summary: string;
  /** 完整压缩版（含概览 + 高辨识度老龙反抽抱团池 + 近 5 日连板梯队明细） */
  full: string;
}

function compressLimitUpData(
  rows: LimitUpRow[],
  includesFirstBoard: boolean,
  summaryDays = 30,
  detailDays = 5
): CompressedLimitUpData {
  const byDate = new Map<string, LimitUpRow[]>();
  for (const row of rows) {
    const list = byDate.get(row.date) ?? [];
    list.push(row);
    byDate.set(row.date, list);
  }
  const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));
  if (dates.length === 0) {
    return { summary: "（无可用涨停数据）", full: "（无可用涨停数据）" };
  }

  // 2.1 近 N 日情绪周期、主线清晰度与抱团特征概览
  const summaryLines = [
    `【近${summaryDays}日情绪周期、主线清晰度与抱团特征概览】`,
    includesFirstBoard
      ? "（说明：集中度=当日全量涨停中Top1热门板块占比；≥40%主线清晰、25%-39%轮动偏散、<25%无主线/散乱；断板反包=N天M板且N>M）"
      : "（说明：当前为纯连板CSV口径，不含首板助攻与全量集中度；断板反包=N天M板且N>M）",
  ];

  for (const d of dates.slice(0, summaryDays)) {
    const dayAll = byDate.get(d)!;
    const consec = dayAll.filter((r) => r.boardCount >= 2);
    const poolForTop = consec.length > 0 ? consec : dayAll;
    const topRow = pickTopRow(poolForTop);

    const brokenCount = consec.filter((r) => parseBoardPattern(r.boards).isBroken).length;
    const brokenPct = consec.length > 0 ? Math.round((brokenCount / consec.length) * 100) : 0;

    const sectorCount = new Map<string, number>();
    for (const r of dayAll) {
      for (const sec of splitSectors(r.sectors)) {
        sectorCount.set(sec, (sectorCount.get(sec) ?? 0) + 1);
      }
    }
    const sortedSecs = Array.from(sectorCount.entries()).sort((a, b) => b[1] - a[1]);
    const top1Count = sortedSecs[0]?.[1] ?? 0;
    const top1Pct = dayAll.length > 0 ? Math.round((top1Count / dayAll.length) * 100) : 0;
    const top3Sec = sortedSecs
      .slice(0, 3)
      .map(([k, v]) => `${k}(${v})`)
      .join(",");

    const assistCount = countSectorAssists(topRow, dayAll);
    const assistText = assistCount === 0 ? "独狼无助攻" : `同板块助攻${assistCount}`;
    const dLabel = shortDate(d);

    if (includesFirstBoard) {
      const clarity = classifyMainlineClarity(top1Pct);
      summaryLines.push(
        `${dLabel} | 全涨停:${dayAll.length} | 连板:${consec.length}(反包${brokenCount},${brokenPct}%) | 最高:${topRow.name}(${topRow.boards},${assistText}) | 集中度:${top1Pct}%(${clarity}) | 热点:${top3Sec || "无"}`
      );
    } else {
      summaryLines.push(
        `${dLabel} | 连板:${consec.length}(反包${brokenCount},${brokenPct}%) | 最高:${topRow.name}(${topRow.boards},${assistText}) | 热点:${top3Sec || "无"}`
      );
    }
  }

  // 2.2 近 15 日高辨识度 / 老龙反抽抱团池（近15日涨停>=3次且近3日再次上榜）
  const recentWindowDates = dates.slice(0, Math.min(15, dates.length));
  const activeCutoffDates = new Set(dates.slice(0, Math.min(3, dates.length)));
  const latestDate = dates[0]!;

  interface RecurringStat {
    code: string;
    name: string;
    hits: number;
    maxBoard: number;
    latestDate: string;
    latestRow: LimitUpRow;
  }

  const statMap = new Map<string, RecurringStat>();
  for (const d of recentWindowDates) {
    for (const r of byDate.get(d) ?? []) {
      const existing = statMap.get(r.code);
      if (!existing) {
        statMap.set(r.code, {
          code: r.code,
          name: r.name,
          hits: 1,
          maxBoard: r.boardCount,
          latestDate: d,
          latestRow: r,
        });
      } else {
        existing.hits += 1;
        if (r.boardCount > existing.maxBoard) existing.maxBoard = r.boardCount;
        // recentWindowDates 已按日期倒序遍历，首次记录即为最新上榜
      }
    }
  }

  const recurring = Array.from(statMap.values())
    .filter((s) => s.hits >= 3 && activeCutoffDates.has(s.latestDate))
    .sort((a, b) => {
      const aToday = a.latestDate === latestDate ? 1 : 0;
      const bToday = b.latestDate === latestDate ? 1 : 0;
      if (bToday !== aToday) return bToday - aToday;
      if (b.hits !== a.hits) return b.hits - a.hits;
      return b.maxBoard - a.maxBoard;
    })
    .slice(0, 15);

  const recurringLines: string[] = [];
  if (recurring.length > 0) {
    recurringLines.push(`\n【近${recentWindowDates.length}日高辨识度/老龙反抽抱团池（近3日再涨停，按活跃度排序）】`);
    for (const s of recurring) {
      const pat = parseBoardPattern(s.latestRow.boards);
      let tag: string;
      if (s.latestDate === latestDate) {
        if (s.latestRow.boardCount === 1) {
          tag = "今日首板反抽";
        } else if (pat.isBroken) {
          tag = "断板反包抱团";
        } else {
          tag = "连板抱团";
        }
      } else {
        tag = `近期活跃(${shortDate(s.latestDate)}:${s.latestRow.boards})`;
      }
      const dayAll = byDate.get(s.latestDate) ?? [];
      const assist = countSectorAssists(s.latestRow, dayAll);
      const assistStr = assist === 0 ? "独狼无助攻" : `同板块助攻${assist}`;
      recurringLines.push(
        `- ${s.name}: 近${recentWindowDates.length}日${s.hits}板/最高${s.maxBoard}板 | ${tag} | ${s.latestRow.boards}(${assistStr}) | ${s.latestRow.reason || "无原因"} (${s.latestRow.sectors || "无热门板块"})`
      );
    }
  }

  // 2.3 最近 5 日连板梯队紧凑明细（高标补充断板反包与板块助攻标记）
  const detailLines = [`\n【最近${detailDays}个交易日连板梯队明细】`];
  for (const d of dates.slice(0, detailDays)) {
    const dayAll = byDate.get(d)!;
    const consec = dayAll.filter((r) => r.boardCount >= 2);
    detailLines.push(`### ${shortDate(d)} (连板${consec.length}家${includesFirstBoard ? `/全涨停${dayAll.length}家` : ""})`);
    for (const r of consec) {
      const pat = parseBoardPattern(r.boards);
      const tags: string[] = [];
      if (pat.isBroken) tags.push("反包");
      if (r.boardCount >= 3) {
        const assist = countSectorAssists(r, dayAll);
        tags.push(assist === 0 ? "独狼无助攻" : `助攻${assist}`);
      }
      const tagStr = tags.length > 0 ? `,${tags.join(",")}` : "";
      detailLines.push(
        `- ${r.name}(${r.boards},${r.sealBucket}${tagStr}): ${r.reason || ""} (${r.sectors || "无热门板块"})`
      );
    }
  }

  return {
    summary: summaryLines.join("\n"),
    full: [...summaryLines, ...recurringLines, ...detailLines].join("\n"),
  };
}

// ================= 3. 快讯抓取（每条都带引用链接） =================
const EASTMONEY_URL =
  "https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn={col}&sortEnd=&pageSize=80&req_trace=1";

/** 东财快讯正文以【标题】开头，去掉标题只留正文。 */
function stripLeadingTitle(body: string): string {
  return body.replace(/^【[^】]*】\s*/, "").trim();
}

/** 正文开头若重复了标题，则去掉标题部分（仅去标题，不改写正文措辞）。 */
function stripRepeatedTitle(body: string, title: string): string {
  const trimmed = body.trim();
  if (title && trimmed.startsWith(title)) {
    return trimmed.slice(title.length).replace(/^[\s\-–—:：、,，。]+/, "").trim();
  }
  return trimmed;
}

/** 东方财富 7x24 快讯：code 可拼出文章详情页。 */
async function fetchEastmoneyNews(
  column: number,
  label: string,
  keywordRegex: RegExp | null,
  limit: number
): Promise<SourceItem[]> {
  const url = EASTMONEY_URL.replace("{col}", String(column));
  const res = await fetch(url, { headers: UA_HEADER });
  const data = (await res.json()) as any;
  const list: any[] = data.data?.fastNewsList ?? [];

  const items: SourceItem[] = [];
  for (const item of list) {
    const rawSummary = String(item.summary || item.title || "");
    const summary = cleanText(rawSummary);
    if (keywordRegex && !keywordRegex.test(summary)) continue;
    const time = String(item.showTime ?? "").slice(5, 16);
    const title = item.title || summary;
    items.push({
      title: `${label}: ${title}`,
      url: `https://finance.eastmoney.com/a/${item.code}.html`,
      content: `${time} ${stripLeadingTitle(summary)}`,
      raw: rawSummary,
    });
    if (items.length >= limit) break;
  }
  return items;
}

function extractXmlTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  if (!m || m[1] === undefined) return "";
  return m[1].replace(/<!\[CDATA\[/g, "").replace(/\]\]>/g, "");
}

async function fetchRssNews(
  url: string,
  label: string,
  keywordRegex: RegExp,
  limit = 10
): Promise<SourceItem[]> {
  const res = await fetch(url, { headers: UA_HEADER });
  const xml = await res.text();
  const items: SourceItem[] = [];

  for (const item of xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []) {
    const rawTitle = extractXmlTag(item, "title");
    const rawSummary = extractXmlTag(item, "description");
    const title = cleanText(rawTitle);
    const summary = cleanText(rawSummary);
    const link = cleanText(extractXmlTag(item, "link"));
    const combined =
      summary && !title.includes(summary) ? `${title} - ${summary}` : title;
    if (!keywordRegex.test(combined)) continue;
    if (!link) continue;
    // 正文只留 description（仅去掉开头重复的标题），标题与链接不进 LLM 视野，正文措辞不改写
    const body =
      summary && summary !== title
        ? stripRepeatedTitle(stripLeadingTitle(summary), title)
        : title;
    items.push({
      title: `${label}: ${title}`,
      url: link,
      content: body,
      raw: rawSummary,
    });
    if (items.length >= limit) break;
  }
  return items;
}

/** 单项抓取失败不阻断整体，返回空列表。 */
async function safeSection(
  label: string,
  task: Promise<SourceItem[]>
): Promise<SourceItem[]> {
  try {
    return await task;
  } catch (err) {
    console.error(`[build-prompt] ${label} 抓取失败: ${err instanceof Error ? err.message : err}`);
    return [];
  }
}

// ================= 4. 并发抓取并拼装 Prompt =================
export interface BuildPromptOptions {
  /** 近 N 日概览条数，默认 30 */
  summaryDays?: number;
  /** 明细条数（交易日），默认 5 */
  detailDays?: number;
  /** SQLite 库路径（存在时优先读取全量涨停含首板，以计算主线集中度、板块助攻与老龙反抽） */
  dbPath?: string;
  now?: Date;
}

export interface BuildPromptResult {
  prompt: string;
  citations: Citation[];
}

export interface BuildTwoStagePromptsResult {
  /** 阶段 1：全球宏观与 A 股情绪周期 Prompt */
  macroPrompt: string;
  /** 阶段 2：基于阶段 1 宏观结论生成板块 8 维评分与次日/下周策略 Prompt */
  buildSectorsPrompt: (globalMarket: GlobalMarketAnalysis) => string;
  /** 两阶段共享的统一编号引用池 */
  citations: Citation[];
}

/** 将清洗后的东财龙虎榜“解读”列数据组装为带引用的 Prompt 素材（按板块聚合 + 高辨识度个股明细）。 */
function buildLhbSourceItems(lhbRecords: CleanedLhbRecord[], limitUpRows: LimitUpRow[]): SourceItem[] {
  if (lhbRecords.length === 0) return [];
  const items: SourceItem[] = [];

  // 1. 按热门板块汇总龙虎榜资金结构（已清洗重复行、区分拉萨散户与机构/实力游资）
  const sectorSummaries = summarizeLhbBySector(lhbRecords, limitUpRows).slice(0, 12);
  for (const s of sectorSummaries) {
    const sign = s.totalNetAmtYi > 0 ? "+" : "";
    const topStr = s.topStocks
      .map(
        (st) =>
          `${st.name}(${st.signalTag}/${st.controlLevel}${st.controlScore}分,净${formatNetAmtWan(st.netAmtWan)})`,
      )
      .join("、");
    const content = `板块[${s.sector}] 近10日龙虎榜${s.appearances}次(${s.stockCount}股) | 均控盘${s.avgControlScore}分 | 累计净买${sign}${s.totalNetAmtYi}亿 | 结构:机构买${s.instBuyCount}/游资与主买${s.hotMoneyOrTop1BuyCount}/做T${s.mainTCount}/拉萨散户买${s.lhasaRetailBuyCount}/派发卖${s.sellOrDistributeCount} | 代表:${topStr}`.replace(
      /\[|\]/g,
      "",
    );
    items.push({
      title: `东方财富龙虎榜板块控盘统计: ${s.sector}`,
      url: EASTMONEY_LHB_PAGE_URL,
      content,
      raw: JSON.stringify(s),
    });
  }

  // 2. 最近 2 个交易日重点个股（取强控盘前 8 只 + 拉萨散户接盘/机构派发警示前 5 只）
  const recentDates = Array.from(new Set(lhbRecords.map((r) => r.date)))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 2);
  const recentSet = new Set(recentDates);
  const recentRecs = lhbRecords.filter((r) => recentSet.has(r.date));

  const strongRecs = [...recentRecs]
    .filter((r) => r.controlScore >= 70 && r.netAmt > 0)
    .sort((a, b) => b.controlScore - a.controlScore || b.netAmt - a.netAmt)
    .slice(0, 8);

  const warnRecs = [...recentRecs]
    .filter((r) => r.controlScore <= 35 || r.explain.signalType === "lhasa_buy")
    .sort((a, b) => a.controlScore - b.controlScore || a.netAmt - b.netAmt)
    .slice(0, 5);

  const picked = new Map<string, CleanedLhbRecord>();
  for (const r of [...strongRecs, ...warnRecs]) {
    picked.set(`${r.date}_${r.code}`, r);
  }
  for (const r of picked.values()) {
    const rateStr = r.explain.successRate !== null ? `,成功率${r.explain.successRate.toFixed(1)}%` : "";
    const noteStr = r.note ? `,备注:${r.note}` : "";
    const content = `${shortDate(r.date)} ${r.name}(${r.code}) 龙虎榜解读:${r.explain.label}→${r.explain.signalTag} | 控盘:${r.controlLevel}(${r.controlScore}分) | 净买${formatNetAmtWan(Math.round(r.netAmt / 1e4))}(占比${r.netRatio}%${rateStr}${noteStr})`;
    items.push({
      title: `东方财富龙虎榜: ${r.name}(${r.code}) ${r.date}`,
      url: r.detailUrl,
      content,
      raw: r.explain.raw || r.explain.label,
    });
  }

  return items;
}

function formatSectionsWithCitations(
  sections: { heading: string; items: SourceItem[] }[],
  citations: Citation[],
): string {
  return sections
    .map((section) => {
      if (section.items.length === 0) {
        return `========================================\n${section.heading}\n========================================\n（该来源本次无可用数据）`;
      }
      const lines = section.items.map((item) => {
        citations.push({
          id: citations.length + 1,
          title: item.title,
          url: item.url,
          content: item.content,
          raw: item.raw,
        });
        return `[${citations.length}] ${item.content}`;
      });
      return `========================================\n${section.heading}\n========================================\n${lines.join("\n")}`;
    })
    .join("\n\n");
}

/**
 * 构建两段式评估 Prompt（共享同一套 [编号] 引用池）：
 * - 阶段 1（macroPrompt）：全球宏观牛熊与 A 股情绪周期 / 运行模式研判 → 输出 global_market
 * - 阶段 2（buildSectorsPrompt）：沿用阶段 1 宏观结论，结合科技/政策/龙虎榜/连板数据 → 输出 sectors + conclusion
 */
export async function buildTwoStagePrompts(
  csvPath = CSV_PATH,
  opts: BuildPromptOptions = {},
): Promise<BuildTwoStagePromptsResult> {
  const { summaryDays = 30, detailDays = 5, dbPath = DB_PATH, now = new Date() } = opts;
  const nowStr = now.toISOString().replace("T", " ").slice(0, 16);

  let limitUpRows: LimitUpRow[];
  let limitUp: CompressedLimitUpData;
  if (dbPath && fs.existsSync(dbPath)) {
    limitUpRows = readAllLimitUpRows(dbPath, Math.max(summaryDays, 15));
    limitUp = compressLimitUpData(limitUpRows, true, summaryDays, detailDays);
  } else {
    limitUpRows = csvToLimitUpRows(csvPath);
    limitUp = compressLimitUpData(limitUpRows, false, summaryDays, detailDays);
  }
  const knownTradingDates = Array.from(new Set(limitUpRows.map((r) => r.date))).sort((a, b) =>
    b.localeCompare(a),
  );

  const [globalTrends, btcTrend, ashareStyle, ashareSentiment, macroNews, policyNews, btcNews, techNews, lhbRecords] = await Promise.all([
    safeSection("全球核心资产多周期走势", fetchGlobalMacroTrends()),
    safeSection("BTC多周期走势", fetchBtcTrend()),
    safeSection("A股风格指数多周期走势", fetchAshareStyleTrends()),
    safeSection(
      "A股短线情绪与昨日涨停表现",
      fetchAshareShortTermSentiment(knownTradingDates, 5).then((res) => res.items),
    ),
    safeSection("全球宏观快讯", fetchEastmoneyNews(102, "东方财富", MACRO_KEYWORDS, 20)),
    safeSection("A股政策快讯", fetchEastmoneyNews(101, "东方财富", null, 20)),
    safeSection("BTC快讯", fetchRssNews("https://www.panewslab.com/rss.xml", "PANews", BTC_KEYWORDS, 10)),
    safeSection("科技催化", fetchRssNews("https://www.ithome.com/rss/", "IT之家", TECH_KEYWORDS, 10)),
    fetchRecentLhbRecords(10).catch((err) => {
      console.error(`[build-prompt] 龙虎榜解读 抓取失败: ${err instanceof Error ? err.message : err}`);
      return [] as CleanedLhbRecord[];
    }),
  ]);

  const lhbItems = buildLhbSourceItems(lhbRecords, limitUpRows);

  // 统一分配全局 [1..N] 引用编号，先分配宏观与短线情绪素材再分配板块素材
  const citations: Citation[] = [];
  const macroSectionText = formatSectionsWithCitations(
    [
      { heading: "一、全球核心资产多周期走势（当日 / 5日 / 20日 / 60日与均线结构）", items: [...globalTrends, ...btcTrend] },
      { heading: "二、A股核心与风格指数多周期走势（量能 / 红利 / 科技 / 小微盘）", items: ashareStyle },
      { heading: "三、全球宏观与避险（美债 / 黄金 / 纳指）", items: macroNews },
      { heading: "四、加密流动性快讯（BTC）", items: btcNews },
      { heading: "五、A股短线情绪与昨日涨停表现（BK0815/BK0816 及近5日溢价率/红盘率/大面率/晋级率/封板率）", items: ashareSentiment },
    ],
    citations,
  );
  const sectorSectionText = formatSectionsWithCitations(
    [
      { heading: "一、硬核科技催化", items: techNews },
      { heading: "二、A股政策与国内核心电报", items: policyNews },
      { heading: "三、东方财富龙虎榜解读清洗与主力控盘度（已去重、识别机构/游资/做T/拉萨散户）", items: lhbItems },
    ],
    citations,
  );

  const macroPrompt = `你是一名顶级的跨资产宏观与A股短线情绪周期分析师。当前时间：${nowStr}。
本阶段仅需完成【全球宏观牛熊研判】与【A股情绪周期/运行模式定性】，请结合以下素材，输出**严格合法的 JSON**（不要输出任何 JSON 之外的解释文字或 Markdown 标题）。

【全球宏观牛熊研判要求（严禁仅凭单日波动定性）】
- 必须综合各核心资产的 **5日（周度）、20日（月度）、60日（季度）涨跌幅、MA20/MA60 均线结构及 60 日区间分位/回撤** 来定性全球牛熊格局（regime）与风险偏好（risk_appetite）。
- **禁止被单日/隔夜涨跌带偏**：中期多头趋势（20日/60日上行且站稳MA60）中的单日回踩，应定性为偏牛格局下的短期回调而非熊市；反之，空头趋势（破MA20/MA60且20日/60日下行）中的单日反弹，应定性为偏熊格局下的超跌反弹，不得误判为牛市反转。
- 重点交叉验证跨资产中期信号：美股三大指数与 BTC 的中期趋势共振度、美债10Y收益率与美元指数的 20/60 日方向（流动性收紧 vs 宽松）、黄金/原油的避险与通胀趋势，以及离岸人民币中期方向对 A 股外资偏好的影响。

【A股短线情绪与运行模式识别要求（昨日涨停表现 + 主线扩散 vs 无主线抱团）】
- **必须结合第五部分【A股短线情绪与昨日涨停表现】**：分析昨日涨停指数(BK0815)/昨日连板指数(BK0816)与近5日昨日涨停今日均涨跌幅（溢价率）、红盘率（胜率）、大面率（≤-5%占比）、昨日连板溢价、连板晋级率、今日封板率/炸板率及跌停家数变化，明确判断短线赚钱效应是在**扩张、修复回暖、分歧承压还是退潮冰点**，以及接力容错率高低。
- 结合近${summaryDays}日全涨停家数、连板家数、高度板、主线集中度（≥40%主线清晰 / 25%-39%轮动偏散 / <25%无主线）、断板反包占比、高标板块助攻数，以及【A股风格指数多周期走势】（沪深300/中证红利 vs 科创50/中证2000/北证50/微盘股的当日与近5/20/60日强弱分化），明确区分当前是**主线扩散模式**还是**无主线/弱主线抱团模式**（情绪/辨识度抱团、防御/红利风格抱团或电风扇轮动）。

【JSON 输出格式（字段名与枚举值必须严格匹配）】
{
  "global_market": {
    "regime": "牛市主升 | 震荡偏牛 | 震荡分化 | 震荡偏熊 | 熊市避险（五选一）",
    "risk_appetite": "Risk-On | 中性分化 | Risk-Off（三选一）",
    "summary": "2-3句全球市场牛熊核心判断与依据（需结合5/20/60日中期趋势与均线结构，避免只看单日涨跌）",
    "assets": [
      {
        "asset": "美股三大指数 / 美债收益率与美元 / 黄金与原油 / BTC / 离岸人民币",
        "performance": "最新点位、当日涨跌与近5/20/60日趋势及均线位置概括（无数据则写暂无数据）",
        "signal": "偏多 | 中性 | 偏空（三选一）",
        "driver": "1句核心驱动与趋势解读"
      }
    ],
    "a_share_cycle": "冰点 | 启动 | 发酵 | 高潮 | 退潮 | 混沌（六选一）",
    "short_term_sentiment": "2-3句A股短线情绪研判：结合BK0815/BK0816与近5日昨日涨停溢价率、红盘率、大面率、连板晋级率、封板率及跌停数演变，定性当前赚钱/亏钱效应与短线接力容错率",
    "a_share_impact": "结合A股风格指数多周期走势（当日及近5/20/60日分化）与近${summaryDays}日全涨停/连板高度/主线集中度/断板反包特征（连板数据），说明外部环境传导及当前运行模式（主线扩散 vs 无主线抱团）"
  }
}

【引用标注要求】
素材前的 [编号] 是引用编号。凡是 JSON 字符串值中的结论、事实或数据来自某条素材，就在对应句子句末用 [编号] 角标标注出处，例如（[3]）或（[3][7]）。一条素材被多处引用时可重复使用同一编号。不得编造未出现过的编号。
字符串值里不要出现任何其他形式的方括号：第六部分【A股连板情绪周期概览】是本地统计口径、不需要引用编号，涉及它的表述直接写"（连板数据）"即可，不要写成方括号。
不要输出参考资料列表、链接或引用说明。

${macroSectionText}

========================================
六、A股连板情绪周期与主线集中度概览（压缩版）
========================================
${limitUp.summary}
`;

  const buildSectorsPrompt = (globalMarket: GlobalMarketAnalysis): string => {
    const macroContextJson = JSON.stringify(globalMarket, null, 2);
    return `你是一名顶级的A股短线情绪周期与主线板块轮动分析师。当前时间：${nowStr}。
本阶段基于已确认的【前置全球宏观与A股情绪周期研判】，结合【硬核科技催化】、【A股政策催化】、【东方财富龙虎榜解读清洗与主力控盘度】及【A股连板情绪周期与抱团特征数据】，完成核心板块 **8 维评分** 与 **次日/下周作战策略分析**。
请输出**严格合法的 JSON**（不要输出任何 JSON 之外的解释文字或 Markdown 标题）。

【运行模式衔接要求】
- 必须沿用前置宏观研判中已确定的全球格局（${globalMarket.regime} / ${globalMarket.risk_appetite}）与 A 股情绪周期（${globalMarket.a_share_cycle}），不要与之矛盾；在评价 macro_support 与撰写总判断时，可直接沿用前置研判中的 [编号] 引用。
- 若前置研判指向无主线抱团模式，不要强行凑主线或盲目推荐后排低位补涨，重点聚焦核心高辨识度抱团标的的去弱留强/分歧反包、风格防御方向及抱团瓦解风控信号。

【1–5 分整数锚点打分标准（禁止小数，禁止 1–10 分）】
从最近 ${detailDays} 个交易日连板梯队主线/支线、高辨识度抱团池（连板数据）及近期科技、政策催化中，筛选 **3–6 个** 最具代表性的核心板块（无主线时可纳入红利防御/高辨识度抱团方向），为每个板块提供 **4–8 个精准的 keywords 核心匹配词**（紧扣细分环节/核心产品/技术术语，供程序按涨停原因精确归类个股；严禁填写 AI、科技、概念、华为概念、龙头、主线 等容易误伤无关个股的宽泛词），并对以下 **8 个维度**分别打 **1–5 整数分**并给出 1–2 句具体理由（无需计算总分/均分，由下游程序统一计算）：
- **macro_support（宏观支撑度）**：综合前置全球宏观多周期研判与近期催化评判，1=明显宏观逆风压制，2=偏弱/外围拖累，3=中性/无明显映射，4=外围流动性或核心资产顺风催化，5=全球宏观与海外龙头强共振。
- **policy_support（政策支持度）**：1=监管压制/政策利空，2=缺乏政策催化，3=中性/常规表态，4=明确部委或产业政策扶持，5=顶层重磅政策或突发强催化。
- **theme_freshness（题材新鲜度）**：对照近${summaryDays}日主线演变（连板数据），1=高度审美疲劳/退潮老题材，2=反复炒作/预期透支，3=老题材新分支或老龙反抽回流，4=近期新发酵方向，5=全新硬核逻辑首次引爆。
- **industry_outlook（产业朝阳度）**：1=夕阳/纯概念蹭热点，2=周期偏弱/缺乏景气支撑，3=平稳/存量博弈行业，4=明确景气上行或技术迭代期，5=高景气新质生产力/爆发式成长赛道。
- **theme_grandeur（题材宏大度）**：衡量题材的产业天花板、时代叙事格局与跨世代想象空间，1=局部小众/纯短期事件驱动且缺乏延展空间，2=单一细分环节边际改善/市场空间有限，3=中等规模行业升级或阶段性主题，4=万亿级产业浪潮或国民经济支柱级变革（如AI应用、低空经济、人形机器人等），5=改变人类生产生活方式的下一个世代宏大产业（如商业航天、通用人工智能/算力基建、可控核聚变、脑机接口等）。
- **substitution_prospect（题材替代前景）**：衡量对既有庞大存量市场的技术代际替代、国产自主可控替代或能源/形态替代空间，1=无明确替代逻辑/或本身属于被替代旧形态，2=替代逻辑偏弱/渗透率见顶或性价比不足，3=局部环节存在温和升级替换，4=明确的技术代际替代或国产替代加速期（如核心工业软件/高端设备国产化、固态电池、自动驾驶等），5=大规模确定性存量替代且渗透率处于快速爬坡爆发期（如电车替代油车、国产芯片/算力替代海外垄断、AI替代传统软件与人力等）。
- **capital_control（梯队接力度）**：结合近${detailDays}日连板梯队与抱团池（连板数据）中的龙头高度、封板早晚（开盘分钟数）、板块助攻度、断板反包承接与梯队完整度，1=散乱跟风/无核心龙头，2=零星首板或独狼无助攻，3=有龙头或反包抱团但梯队一般，4=前排抢筹/梯队清晰或核心辨识度强抱团，5=高标领涨/一字缩量或强承接且板块梯队完整。
- **main_force_control（主力控盘度）**：严格依据第三部分【东方财富龙虎榜解读清洗与主力控盘度】的席位结构与净买额评判，1=机构/卖一集中派发出货或拉萨散户(西藏资金)扎堆接盘、龙虎榜大幅净卖出，2=普通席位或主力做T偏出货为主、筹码松动发散，3=暂无龙虎榜上榜记录或买卖分歧均衡（主力做T/普通席位买入为主），4=出现单机构买入、买一主买或上海/浙江/广东等实力游资净买入且筹码锁定较好，5=多机构（≥2家）共振大额净买入或实力主力强势主买锁筹、净买占比高且无拉萨散户接盘。

【JSON 输出格式（字段名必须严格匹配，只需输出 sectors 与 conclusion）】
{
  "sectors": [
    {
      "sector": "板块名称",
      "keywords": ["4-8个精准核心匹配词（如算力、数据中心、AIDC、液冷、光模块；禁止泛词）"],
      "leaders_or_catalyst": "当前代表龙头/连板梯队/抱团标的（连板数据）或海外/政策催化来源；若尚无连板梯队请注明",
      "scores": {
        "macro_support": { "score": 1, "reason": "1-2句依据" },
        "policy_support": { "score": 1, "reason": "1-2句依据" },
        "theme_freshness": { "score": 1, "reason": "1-2句依据" },
        "industry_outlook": { "score": 1, "reason": "1-2句依据" },
        "theme_grandeur": { "score": 1, "reason": "1-2句依据" },
        "substitution_prospect": { "score": 1, "reason": "1-2句依据" },
        "capital_control": { "score": 1, "reason": "1-2句依据" },
        "main_force_control": { "score": 1, "reason": "1-2句依据（引用龙虎榜清洗数据或注明暂无上榜）" }
      },
      "risk": "1句该板块次日/下周最需警惕的分歧/兑现/抱团瓦解或证伪风险（必填非空字符串，不可省略）"
    }
  ],
  "conclusion": {
    "summary": "3-5句总判断（全球牛熊背景 + A股情绪阶段与主线扩散/无主线抱团定性 + 资金风格与下周核心共识方向）",
    "focus_sectors": ["主攻板块名"],
    "watch_sectors": ["轮动观察板块名"],
    "avoid_sectors": ["规避/防退潮板块名"],
    "next_day_strategy": "分模式给出次日/下周应对思路（主线扩散看接力/低位补涨；无主线抱团看核心辨识度去弱留强/风格防御，不盲目追后排）及明确的盘中风控失效与切回主线触发信号"
  }
}

【引用标注要求】
下面各条素材前及前置宏观 JSON 中的 [编号] 是统一引用编号。凡是 JSON 字符串值中的结论、事实或数据来自某条素材，就在对应句子句末用 [编号] 角标标注出处，例如（[3]）或（[3][7]）。一条素材被多处引用时可重复使用同一编号。不得编造未出现过的编号。
字符串值里不要出现任何其他形式的方括号：第四部分【A股连板情绪周期与抱团特征数据】是本地统计口径、不需要引用编号，涉及它的表述直接写"（连板数据）"即可，不要写成方括号。
不要输出参考资料列表、链接或引用说明，参考资料由程序在渲染报告时统一在文末生成。

========================================
前置全球宏观与A股情绪周期研判（已确认）
========================================
${macroContextJson}

${sectorSectionText}

========================================
四、A股连板情绪周期与抱团特征数据（压缩版）
========================================
${limitUp.full}
`;
  };

  return { macroPrompt, buildSectorsPrompt, citations };
}

/** 兼容入口：返回两阶段拼接文本用于单文件调试查看。 */
export async function buildPrompt(
  csvPath = CSV_PATH,
  opts: BuildPromptOptions = {}
): Promise<BuildPromptResult> {
  const { macroPrompt, buildSectorsPrompt, citations } = await buildTwoStagePrompts(csvPath, opts);
  const placeholderMacro: GlobalMarketAnalysis = {
    regime: "震荡分化",
    risk_appetite: "中性分化",
    summary: "（此处在运行时自动注入阶段 1 宏观研判结果）",
    assets: [],
    a_share_cycle: "混沌",
    a_share_impact: "（此处在运行时自动注入阶段 1 A股情绪传导结果）",
  };
  const prompt = `${macroPrompt}\n\n================ [STAGE 2: 板块与下周分析] ================\n\n${buildSectorsPrompt(placeholderMacro)}`;
  return { prompt, citations };
}

/** 直接运行本文件时：生成两段式 prompt 调试文件（output/prompt_macro.txt、output/prompt_sectors.txt）。 */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { macroPrompt, buildSectorsPrompt, citations } = await buildTwoStagePrompts(CSV_PATH, { dbPath: DB_PATH });
  const placeholderMacro: GlobalMarketAnalysis = {
    regime: "震荡分化",
    risk_appetite: "中性分化",
    summary: "（运行时自动注入阶段 1 宏观研判结果）",
    assets: [],
    a_share_cycle: "混沌",
    a_share_impact: "（运行时自动注入阶段 1 A股情绪传导结果）",
  };
  const sectorsPrompt = buildSectorsPrompt(placeholderMacro);
  const outDir = path.dirname(OUTPUT_PATH);
  fs.mkdirSync(outDir, { recursive: true });
  const macroPath = path.join(outDir, "prompt_macro.txt");
  const sectorsPath = path.join(outDir, "prompt_sectors.txt");
  fs.writeFileSync(macroPath, macroPrompt, "utf-8");
  fs.writeFileSync(sectorsPath, sectorsPrompt, "utf-8");
  console.log(`已生成阶段 1（宏观）: ${macroPath}（${macroPrompt.length.toLocaleString()} 字符，估算 ~${Math.round(macroPrompt.length * 0.72).toLocaleString()} tokens）`);
  console.log(`已生成阶段 2（板块+下周分析）: ${sectorsPath}（${sectorsPrompt.length.toLocaleString()} 字符，估算 ~${Math.round(sectorsPrompt.length * 0.72).toLocaleString()} tokens）`);
  console.log(`共享引用条数: ${citations.length}`);
}
