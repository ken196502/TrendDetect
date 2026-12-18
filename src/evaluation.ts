import { collectCitationIds, type Citation } from "./citations.ts";

/**
 * 结构化评估报告的 JSON Schema、校验与程序侧计分。
 *
 * 评分采用 1–5 分整数（5 档锚点）；
 * 总分、均分与板块排名全部由程序侧解析 JSON 后计算，不依赖 LLM 做算术。
 */

export const REGIME_VALUES = ["牛市主升", "震荡偏牛", "震荡分化", "震荡偏熊", "熊市避险"] as const;
export const RISK_APPETITE_VALUES = ["Risk-On", "中性分化", "Risk-Off"] as const;
export const CYCLE_VALUES = ["冰点", "启动", "发酵", "高潮", "退潮", "混沌"] as const;
export const SIGNAL_VALUES = ["偏多", "中性", "偏空"] as const;

export type MarketRegime = (typeof REGIME_VALUES)[number];
export type RiskAppetite = (typeof RISK_APPETITE_VALUES)[number];
export type AShareCycle = (typeof CYCLE_VALUES)[number];
export type AssetSignal = (typeof SIGNAL_VALUES)[number];
export type ScoreValue = 1 | 2 | 3 | 4 | 5;

export interface DimensionScore {
  score: ScoreValue;
  reason: string;
}

export interface AssetSnapshot {
  asset: string;
  performance: string;
  signal: AssetSignal;
  driver: string;
}

export interface GlobalMarketAnalysis {
  regime: MarketRegime;
  risk_appetite: RiskAppetite;
  summary: string;
  assets: AssetSnapshot[];
  a_share_cycle: AShareCycle;
  /** 第一阶段结合「昨日涨停表现 / 封板率 / 晋级率 / 跌停数」得出的 A 股短线情绪研判 */
  short_term_sentiment?: string;
  a_share_impact: string;
}

export interface SectorScores {
  macro_support: DimensionScore;
  policy_support: DimensionScore;
  theme_freshness: DimensionScore;
  industry_outlook: DimensionScore;
  theme_grandeur: DimensionScore;
  substitution_prospect: DimensionScore;
  capital_control: DimensionScore;
  main_force_control: DimensionScore;
}

export interface SectorEvaluation {
  rank: number;
  sector: string;
  /** LLM 生成的精准匹配核心词（用于下游按涨停原因归类个股；旧 report.json 可能缺失） */
  keywords?: string[];
  leaders_or_catalyst: string;
  scores: SectorScores;
  risk: string;
  /** 以下两项由程序侧根据 8 维得分计算并排序，不依赖 LLM 算术 */
  total_score: number;
  average_score: number;
}

export interface EvaluationConclusion {
  summary: string;
  focus_sectors: string[];
  watch_sectors: string[];
  avoid_sectors: string[];
  next_day_strategy: string;
}

export interface ReportReference {
  id: number;
  title: string;
  url: string;
}

export interface EvaluationReport {
  global_market: GlobalMarketAnalysis;
  sectors: SectorEvaluation[];
  conclusion: EvaluationConclusion;
  references: ReportReference[];
}

export const DIMENSION_LABELS: Record<keyof SectorScores, string> = {
  macro_support: "宏观支撑度",
  policy_support: "政策支持度",
  theme_freshness: "题材新鲜度",
  industry_outlook: "产业朝阳度",
  theme_grandeur: "题材宏大度",
  substitution_prospect: "题材替代前景",
  capital_control: "梯队接力度",
  main_force_control: "主力控盘度",
};

export const DIMENSION_KEYS = [
  "macro_support",
  "policy_support",
  "theme_freshness",
  "industry_outlook",
  "theme_grandeur",
  "substitution_prospect",
  "capital_control",
  "main_force_control",
] as const satisfies readonly (keyof SectorScores)[];

export const MAX_SECTOR_TOTAL_SCORE = DIMENSION_KEYS.length * 5;

/** 从 LLM 输出中提取 JSON 文本（兼容 ```json ... ``` 包裹及尾随逗号）。 */
export function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let text = fenced?.[1]?.trim() ?? trimmed;
  if (!fenced) {
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      text = text.slice(firstBrace, lastBrace + 1);
    }
  }
  // 容错 LLM 偶发的对象/数组尾随逗号（本次 20 次压测中 2/20 均为此类问题）
  return text.replace(/,(\s*[}\]])/g, "$1");
}

function coerceText(val: unknown): string {
  if (typeof val === "string") return val.trim();
  if (Array.isArray(val)) {
    return val.map(coerceText).filter(Boolean).join("；");
  }
  if (val && typeof val === "object") {
    const obj = val as Record<string, unknown>;
    const preferred = obj.text ?? obj.summary ?? obj.reason ?? obj.warning ?? obj.description ?? obj.content;
    if (preferred !== undefined) {
      const text = coerceText(preferred);
      if (text) return text;
    }
    return Object.values(obj).map(coerceText).filter(Boolean).join("；");
  }
  return "";
}

function assertNonEmptyString(val: unknown, field: string): string {
  const text = coerceText(val);
  if (text === "") {
    throw new Error(`字段 ${field} 必须是非空字符串`);
  }
  return text;
}

function assertEnum<T extends string>(val: unknown, allowed: readonly T[], field: string): T {
  if (typeof val === "string" && (allowed as readonly string[]).includes(val)) {
    return val as T;
  }
  throw new Error(`字段 ${field} 值无效: ${JSON.stringify(val)}，允许值: ${allowed.join(" / ")}`);
}

function parseDimension(val: unknown, field: string): DimensionScore {
  if (!val || typeof val !== "object") {
    throw new Error(`字段 ${field} 必须是对象`);
  }
  const obj = val as Record<string, unknown>;
  const score = Number(obj.score);
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw new Error(`字段 ${field}.score 必须是 1–5 整数，收到 ${JSON.stringify(obj.score)}`);
  }
  const reason = assertNonEmptyString(obj.reason, `${field}.reason`);
  return { score: score as ScoreValue, reason };
}

function parseStringArray(val: unknown, field: string): string[] {
  if (!Array.isArray(val)) {
    throw new Error(`字段 ${field} 必须是字符串数组`);
  }
  return val.map((item, i) => assertNonEmptyString(item, `${field}[${i}]`));
}

/** 递归重排 JSON 字符串值里的 [编号] 角标。 */
function renumberStrings<T>(value: T, renumber: Map<number, number>): T {
  if (typeof value === "string") {
    return value.replace(/\[(\d+(?:\s*[,，]\s*\d+)*)\]/g, (match, group: string) => {
      const ids = group.split(/[,，]/).map((v) => Number(v.trim()));
      const mapped = ids.map((id) => renumber.get(id)).filter((v): v is number => v !== undefined);
      return mapped.length > 0 ? `[${mapped.join(",")}]` : match;
    }) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => renumberStrings(item, renumber)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = renumberStrings(v, renumber);
    }
    return out as T;
  }
  return value;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  const jsonText = extractJsonText(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`JSON 解析失败: ${err instanceof Error ? err.message : err}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("顶层 JSON 必须是对象");
  }
  return parsed as Record<string, unknown>;
}

function parseGlobalMarketObj(gmRaw: Record<string, unknown>): GlobalMarketAnalysis {
  const assetsRaw = gmRaw.assets;
  if (!Array.isArray(assetsRaw) || assetsRaw.length === 0) {
    throw new Error("global_market.assets 必须是非空数组");
  }
  const assets: AssetSnapshot[] = assetsRaw.map((item, i) => {
    if (!item || typeof item !== "object") throw new Error(`assets[${i}] 必须是对象`);
    const a = item as Record<string, unknown>;
    return {
      asset: assertNonEmptyString(a.asset, `assets[${i}].asset`),
      performance: assertNonEmptyString(a.performance, `assets[${i}].performance`),
      signal: assertEnum(a.signal, SIGNAL_VALUES, `assets[${i}].signal`),
      driver: assertNonEmptyString(a.driver, `assets[${i}].driver`),
    };
  });

  const shortTermSentiment =
    typeof gmRaw.short_term_sentiment === "string" && gmRaw.short_term_sentiment.trim() !== ""
      ? gmRaw.short_term_sentiment.trim()
      : undefined;

  return {
    regime: assertEnum(gmRaw.regime, REGIME_VALUES, "global_market.regime"),
    risk_appetite: assertEnum(gmRaw.risk_appetite, RISK_APPETITE_VALUES, "global_market.risk_appetite"),
    summary: assertNonEmptyString(gmRaw.summary, "global_market.summary"),
    assets,
    a_share_cycle: assertEnum(gmRaw.a_share_cycle, CYCLE_VALUES, "global_market.a_share_cycle"),
    ...(shortTermSentiment ? { short_term_sentiment: shortTermSentiment } : {}),
    a_share_impact: assertNonEmptyString(gmRaw.a_share_impact, "global_market.a_share_impact"),
  };
}

function parseOptionalKeywords(val: unknown): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (trimmed.length < 2) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out.length > 0 ? out : undefined;
}

function parseSectorsAndConclusionObj(root: Record<string, unknown>): {
  sectors: SectorEvaluation[];
  conclusion: EvaluationConclusion;
} {
  if (!Array.isArray(root.sectors) || root.sectors.length === 0) {
    throw new Error("sectors 必须是非空数组");
  }
  const sectors: SectorEvaluation[] = root.sectors.map((item, i) => {
    if (!item || typeof item !== "object") throw new Error(`sectors[${i}] 必须是对象`);
    const s = item as Record<string, unknown>;
    const sc = s.scores as Record<string, unknown> | undefined;
    if (!sc || typeof sc !== "object") throw new Error(`sectors[${i}].scores 必须是对象`);

    const scores: SectorScores = {
      macro_support: parseDimension(sc.macro_support, `sectors[${i}].scores.macro_support`),
      policy_support: parseDimension(sc.policy_support, `sectors[${i}].scores.policy_support`),
      theme_freshness: parseDimension(sc.theme_freshness, `sectors[${i}].scores.theme_freshness`),
      industry_outlook: parseDimension(sc.industry_outlook, `sectors[${i}].scores.industry_outlook`),
      theme_grandeur: parseDimension(sc.theme_grandeur, `sectors[${i}].scores.theme_grandeur`),
      substitution_prospect: parseDimension(sc.substitution_prospect, `sectors[${i}].scores.substitution_prospect`),
      capital_control: parseDimension(sc.capital_control, `sectors[${i}].scores.capital_control`),
      main_force_control: parseDimension(sc.main_force_control, `sectors[${i}].scores.main_force_control`),
    };

    const total_score = DIMENSION_KEYS.reduce((sum, key) => sum + scores[key].score, 0);
    const average_score = Number((total_score / DIMENSION_KEYS.length).toFixed(1));
    const keywords = parseOptionalKeywords(s.keywords);

    const sectorName = assertNonEmptyString(s.sector, `sectors[${i}].sector`);
    const riskText = coerceText(s.risk ?? s.risk_warning ?? s.risks);
    if (!riskText) {
      console.warn(`[evaluation] sectors[${i}].risk (${sectorName}) 为空，已使用默认风控提示兜底`);
    }

    return {
      rank: 0,
      sector: sectorName,
      ...(keywords ? { keywords } : {}),
      leaders_or_catalyst: assertNonEmptyString(s.leaders_or_catalyst, `sectors[${i}].leaders_or_catalyst`),
      scores,
      risk: riskText || "警惕板块高位分歧、短线资金兑现及逻辑证伪风险",
      total_score,
      average_score,
    };
  });

  sectors.sort((a, b) => b.total_score - a.total_score);
  sectors.forEach((s, idx) => {
    s.rank = idx + 1;
  });

  const cRaw = root.conclusion as Record<string, unknown> | undefined;
  if (!cRaw || typeof cRaw !== "object") {
    throw new Error("缺少 conclusion 对象");
  }
  const conclusion: EvaluationConclusion = {
    summary: assertNonEmptyString(cRaw.summary, "conclusion.summary"),
    focus_sectors: parseStringArray(cRaw.focus_sectors, "conclusion.focus_sectors"),
    watch_sectors: parseStringArray(cRaw.watch_sectors, "conclusion.watch_sectors"),
    avoid_sectors: parseStringArray(cRaw.avoid_sectors, "conclusion.avoid_sectors"),
    next_day_strategy: assertNonEmptyString(cRaw.next_day_strategy, "conclusion.next_day_strategy"),
  };

  return { sectors, conclusion };
}

/** 阶段 1 解析：仅解析并校验 global_market（兼容包裹在 global_market 字段或顶层直接返回）。 */
export function parseGlobalMarketJson(raw: string): GlobalMarketAnalysis {
  const root = parseJsonObject(raw);
  const gmRaw =
    root.global_market && typeof root.global_market === "object" && !Array.isArray(root.global_market)
      ? (root.global_market as Record<string, unknown>)
      : root;
  return parseGlobalMarketObj(gmRaw);
}

/** 阶段 2 解析：解析并校验 sectors + conclusion，程序侧计算 8 维总分、均分与排名。 */
export function parseSectorsAndConclusionJson(raw: string): {
  sectors: SectorEvaluation[];
  conclusion: EvaluationConclusion;
} {
  const root = parseJsonObject(raw);
  return parseSectorsAndConclusionObj(root);
}

/** 将两阶段结果合并为完整 EvaluationReport，并统一重排 [编号] 引用与生成 references。 */
export function assembleEvaluationReport(
  global_market: GlobalMarketAnalysis,
  sectors: SectorEvaluation[],
  conclusion: EvaluationConclusion,
  citations: Citation[] = [],
): EvaluationReport {
  const baseBody = { global_market, sectors, conclusion };
  if (citations.length === 0) {
    return { ...baseBody, references: [] };
  }

  const used = collectCitationIds(JSON.stringify(baseBody))
    .map((id) => citations.find((c) => c.id === id))
    .filter((c): c is Citation => Boolean(c));

  const renumber = new Map<number, number>();
  used.forEach((c, index) => renumber.set(c.id, index + 1));

  const renumberedBody = renumberStrings(baseBody, renumber);
  const references: ReportReference[] = used.map((c, index) => ({
    id: index + 1,
    title: c.title,
    url: c.url,
  }));

  return { ...renumberedBody, references };
}

/**
 * 解析并校验单次完整 LLM 输出的 JSON：
 * 1. 程序侧汇总 8 维得分计算 total_score / average_score，并按总分降序赋予 rank；
 * 2. 若传入 citations，则同步重排文本中的 [编号] 角标并生成 references 数组。
 */
export function parseEvaluationJson(raw: string, citations: Citation[] = []): EvaluationReport {
  const root = parseJsonObject(raw);
  const gmRaw = root.global_market as Record<string, unknown> | undefined;
  if (!gmRaw || typeof gmRaw !== "object") {
    throw new Error("缺少 global_market 对象");
  }
  const global_market = parseGlobalMarketObj(gmRaw);
  const { sectors, conclusion } = parseSectorsAndConclusionObj(root);
  return assembleEvaluationReport(global_market, sectors, conclusion, citations);
}
