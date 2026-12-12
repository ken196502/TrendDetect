import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Citation } from "./citations.ts";

// ================= 配置区 =================
const CSV_PATH = "output/consecutive.csv";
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


// ================= 1. 隔夜核心资产快照 (东方财富 push2 行情) =================
/** 东财行情 secid → 展示名、是否按百分比显示（美债收益率）。 */
const MARKET_QUOTES: { secid: string; name: string; percent: boolean }[] = [
  { secid: "100.NDX", name: "纳斯达克100", percent: false },
  { secid: "100.DJIA", name: "道琼斯", percent: false },
  { secid: "100.SPX", name: "标普500", percent: false },
  { secid: "171.US10Y", name: "美国10年期国债收益率", percent: true },
  { secid: "101.GC00Y", name: "COMEX黄金", percent: false },
  { secid: "102.CL00Y", name: "NYMEX原油", percent: false },
  { secid: "133.USDCNH", name: "美元兑离岸人民币", percent: false },
  { secid: "100.UDI", name: "美元指数", percent: false },
];

async function fetchMarketSnapshot(): Promise<SourceItem[]> {
  const secids = MARKET_QUOTES.map((q) => q.secid).join(",");
  const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f12,f13,f14,f2,f3,f4&secids=${secids}`;
  const res = await fetch(url, { headers: { ...UA_HEADER, Referer: "https://quote.eastmoney.com/" } });
  const data = (await res.json()) as any;
  const diff: any[] = data?.data?.diff ?? [];

  const items: SourceItem[] = [];
  for (const quote of MARKET_QUOTES) {
    const hit = diff.find((d) => `${d.f13}.${d.f12}` === quote.secid);
    if (!hit || typeof hit.f2 !== "number") continue;
    const last = hit.f2 as number;
    const pct = typeof hit.f3 === "number" ? (hit.f3 as number) : 0;
    const content = quote.percent
      ? `${quote.name}: ${last.toFixed(3)}%(${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`
      : `${quote.name}: ${last.toFixed(2)}(${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`;
    items.push({
      title: `东方财富行情: ${quote.name}`,
      url: `https://quote.eastmoney.com/unify/r/${quote.secid}`,
      content,
      raw: `f2=${last} f3=${pct}`,
    });
  }
  return items;
}

/** BTC 现货报价（gate.io 公开行情）。 */
async function fetchBtcQuote(): Promise<SourceItem[]> {
  const res = await fetch("https://api.gateio.ws/api/v4/spot/tickers?currency_pair=BTC_USDT", {
    headers: UA_HEADER,
  });
  const list = (await res.json()) as any[];
  const hit = list?.[0];
  if (!hit) return [];
  const last = Number(hit.last);
  const pct = Number(hit.change_percentage);
  return [
    {
      title: "Gate.io 行情: 比特币 BTC/USDT",
      url: "https://www.gate.com/trade/BTC_USDT",
      content: `比特币BTC: ${last.toFixed(0)}(${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`,
      raw: `last=${hit.last} change_percentage=${hit.change_percentage}`,
    },
  ];
}

// ================= 2. 压缩 consecutive.csv =================
function parseMaxBoard(val: string): number {
  const text = String(val ?? "");
  const m = text.match(/(\d+)\s*板/);
  if (m) return Number(m[1]);
  return text.includes("首板") ? 1 : 0;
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

function compressConsecutiveCsv(
  csvPath: string,
  summaryDays = 30,
  detailDays = 5
): string {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf-8"));

  // 按日期分组
  const byDate = new Map<string, ConsecutiveRow[]>();
  for (const row of rows) {
    const list = byDate.get(row.日期) ?? [];
    list.push(row);
    byDate.set(row.日期, list);
  }
  const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));

  // 2.1 近 30 日宏观聚合
  const summaryLines = ["【近30日连板情绪周期概览】"];
  for (const d of dates.slice(0, summaryDays)) {
    const sub = byDate.get(d)!;
    const topRow = sub.reduce((best, cur) =>
      parseMaxBoard(cur.连板) > parseMaxBoard(best.连板) ? cur : best
    );

    const sectorCount = new Map<string, number>();
    for (const r of sub) {
      if (!r.所属板块) continue;
      for (const s of r.所属板块.split("、")) {
        const sec = s.trim();
        if (sec) sectorCount.set(sec, (sectorCount.get(sec) ?? 0) + 1);
      }
    }
    const top3Sec = Array.from(sectorCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${k}(${v})`)
      .join(",");

    summaryLines.push(
      `${d} | 家数:${sub.length} | 最高:${topRow.股票}(${topRow.连板}) | 主线:${top3Sec}`
    );
  }

  // 2.2 最近 5 日紧凑明细
  const detailLines = [`\n【最近${detailDays}个交易日连板梯队明细】`];
  for (const d of dates.slice(0, detailDays)) {
    const sub = byDate.get(d)!;
    detailLines.push(`### ${d} (共${sub.length}家)`);
    for (const r of sub) {
      detailLines.push(
        `- ${r.股票}(${r.连板},${r.封板在开盘第几分钟}): ${r.涨停原因 || ""} [${r.所属板块 || ""}]`
      );
    }
  }

  return [...summaryLines, ...detailLines].join("\n");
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
  now?: Date;
}

export interface BuildPromptResult {
  prompt: string;
  citations: Citation[];
}

export async function buildPrompt(
  csvPath = CSV_PATH,
  opts: BuildPromptOptions = {}
): Promise<BuildPromptResult> {
  const { summaryDays = 30, detailDays = 5, now = new Date() } = opts;
  const nowStr = now.toISOString().replace("T", " ").slice(0, 16);

  const [snapshot, btcQuote, macroNews, policyNews, btcNews, techNews] = await Promise.all([
    safeSection("隔夜行情快照", fetchMarketSnapshot()),
    safeSection("BTC行情", fetchBtcQuote()),
    safeSection("全球宏观快讯", fetchEastmoneyNews(102, "东方财富", MACRO_KEYWORDS, 20)),
    safeSection("A股政策快讯", fetchEastmoneyNews(101, "东方财富", null, 20)),
    safeSection("BTC快讯", fetchRssNews("https://www.panewslab.com/rss.xml", "PANews", BTC_KEYWORDS, 10)),
    safeSection("科技催化", fetchRssNews("https://www.ithome.com/rss/", "IT之家", TECH_KEYWORDS, 10)),
  ]);

  const citations: Citation[] = [];
  const sections: { heading: string; items: SourceItem[] }[] = [
    { heading: "一、隔夜核心资产行情快照", items: [...snapshot, ...btcQuote] },
    { heading: "二、全球宏观与避险（美债 / 黄金 / 纳指）", items: macroNews },
    { heading: "三、加密流动性与硬核科技催化（BTC / 科技）", items: [...btcNews, ...techNews] },
    { heading: "四、A股政策与国内核心电报", items: policyNews },
  ];

  const sectionText = sections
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

  const csvCompressed = compressConsecutiveCsv(csvPath, summaryDays, detailDays);

  const prompt = `你是一名顶级的跨资产宏观与A股短线情绪周期分析师。当前时间：${nowStr}。
请结合以下【隔夜核心资产快照】、【全球宏观/避险/风险偏好快讯】、【加密流动性与科技催化】、【A股政策催化】以及【A股连板情绪周期数据】，输出**严格合法的 JSON**（不要输出任何 JSON 之外的解释文字或 Markdown 标题）。

【1–5 分整数锚点打分标准（禁止小数，禁止 1–10 分）】
从最近 5 个交易日连板梯队主线/支线（连板数据）及隔夜科技、政策催化中，筛选 **3–6 个** 最具代表性的核心板块，对以下 5 个维度分别打 **1–5 整数分**并给出 1–2 句具体理由（无需计算总分/均分，由下游程序统一计算）：
- **macro_support（宏观支撑度）**：1=明显宏观逆风压制，2=偏弱/外围拖累，3=中性/无明显映射，4=外围流动性或核心资产顺风催化，5=全球宏观与海外龙头强共振。
- **policy_support（政策支持度）**：1=监管压制/政策利空，2=缺乏政策催化，3=中性/常规表态，4=明确部委或产业政策扶持，5=顶层重磅政策或突发强催化。
- **theme_freshness（题材新鲜度）**：对照近30日主线演变（连板数据），1=高度审美疲劳/退潮老题材，2=反复炒作/预期透支，3=老题材新分支或轮动回流，4=近期新发酵方向，5=全新硬核逻辑首次引爆。
- **industry_outlook（产业朝阳度）**：1=夕阳/纯概念蹭热点，2=周期偏弱/缺乏景气支撑，3=平稳/存量博弈行业，4=明确景气上行或技术迭代期，5=高景气新质生产力/爆发式成长赛道。
- **capital_control（主力控制度）**：结合近5日连板梯队（连板数据）中的龙头高度、封板早晚（开盘分钟数）、梯队完整度与联动家数，1=散乱跟风/无核心龙头，2=零星首板或弱连板，3=有龙头但梯队一般，4=前排抢筹/梯队清晰，5=高标领涨/一字缩量或强承接且板块梯队完整。

【JSON 输出格式（字段名与枚举值必须严格匹配）】
{
  "global_market": {
    "regime": "牛市主升 | 震荡偏牛 | 震荡分化 | 震荡偏熊 | 熊市避险（五选一）",
    "risk_appetite": "Risk-On | 中性分化 | Risk-Off（三选一）",
    "summary": "2-3句全球市场牛熊核心判断与依据",
    "assets": [
      {
        "asset": "美股三大指数 / 美债收益率与美元 / 黄金与原油 / BTC / 离岸人民币",
        "performance": "隔夜涨跌与点位概括（无数据则写暂无数据）",
        "signal": "偏多 | 中性 | 偏空（三选一）",
        "driver": "1句核心驱动解读"
      }
    ],
    "a_share_cycle": "冰点 | 启动 | 发酵 | 高潮 | 退潮 | 混沌（六选一）",
    "a_share_impact": "结合近30日连板高度与家数（连板数据），说明外部环境对次日A股风险偏好的传导"
  },
  "sectors": [
    {
      "sector": "板块名称",
      "leaders_or_catalyst": "当前代表龙头/连板梯队（连板数据）或海外/政策催化来源；若尚无连板梯队请注明",
      "scores": {
        "macro_support": { "score": 1, "reason": "1-2句依据" },
        "policy_support": { "score": 1, "reason": "1-2句依据" },
        "theme_freshness": { "score": 1, "reason": "1-2句依据" },
        "industry_outlook": { "score": 1, "reason": "1-2句依据" },
        "capital_control": { "score": 1, "reason": "1-2句依据" }
      },
      "risk": "1句该板块次日最需警惕的分歧/兑现/证伪风险"
    }
  ],
  "conclusion": {
    "summary": "3-5句总判断（全球牛熊背景 + A股情绪阶段 + 最强主线与资金共识方向）",
    "focus_sectors": ["主攻板块名"],
    "watch_sectors": ["轮动观察板块名"],
    "avoid_sectors": ["规避/防退潮板块名"],
    "next_day_strategy": "次日接力/分歧低吸/低位补涨思路及明确的盘中风控失效信号"
  }
}

【引用标注要求】
上面各条素材前的 [编号] 是引用编号。凡是 JSON 字符串值中的结论、事实或数据来自某条素材，就在对应句子句末用 [编号] 角标标注出处，例如（[3]）或（[3][7]）。一条素材被多处引用时可重复使用同一编号。不得编造未出现过的编号。
字符串值里不要出现任何其他形式的方括号：第五部分【A股连板情绪周期数据】是本地统计口径、不需要引用编号，涉及它的表述直接写"（连板数据）"即可，不要写成方括号。
不要输出参考资料列表、链接或引用说明，参考资料由程序在渲染报告时统一在文末生成。

${sectionText}

========================================
五、A股连板情绪周期数据（压缩版）
========================================
${csvCompressed}
`;

  return { prompt, citations };
}

/** 直接运行本文件时：生成 prompt_ready.txt（便于单独调试 prompt）。 */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { prompt, citations } = await buildPrompt(CSV_PATH);
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, prompt, "utf-8");
  const estTokens = Math.round(prompt.length * 0.72);
  console.log(`已生成: ${OUTPUT_PATH}`);
  console.log(`引用条数: ${citations.length}`);
  console.log(`总字符数: ${prompt.length.toLocaleString()} | 估算 Token: ~${estTokens.toLocaleString()}`);
}
