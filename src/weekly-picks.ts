import type {
  EvaluationReport,
  SectorEvaluation,
} from "./evaluation.ts";
import { formatNetAmtWan, type StockLhbControl } from "./eastmoney-lhb.ts";
import type { TrendDirection, PeriodMomentum } from "./momentum.ts";
import type { StockMomentumRecord } from "./momentum-service.ts";

export type SectorTier = "主攻" | "观察" | "规避" | "中性" | "未命中";
export type PositionStage = "低位蓄势" | "刚启动" | "中位接力" | "高位预警";

export interface MatchedSectorInfo {
  sector: string;
  rank: number;
  totalScore: number;
  averageScore: number;
  tier: SectorTier;
  matchedKeywords: string[];
  isDirectLeader: boolean;
  risk: string;
  leadersOrCatalyst: string;
  dimensionScores: SectorEvaluation["scores"];
}

/** 榜单缩略图用的单根 K 线（近 5 根）。 */
export interface PickKLine {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
}

export interface PickKLines {
  day: PickKLine[];
  week: PickKLine[];
  month: PickKLine[];
}

export interface WeeklyPickItem {
  rank: number;
  code: string;
  name: string;
  finalScore: number;
  momentumScore: number;
  newsScore: number;
  activityScore: number;
  riskPenalty: number;
  riskReasons: string[];
  /** 均线回踩加分（日K最低价低于且收盘价高于 MA5/10/20） */
  maPullbackBonus?: number;
  maPullbackLabels?: string[];
  positionStage: PositionStage;
  direction: TrendDirection;
  bullTotal: number;
  bearTotal: number;
  bullBearEdge: number;
  dayBull: number;
  weekBull: number;
  monthBull: number;
  /** 日 / 周 / 月各最近 5 根 K 线；旧榜单可能缺失 */
  klines?: PickKLines;
  limitUpCount: number;
  maxBoardCount: number;
  /** 连板回溯窗口内最高连板数（龙头判定依据，>= maxBoardCount；旧榜单缺失） */
  ladderMaxBoard?: number;
  latestLimitUpDate: string;
  latestBoards: string;
  latestReason: string;
  latestSectors: string;
  /** 同花顺 block_top 返回的个股介绍说明（若有） */
  reasonInfo?: string;
  matchedSector: MatchedSectorInfo | null;
  allMatchedSectors: string[];
  tier: SectorTier;
  tags: string[];
  /** 东方财富龙虎榜解读清洗与主力控盘度评估（窗口内未上榜为 null） */
  lhbControl?: StockLhbControl | null;
}

export interface WeeklyPicksOptions {
  /** 默认 "bull" 仅保留多头方向个股；"all" 保留全部有效三周期个股 */
  direction?: "bull" | "all";
  /** 是否仅保留命中资讯评估板块的个股 */
  onlyMatched?: boolean;
  /** 是否过滤掉命中规避板块的个股 */
  excludeAvoid?: boolean;
  /** 动量权重，默认 0.45 */
  momentumWeight?: number;
  /** 资讯板块权重，默认 0.45 */
  newsWeight?: number;
  /** 近期涨停活跃度权重，默认 0.10 */
  activityWeight?: number;
}

export interface WeeklyPicksReport {
  generatedAt: string;
  params: Required<WeeklyPicksOptions>;
  stats: {
    totalRecords: number;
    validCombined: number;
    candidatePool: number;
    outputCount: number;
    matchedCount: number;
    focusMatchedCount: number;
    watchMatchedCount: number;
    avoidMatchedCount: number;
  };
  globalMarket: EvaluationReport["global_market"];
  conclusion: EvaluationReport["conclusion"];
  sectors: EvaluationReport["sectors"];
  picks: WeeklyPickItem[];
  references: EvaluationReport["references"];
  /** 报告文本（如龙头梯队与核心催化）中提及个股的「股票简称 → 6位代码」映射，供前端自动生成雪球链接 */
  stockCodes?: Record<string, string>;
}

/**
 * A股常见板块/概念同义词组：用于桥接 LLM 评估板块名与同花顺所属板块/涨停原因。
 */
const SECTOR_SYNONYM_GROUPS: string[][] = [
  ["算力", "东数西算", "AIDC", "数据中心", "液冷", "CPO", "光模块", "共封装光学", "服务器", "算力租赁", "智算", "智算云", "云计算"],
  ["AI", "人工智能", "大模型", "DeepSeek", "AI应用", "AI智能体", "AIGC", "多模态", "智谱", "语料"],
  ["芯片", "半导体", "集成电路", "存储芯片", "存储", "HBM", "光刻机", "IGBT", "功率半导体", "封测", "晶圆", "半导体设备"],
  ["机器人", "人形机器人", "减速器", "具身智能", "丝杠", "滚珠丝杠", "机器视觉", "工业机器人", "灵巧手", "关节模组"],
  ["华为", "鸿蒙", "昇腾", "海思", "鲲鹏", "欧拉"],
  ["文旅", "旅游", "冰雪旅游", "酒店", "餐饮", "景区", "免税", "影视", "院线"],
  ["消费", "大消费", "零售", "百货", "食品", "饮料", "白酒", "家电", "小家电", "乳业", "母婴", "超市", "零食", "谷子经济", "IP经济"],
  ["西部大开发", "西部基建", "新疆", "西藏", "成渝", "陕西"],
  ["可控核聚变", "核聚变", "超导", "托卡马克", "核电"],
  ["商业航天", "卫星", "卫星导航", "航天", "火箭", "星链", "低轨卫星"],
  ["低空经济", "无人机", "eVTOL", "飞行汽车", "通航"],
  ["新能源", "新能源汽车", "固态电池", "锂电", "锂电池", "储能", "光伏", "风电", "充电桩", "氢能", "比亚迪"],
  ["医药", "创新药", "生物医药", "医疗", "中药", "合成生物", "CRO", "减肥药", "体外诊断"],
  ["军工", "国防军工", "航空航天", "军民融合", "大飞机"],
  ["稀土", "稀土永磁", "小金属", "有色金属", "黄金", "贵金属", "铜", "铝", "钨", "锑"],
  ["化工", "化学制品", "磷化工", "氟化工", "煤化工", "化肥", "民爆"],
  ["国企改革", "央企", "国资", "并购重组", "股权转让", "重组"],
  ["地产", "房地产", "建材", "基建", "新型城镇化"],
  ["金融", "券商", "证券", "多元金融", "互金", "互联网金融", "跨境支付", "数字货币", "稳定币", "区块链"],
  ["自动驾驶", "智能驾驶", "无人驾驶", "车联网", "汽车零部件"],
  ["量子", "量子科技", "量子计算", "量子通信", "抗量子"],
  ["信创", "网络安全", "数据安全", "数据要素", "智慧政务"],
  ["消费电子", "苹果", "果链", "AI手机", "AI眼镜", "MR", "VR", "PCB", "面板"],
];

const GENERIC_SUFFIX_RE = /(概念|板块|产业链|产业|行业|主题|方向|主线|支线|赛道|龙头|梯队)$/g;
const ASCII_TOKEN_RE = /^[a-z0-9]+$/;
/** 过宽泛的通用词：即便 LLM 误输出在 keywords 中也不用于个股归类，避免误伤无关标的。 */
const OVERLY_BROAD_KEYWORDS = new Set([
  "ai",
  "科技",
  "概念",
  "板块",
  "主线",
  "支线",
  "龙头",
  "题材",
  "热点",
  "风格",
  "防御",
  "抱团",
  "补涨",
  "反抽",
  "高标",
  "华为",
  "国资",
  "重组",
]);

function normalizeText(text: string): string {
  return text.trim().toLowerCase();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 精确判断文本是否包含关键词：纯英文/数字缩写要求词边界，避免 "ai" 误命中 "aidc"。 */
function textContainsKeyword(text: string, kw: string): boolean {
  if (!text || !kw) return false;
  if (ASCII_TOKEN_RE.test(kw)) {
    const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(kw)}(?:[^a-z0-9]|$)`, "i");
    return re.test(text);
  }
  return text.includes(kw);
}

function stripGenericSuffix(token: string): string {
  let cur = token.trim();
  while (cur.length > 2 && GENERIC_SUFFIX_RE.test(cur)) {
    cur = cur.replace(GENERIC_SUFFIX_RE, "").trim();
  }
  return cur;
}

/** 将板块名或概念串拆分为标准化关键词列表（过滤过短无意义词）。 */
export function extractKeywords(text: string): string[] {
  if (!text) return [];
  const parts = text
    .split(/[、,，/／+＋|｜·・\s()（）【】[\]:：\-与及和]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const set = new Set<string>();
  for (const part of parts) {
    const cleaned = stripGenericSuffix(part);
    if (cleaned.length >= 2) {
      set.add(normalizeText(cleaned));
    }
    if (part.length >= 2 && part !== cleaned) {
      set.add(normalizeText(part));
    }
  }
  return [...set];
}

/** 扩展关键词的同义词集合。 */
function expandWithSynonyms(keywords: string[]): Set<string> {
  const expanded = new Set<string>(keywords);
  for (const group of SECTOR_SYNONYM_GROUPS) {
    const normGroup = group.map(normalizeText);
    const hit = keywords.some((kw) =>
      normGroup.some((g) => {
        if (kw === g) return true;
        // 短 ASCII 词（如 ai / vr / mr / ip）必须精确相等，避免 "ai算力" / "ai眼镜" 过度泛化到整个泛 AI 组
        if (ASCII_TOKEN_RE.test(g) && g.length <= 3) return false;
        if (ASCII_TOKEN_RE.test(kw) && kw.length <= 3) return false;
        if (ASCII_TOKEN_RE.test(g) || ASCII_TOKEN_RE.test(kw)) {
          return textContainsKeyword(kw, g) || textContainsKeyword(g, kw);
        }
        return kw.length >= 2 && g.length >= 2 && (kw.includes(g) || g.includes(kw));
      }),
    );
    if (hit) {
      for (const g of normGroup) expanded.add(g);
    }
  }
  return expanded;
}

function sectorNameMatches(a: string, b: string): boolean {
  const na = normalizeText(stripGenericSuffix(a));
  const nb = normalizeText(stripGenericSuffix(b));
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ka = extractKeywords(a);
  const kb = extractKeywords(b);
  return ka.some((x) => kb.some((y) => x === y || x.includes(y) || y.includes(x)));
}

function resolveSectorTier(
  sectorName: string,
  conclusion: EvaluationReport["conclusion"],
): SectorTier {
  if (conclusion.focus_sectors.some((s) => sectorNameMatches(s, sectorName))) return "主攻";
  if (conclusion.avoid_sectors.some((s) => sectorNameMatches(s, sectorName))) return "规避";
  if (conclusion.watch_sectors.some((s) => sectorNameMatches(s, sectorName))) return "观察";
  return "中性";
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Number(val.toFixed(1));
}

function computePercentileMap(values: number[]): (val: number) => number {
  if (values.length <= 1) return () => 100;
  const sorted = [...values].sort((a, b) => a - b);
  return (val: number) => {
    let below = 0;
    let equal = 0;
    for (const v of sorted) {
      if (v < val) below += 1;
      else if (v === val) equal += 1;
    }
    const rank = below + Math.max(0, equal - 1) * 0.5;
    return (rank / (sorted.length - 1)) * 100;
  };
}

function scoreSectorMatch(
  sector: SectorEvaluation,
  tier: SectorTier,
  isDirectLeader: boolean,
  maxBoardCount: number,
): number {
  // 周度持续性 8 维加权：重点倾斜产业朝阳度(18%)、题材宏大度(16%)、替代前景(15%)、政策支持(13%)与主力控盘度(12%)
  // 兼容历史 5/7 维 report.json（缺失维度按已存在维度权重自动归一化）
  const s = sector.scores as Partial<SectorEvaluation["scores"]>;
  const entries: Array<[number | undefined, number]> = [
    [s.industry_outlook?.score, 0.18],
    [s.theme_grandeur?.score, 0.16],
    [s.substitution_prospect?.score, 0.15],
    [s.policy_support?.score, 0.13],
    [s.main_force_control?.score, 0.12],
    [s.macro_support?.score, 0.1],
    [s.theme_freshness?.score, 0.08],
    [s.capital_control?.score, 0.08],
  ];
  let weightedSum = 0;
  let weightTotal = 0;
  for (const [score, weight] of entries) {
    if (typeof score === "number" && Number.isFinite(score)) {
      weightedSum += score * weight;
      weightTotal += weight;
    }
  }
  const weightedDim = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const base = (weightedDim / 5) * 100;
  const tierAdj = tier === "主攻" ? 8 : tier === "规避" ? -25 : 0;
  // 仅对低位(<=2板)点名标的给予小幅加分，避免对高位连板龙头二次追高加权
  const leaderBonus = isDirectLeader && maxBoardCount <= 2 ? 3 : 0;
  return round1(clamp(base + tierAdj + leaderBonus, 0, 100));
}

interface SectorMatcher {
  sector: SectorEvaluation;
  tier: SectorTier;
  directKeywords: string[];
  expandedKeywords: Set<string>;
}

function buildSectorMatchers(report: EvaluationReport): SectorMatcher[] {
  return report.sectors.map((sector) => {
    const directKeywords = extractKeywords(sector.sector);
    const tier = resolveSectorTier(sector.sector, report.conclusion);

    // 优先使用 LLM 输出的板块专属 keywords（避免硬编码同义词表滞后或误泛化）；旧 report.json 无该字段时回退同义词表
    let expandedKeywords: Set<string>;
    if (sector.keywords && sector.keywords.length > 0) {
      expandedKeywords = new Set<string>(directKeywords);
      for (const rawKw of sector.keywords) {
        for (const kw of extractKeywords(rawKw)) {
          if (kw.length >= 2 && !OVERLY_BROAD_KEYWORDS.has(kw)) {
            expandedKeywords.add(kw);
          }
        }
      }
    } else {
      expandedKeywords = expandWithSynonyms(directKeywords);
    }

    return { sector, tier, directKeywords, expandedKeywords };
  });
}

function matchStockToReport(
  record: StockMomentumRecord,
  matchers: SectorMatcher[],
  conclusion: EvaluationReport["conclusion"],
  ladderMaxBoard: number,
): {
  newsScore: number;
  best: MatchedSectorInfo | null;
  allMatched: string[];
  tier: SectorTier;
  hasAvoidReason: boolean;
} {
  const stockName = record.stock.name.trim();
  const reasonText = normalizeText(record.stock.latestReason);
  const sectorsText = normalizeText(record.stock.latestSectors);
  const stockRawText = `${reasonText} ${sectorsText}`.trim();
  const reasonKeywords = extractKeywords(record.stock.latestReason);
  const stockKeywords = extractKeywords(`${record.stock.latestSectors} ${record.stock.latestReason}`);

  // 检查核心涨停原因是否直接命中“规避”板块
  const avoidMatchers = matchers.filter((m) => m.tier === "规避");
  const hasAvoidReason =
    avoidMatchers.some((m) => {
      for (const kw of m.expandedKeywords) {
        if (kw.length >= 2 && textContainsKeyword(reasonText, kw)) return true;
      }
      return false;
    }) ||
    conclusion.avoid_sectors.some((sec) => {
      const kws = expandWithSynonyms(extractKeywords(sec));
      for (const kw of kws) {
        if (kw.length >= 2 && textContainsKeyword(reasonText, kw)) return true;
      }
      return false;
    });

  const hasExplicitReason = reasonText.length > 0;
  const hits: { info: MatchedSectorInfo; score: number; directHits: number; inReason: boolean }[] = [];

  for (const m of matchers) {
    // 龙头须同时满足：报告点名 + 连板回溯窗口内曾进入连板梯队（ladderMaxBoard >= 2），排除从未连板的抱团池/催化提及股
    const isDirectLeader = Boolean(
      stockName.length >= 2 &&
        ladderMaxBoard >= 2 &&
        m.sector.leaders_or_catalyst.includes(stockName),
    );
    const matchedKeywords = new Set<string>();
    let directHits = 0;
    let inReason = false;

    for (const kw of m.directKeywords) {
      if (textContainsKeyword(reasonText, kw) || reasonKeywords.some((sk) => sk === kw)) {
        matchedKeywords.add(kw);
        directHits += 1;
        inReason = true;
      } else if (!hasExplicitReason && (textContainsKeyword(sectorsText, kw) || stockKeywords.some((sk) => sk === kw))) {
        matchedKeywords.add(kw);
        directHits += 1;
      }
    }
    for (const kw of m.expandedKeywords) {
      if (kw.length < 2) continue;
      if (textContainsKeyword(reasonText, kw)) {
        matchedKeywords.add(kw);
        inReason = true;
      } else if (!hasExplicitReason && (textContainsKeyword(sectorsText, kw) || stockKeywords.some((sk) => sk === kw))) {
        matchedKeywords.add(kw);
      }
    }

    if (isDirectLeader || matchedKeywords.size > 0) {
      let score = scoreSectorMatch(m.sector, m.tier, isDirectLeader, record.stock.maxBoardCount);
      // 仅在缺失涨停原因、回退历史所属板块命中时，给予相关性折价
      if (!isDirectLeader && !inReason && m.tier !== "规避") {
        score = round1(clamp(score - 10, 0, 100));
      }
      // 若核心涨停原因同时踩中规避板块且当前匹配并非规避板块，扣除退潮联动风险分
      if (hasAvoidReason && m.tier !== "规避" && !isDirectLeader) {
        score = round1(clamp(score - 15, 0, 100));
      }
      hits.push({
        score,
        directHits,
        inReason,
        info: {
          sector: m.sector.sector,
          rank: m.sector.rank,
          totalScore: m.sector.total_score,
          averageScore: m.sector.average_score,
          tier: m.tier,
          matchedKeywords: [...matchedKeywords].slice(0, 5),
          isDirectLeader,
          risk: m.sector.risk,
          leadersOrCatalyst: m.sector.leaders_or_catalyst,
          dimensionScores: m.sector.scores,
        },
      });
    }
  }

  if (hits.length > 0) {
    // 优先报告直接点名龙头 > 核心涨停原因命中 > 直接板块词命中 > 板块资讯分高 > 直接关键词命中多 > 板块总分高
    hits.sort((a, b) => {
      if (a.info.isDirectLeader !== b.info.isDirectLeader) {
        return a.info.isDirectLeader ? -1 : 1;
      }
      if (a.inReason !== b.inReason) return a.inReason ? -1 : 1;
      const aHasDirect = a.directHits > 0;
      const bHasDirect = b.directHits > 0;
      if (aHasDirect !== bHasDirect) return aHasDirect ? -1 : 1;
      if (b.score !== a.score) return b.score - a.score;
      if (b.directHits !== a.directHits) return b.directHits - a.directHits;
      return b.info.totalScore - a.info.totalScore;
    });

    const best = hits[0]!;
    return {
      newsScore: best.score,
      best: best.info,
      allMatched: hits.map((h) => h.info.sector),
      tier: best.info.tier,
      hasAvoidReason,
    };
  }

  // 未命中 sectors 列表，但检查是否命中结论中的 avoid_sectors
  const avoidHit =
    hasAvoidReason ||
    conclusion.avoid_sectors.some((sec) => {
      const kws = expandWithSynonyms(extractKeywords(sec));
      for (const kw of kws) {
        if (kw.length >= 2 && textContainsKeyword(stockRawText, kw)) return true;
      }
      return false;
    });
  if (avoidHit) {
    return { newsScore: 20, best: null, allMatched: [], tier: "规避", hasAvoidReason: true };
  }

  return { newsScore: 40, best: null, allMatched: [], tier: "未命中", hasAvoidReason: false };
}

/**
 * 倒 U 型位置/活跃度分：奖励 1-2 板刚启动或首板后回踩蓄势，不再对 3 板以上高位连板线性加分。
 */
function computeActivityScore(
  record: StockMomentumRecord,
  recentTopDates: Set<string>,
): number {
  const boards = record.stock.maxBoardCount;
  const count = record.stock.limitUpCount;
  const isVeryRecent = recentTopDates.has(record.stock.latestLimitUpDate);

  // 1板/2板为主力低位启动与蓄势甜点区，3板及以上递减
  let boardPart = 0;
  if (boards === 1) boardPart = 32;
  else if (boards === 2) boardPart = 26;
  else if (boards === 3) boardPart = 10;
  else boardPart = 0;

  // 近2周1-2次涨停代表有资金记忆但不过热，>=4次过热递减
  let countPart = 0;
  if (count === 1) countPart = 20;
  else if (count === 2) countPart = 24;
  else if (count === 3) countPart = 14;
  else countPart = 6;

  // 首板/2板若非近2日连续加速，说明经过短暂换手蓄势，更适合下周低吸潜伏
  let timingPart = 0;
  if (boards <= 2 && !isVeryRecent) timingPart = 14;
  else if (boards === 1 && isVeryRecent) timingPart = 10;
  else if (boards === 2 && isVeryRecent) timingPart = 4;
  else timingPart = 0;

  return round1(clamp(20 + boardPart + countPart + timingPart, 0, 100));
}

/**
 * 追高与退潮风险评估：对高位连板、退潮期情绪题材施加明确扣分，避免潜力榜沦为接盘榜。
 */
function computeRiskAssessment(
  record: StockMomentumRecord,
  matchedSector: MatchedSectorInfo | null,
  aShareCycle: string,
  recentTopDates: Set<string>,
  lhbControl?: StockLhbControl | null,
): {
  riskPenalty: number;
  riskReasons: string[];
  positionStage: PositionStage;
} {
  const boards = record.stock.maxBoardCount;
  const count = record.stock.limitUpCount;
  const isVeryRecent = recentTopDates.has(record.stock.latestLimitUpDate);
  const isReceding = /退潮|冰点|分歧/.test(aShareCycle);

  let penalty = 0;
  const reasons: string[] = [];

  // 1. 高位连板追高惩罚
  if (boards >= 4) {
    let p = isVeryRecent ? 20 : 14;
    if (isReceding) p *= 1.25;
    penalty += p;
    reasons.push(isVeryRecent ? `近期${boards}板高位追高风险` : `近2周曾达${boards}板高位`);
  } else if (boards === 3) {
    let p = isVeryRecent ? 13 : 7;
    if (isReceding) p *= 1.25;
    penalty += p;
    reasons.push(isVeryRecent ? "近期3板连板分歧风险" : "近2周3板获利盘压力");
  } else if (boards === 2 && isVeryRecent && isReceding) {
    penalty += 3;
    reasons.push("退潮期2板接力分歧");
  }

  // 2. 短期过度活跃（近2周>=4次涨停）
  if (count >= 4) {
    penalty += 4;
    reasons.push(`近2周${count}次涨停短期过热`);
  }

  // 3. 退潮期纯情绪题材折价（行业前景 <= 3 且缺乏宏大产业/强替代逻辑支撑）
  const dimScores = matchedSector?.dimensionScores;
  const industryScore = dimScores?.industry_outlook?.score;
  const grandeurScore = dimScores?.theme_grandeur?.score ?? 0;
  const substitutionScore = dimScores?.substitution_prospect?.score ?? 0;
  const hasHardThemeSupport = grandeurScore >= 4 || substitutionScore >= 4;
  if (isReceding && industryScore !== undefined && industryScore <= 3 && !hasHardThemeSupport) {
    const emotionPenalty = boards >= 2 ? 7 : 3;
    penalty += emotionPenalty;
    reasons.push(`退潮期弱产业逻辑(前景${industryScore}/5)情绪退潮风险`);
  }

  // 3.5 龙虎榜主力控盘风控（清洗识别拉萨散户接盘或机构/主力集中派发）
  if (lhbControl) {
    if (lhbControl.latestSignalType === "lhasa_buy") {
      penalty += 3;
      reasons.push(`龙虎榜${lhbControl.latestSignalTag}(控盘${lhbControl.controlScore}分)筹码偏散`);
    } else if (lhbControl.controlLevel === "主力派发") {
      penalty += 5;
      reasons.push(`龙虎榜${lhbControl.latestSignalTag}(净${formatNetAmtWan(lhbControl.totalNetAmtWan)})主力派发风险`);
    }
  }

  // 4. 判定位置阶段
  let positionStage: PositionStage;
  if (boards >= 3 || count >= 4) {
    positionStage = "高位预警";
  } else if (boards === 2 && isVeryRecent) {
    positionStage = "中位接力";
  } else if (boards === 1 && isVeryRecent) {
    positionStage = "刚启动";
  } else {
    positionStage = "低位蓄势";
  }

  return {
    riskPenalty: round1(penalty),
    riskReasons: reasons,
    positionStage,
  };
}

/** 均线回踩加分分值：最新日K最低价跌破但收盘价站回 MA5/MA10/MA20 任一均线，且非近5日最高价（排除高位放量突破形态）。 */
const MA_PULLBACK_BONUS = 5;

function computeMaPullbackBonus(ohlc: PeriodMomentum["ohlc"]): { bonus: number; labels: string[] } {
  if (!ohlc || ohlc.length === 0) return { bonus: 0, labels: [] };
  const latest = ohlc[ohlc.length - 1]!;
  // 近5日（含最新）最高价由最新一根创出时不算回踩，而是新高突破
  const recent5 = ohlc.slice(-5);
  const recent5High = Math.max(...recent5.map((b) => b.high));
  if (latest.high >= recent5High) return { bonus: 0, labels: [] };
  const labels: string[] = [];
  for (const period of [5, 10, 20]) {
    if (ohlc.length < period) continue;
    const closes = ohlc.slice(-period).reduce((sum, b) => sum + b.close, 0);
    const ma = closes / period;
    if (latest.low < ma && latest.close > ma) labels.push(`MA${period}`);
  }
  return { bonus: labels.length > 0 ? MA_PULLBACK_BONUS : 0, labels };
}

/** 榜单携带的 K 线根数：日线看形态、周/月线看趋势，控制 JSON 体积。 */
const PICK_KLINE_BARS = { day: 30, week: 12, month: 12 } as const;

function toPickKLines(period: PeriodMomentum | null, maxBars: number): PickKLine[] {
  const bars = period?.ohlc;
  if (!bars || bars.length === 0) return [];
  return bars.slice(-maxBars).map((bar) => ({
    date: bar.date,
    open: bar.open,
    close: bar.close,
    high: bar.high,
    low: bar.low,
  }));
}

/**
 * 融合动量计算结果与资讯评估报告，生成下周潜力个股榜单。
 */
/** 收集评估报告正文（尤其是龙头梯队与核心催化）中提及个股的「名称 → 6位代码」字典。 */
function collectMentionedStockCodes(
  evaluation: EvaluationReport,
  momentumRecords: StockMomentumRecord[],
  extraNameCodeMap?: Map<string, string>,
): Record<string, string> {
  const combined = new Map<string, string>();
  if (extraNameCodeMap) {
    for (const [name, code] of extraNameCodeMap.entries()) {
      const cleanName = name.trim();
      const cleanCode = code.trim();
      if (cleanName.length >= 2 && /^\d{6}$/.test(cleanCode)) {
        combined.set(cleanName, cleanCode);
      }
    }
  }
  for (const rec of momentumRecords) {
    const cleanName = rec.stock.name.trim();
    const cleanCode = rec.stock.code.trim();
    if (cleanName.length >= 2 && /^\d{6}$/.test(cleanCode)) {
      combined.set(cleanName, cleanCode);
    }
  }
  if (combined.size === 0) return {};

  const corpusParts: string[] = [evaluation.conclusion.summary, evaluation.conclusion.next_day_strategy];
  for (const s of evaluation.sectors) {
    corpusParts.push(s.leaders_or_catalyst, s.risk);
    for (const dim of Object.values(s.scores)) {
      if (dim?.reason) corpusParts.push(dim.reason);
    }
  }
  const corpus = corpusParts.join("\n");

  const result: Record<string, string> = {};
  for (const [name, code] of combined.entries()) {
    if (corpus.includes(name)) {
      result[name] = code;
    }
  }
  return result;
}

export function buildWeeklyPicks(
  momentumRecords: StockMomentumRecord[],
  evaluation: EvaluationReport,
  opts: WeeklyPicksOptions = {},
  lhbByStock?: Map<string, StockLhbControl>,
  extraNameCodeMap?: Map<string, string>,
  /** 代码 → 连板回溯窗口（report-days）内最高连板数，用于判定「曾进入连板梯队」；缺失时回退候选池 maxBoardCount */
  ladderMaxBoardByCode?: Map<string, number>,
  /** 代码 → 同花顺 block_top 最新个股介绍说明（覆盖缓存 momentum.json 中缺失的场景） */
  extraReasonInfoByCode?: Map<string, string>,
): WeeklyPicksReport {
  const direction = opts.direction ?? "bull";
  const onlyMatched = opts.onlyMatched ?? false;
  const excludeAvoid = opts.excludeAvoid ?? false;

  const rawMw = opts.momentumWeight ?? 0.45;
  const rawNw = opts.newsWeight ?? 0.45;
  const rawAw = opts.activityWeight ?? 0.10;
  const weightSum = rawMw + rawNw + rawAw;
  if (!Number.isFinite(weightSum) || weightSum <= 0) {
    throw new Error("权重之和必须大于 0");
  }
  const momentumWeight = rawMw / weightSum;
  const newsWeight = rawNw / weightSum;
  const activityWeight = rawAw / weightSum;

  const validCombined = momentumRecords.filter(
    (r): r is StockMomentumRecord & { combined: NonNullable<StockMomentumRecord["combined"]> } =>
      r.combined !== null && r.day !== null && r.week !== null && r.month !== null,
  );

  const candidates =
    direction === "bull"
      ? validCombined.filter((r) => r.combined.direction === "多")
      : validCombined;

  // 统计最近 2 个交易日用于近端活跃度加分
  const distinctDates = Array.from(new Set(candidates.map((r) => r.stock.latestLimitUpDate))).sort(
    (a, b) => b.localeCompare(a),
  );
  const recentTopDates = new Set(distinctDates.slice(0, 2));

  // 在候选池内计算多头纯动量与多空净优势的百分位
  const bullPctFn = computePercentileMap(candidates.map((r) => r.combined.bullTotal));
  const edgePctFn = computePercentileMap(
    candidates.map((r) => r.combined.bullTotal - r.combined.bearTotal),
  );

  const matchers = buildSectorMatchers(evaluation);

  let matchedCount = 0;
  let focusMatchedCount = 0;
  let watchMatchedCount = 0;
  let avoidMatchedCount = 0;

  const items: WeeklyPickItem[] = [];

  for (const r of candidates) {
    const bullTotal = r.combined.bullTotal;
    const bearTotal = r.combined.bearTotal;
    const bullBearEdge = bullTotal - bearTotal;

    const bullPct = bullPctFn(bullTotal);
    const edgePct = edgePctFn(bullBearEdge);
    const momentumScore = round1(0.7 * bullPct + 0.3 * edgePct);

    const ladderMaxBoard = Math.max(r.stock.maxBoardCount, ladderMaxBoardByCode?.get(r.stock.code) ?? 0);
    const match = matchStockToReport(r, matchers, evaluation.conclusion, ladderMaxBoard);
    if (match.best) matchedCount += 1;
    if (match.tier === "主攻") focusMatchedCount += 1;
    else if (match.tier === "观察") watchMatchedCount += 1;
    else if (match.tier === "规避") avoidMatchedCount += 1;

    if (onlyMatched && !match.best) continue;
    if (excludeAvoid && match.tier === "规避") continue;

    const lhbControl = lhbByStock?.get(r.stock.code) ?? null;
    const activityScore = computeActivityScore(r, recentTopDates);
    const { riskPenalty, riskReasons, positionStage } = computeRiskAssessment(
      r,
      match.best,
      evaluation.global_market.a_share_cycle,
      recentTopDates,
      lhbControl,
    );
    const maPullback = computeMaPullbackBonus(r.day?.ohlc);
    const rawFinalScore =
      momentumScore * momentumWeight +
      match.newsScore * newsWeight +
      activityScore * activityWeight;
    const finalScore = round1(clamp(rawFinalScore + maPullback.bonus - riskPenalty, 0, 100));

    const tags: string[] = [];
    tags.push(positionStage);
    if (maPullback.bonus > 0) tags.push(`回踩${maPullback.labels.join("/")}`);
    if (match.tier === "主攻") tags.push("主攻主线");
    else if (match.tier === "观察") tags.push("轮动观察");
    else if (match.tier === "规避") tags.push("防退潮规避");
    if (match.hasAvoidReason && match.tier !== "规避") tags.push("含规避题材");
    if (match.best?.isDirectLeader) {
      tags.push(ladderMaxBoard >= 3 ? "高位龙头(防分歧)" : "报告点名龙头");
    }
    if (lhbControl) {
      if (lhbControl.controlLevel === "强控盘") tags.push("龙虎榜强控盘");
      if (lhbControl.latestSignalType === "multi_inst_buy") tags.push("多机构买入");
      if (lhbControl.latestSignalType === "lhasa_buy") tags.push("拉萨散户接盘");
      if (lhbControl.controlLevel === "主力派发") tags.push("龙虎榜主力派发");
    }
    if (momentumScore >= 80) tags.push("多头动量前20%");
    if (r.stock.maxBoardCount >= 2) tags.push(`最高${r.stock.maxBoardCount}板`);
    if (r.stock.limitUpCount >= 2) tags.push(`近2周${r.stock.limitUpCount}次涨停`);

    const reasonInfo = (extraReasonInfoByCode?.get(r.stock.code) || r.stock.latestReasonInfo || "").trim();

    items.push({
      rank: 0,
      code: r.stock.code,
      name: r.stock.name,
      finalScore,
      momentumScore,
      newsScore: match.newsScore,
      activityScore,
      riskPenalty,
      riskReasons,
      ...(maPullback.bonus > 0
        ? { maPullbackBonus: maPullback.bonus, maPullbackLabels: maPullback.labels }
        : {}),
      positionStage,
      direction: r.combined.direction,
      bullTotal,
      bearTotal,
      bullBearEdge,
      dayBull: r.day!.bull.total,
      weekBull: r.week!.bull.total,
      monthBull: r.month!.bull.total,
      klines: {
        day: toPickKLines(r.day, PICK_KLINE_BARS.day),
        week: toPickKLines(r.week, PICK_KLINE_BARS.week),
        month: toPickKLines(r.month, PICK_KLINE_BARS.month),
      },
      limitUpCount: r.stock.limitUpCount,
      maxBoardCount: r.stock.maxBoardCount,
      ladderMaxBoard,
      latestLimitUpDate: r.stock.latestLimitUpDate,
      latestBoards: r.stock.latestBoards,
      latestReason: r.stock.latestReason,
      latestSectors: r.stock.latestSectors,
      ...(reasonInfo ? { reasonInfo } : {}),
      matchedSector: match.best,
      allMatchedSectors: match.allMatched,
      tier: match.tier,
      tags,
      lhbControl,
    });
  }

  items.sort((a, b) => {
    if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
    if (b.newsScore !== a.newsScore) return b.newsScore - a.newsScore;
    if (b.momentumScore !== a.momentumScore) return b.momentumScore - a.momentumScore;
    return b.bullTotal - a.bullTotal;
  });

  items.forEach((item, idx) => {
    item.rank = idx + 1;
  });

  const stockCodes = collectMentionedStockCodes(evaluation, momentumRecords, extraNameCodeMap);

  return {
    generatedAt: new Date().toISOString(),
    params: {
      direction,
      onlyMatched,
      excludeAvoid,
      momentumWeight: Number(momentumWeight.toFixed(3)),
      newsWeight: Number(newsWeight.toFixed(3)),
      activityWeight: Number(activityWeight.toFixed(3)),
    },
    stats: {
      totalRecords: momentumRecords.length,
      validCombined: validCombined.length,
      candidatePool: candidates.length,
      outputCount: items.length,
      matchedCount,
      focusMatchedCount,
      watchMatchedCount,
      avoidMatchedCount,
    },
    globalMarket: evaluation.global_market,
    conclusion: evaluation.conclusion,
    sectors: evaluation.sectors,
    picks: items,
    references: evaluation.references,
    ...(Object.keys(stockCodes).length > 0 ? { stockCodes } : {}),
  };
}

// ================= 输出格式化：CSV / 终端表格 =================

function formatPct(val: number): string {
  return `${(val * 100).toFixed(1)}%`;
}

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function toWeeklyPicksCsv(picks: WeeklyPickItem[]): string {
  const header = [
    "排名",
    "代码",
    "股票",
    "综合分",
    "动量分",
    "资讯分",
    "活跃度分",
    "风险扣分",
    "均线回踩加分",
    "位置阶段",
    "方向",
    "总多头分(%)",
    "多空净优势(%)",
    "日多头(%)",
    "周多头(%)",
    "月多头(%)",
    "命中板块",
    "板块定位",
    "板块总分",
    "龙虎榜控盘分",
    "龙虎榜控盘等级",
    "龙虎榜解读",
    "标签",
    "近2周涨停次数",
    "最高板数",
    "最近涨停日",
    "涨停原因",
    "所属板块",
  ];
  const lines = [header.join(",")];
  for (const p of picks) {
    lines.push(
      [
        String(p.rank),
        p.code,
        p.name,
        p.finalScore.toFixed(1),
        p.momentumScore.toFixed(1),
        p.newsScore.toFixed(1),
        p.activityScore.toFixed(1),
        p.riskPenalty > 0 ? `-${p.riskPenalty.toFixed(1)}` : "0.0",
        p.maPullbackBonus ? `+${p.maPullbackBonus}(${p.maPullbackLabels?.join("/")})` : "0",
        p.positionStage,
        p.direction,
        (p.bullTotal * 100).toFixed(2),
        (p.bullBearEdge * 100).toFixed(2),
        (p.dayBull * 100).toFixed(2),
        (p.weekBull * 100).toFixed(2),
        (p.monthBull * 100).toFixed(2),
        p.matchedSector?.sector ?? "",
        p.tier,
        p.matchedSector
          ? `${p.matchedSector.totalScore}/${Math.max(1, Object.keys(p.matchedSector.dimensionScores ?? {}).length) * 5}`
          : "",
        p.lhbControl ? p.lhbControl.controlScore.toFixed(1) : "",
        p.lhbControl ? p.lhbControl.controlLevel : "",
        p.lhbControl
          ? `${p.lhbControl.latestSignalTag}(净${formatNetAmtWan(p.lhbControl.totalNetAmtWan)})`
          : "",
        p.tags.join(" | "),
        String(p.limitUpCount),
        String(p.maxBoardCount),
        p.latestLimitUpDate,
        p.latestReason,
        p.latestSectors,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

/** 估算终端显示宽度（CJK 字符按 2 列宽计）。 */
function displayWidth(str: string): number {
  let w = 0;
  for (const ch of str) {
    const cp = ch.codePointAt(0) ?? 0;
    w += cp > 0x2e7f ? 2 : 1;
  }
  return w;
}

function padEndDisplay(str: string, targetWidth: number): string {
  const cur = displayWidth(str);
  if (cur >= targetWidth) return str;
  return str + " ".repeat(targetWidth - cur);
}

function truncateDisplay(str: string, maxWidth: number): string {
  let w = 0;
  let out = "";
  for (const ch of str) {
    const cw = (ch.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1;
    if (w + cw > maxWidth - 1) return `${out}…`;
    out += ch;
    w += cw;
  }
  return out;
}

export function formatWeeklyPicksTerminal(report: WeeklyPicksReport, topN = 20): string {
  const gm = report.globalMarket;
  const c = report.conclusion;
  const topPicks = report.picks.slice(0, topN);
  const lines: string[] = [];

  lines.push("");
  lines.push("======================================================================================================");
  lines.push(
    `  下周潜力个股榜单 (Top ${topPicks.length} / 候选 ${report.stats.outputCount} 只，命中热点板块 ${report.stats.matchedCount} 只)`,
  );
  lines.push("======================================================================================================");
  lines.push(
    `  宏观定调: ${gm.regime} | 风险偏好: ${gm.risk_appetite} | A股情绪: ${gm.a_share_cycle}`,
  );
  lines.push(
    `  主攻板块: ${c.focus_sectors.join("、") || "无"} | 观察: ${c.watch_sectors.join("、") || "无"} | 规避: ${c.avoid_sectors.join("、") || "无"}`,
  );
  lines.push(
    `  评分权重: 动量 ${(report.params.momentumWeight * 100).toFixed(0)}% + 资讯 ${(report.params.newsWeight * 100).toFixed(0)}% + 活跃度 ${(report.params.activityWeight * 100).toFixed(0)}%`,
  );
  lines.push("------------------------------------------------------------------------------------------------------");

  if (topPicks.length === 0) {
    lines.push("  (当前过滤条件下无符合条件的标的)");
    return lines.join("\n");
  }

  lines.push(
    `${padEndDisplay("排名", 5)} ${padEndDisplay("代码", 8)} ${padEndDisplay("股票", 10)} ` +
      `${padEndDisplay("综合", 6)} ${padEndDisplay("动量", 6)} ${padEndDisplay("资讯", 6)} ` +
      `${padEndDisplay("总多头", 9)} ${padEndDisplay("命中板块(定位)", 22)} ${padEndDisplay("涨停", 7)} 核心原因`,
  );

  for (const p of topPicks) {
    const sectorStr = p.matchedSector
      ? `${p.matchedSector.sector}(${p.tier}${p.matchedSector.isDirectLeader ? "★" : ""})`
      : `—(${p.tier})`;
    lines.push(
      `${padEndDisplay(String(p.rank), 5)} ` +
        `${padEndDisplay(p.code, 8)} ` +
        `${padEndDisplay(truncateDisplay(p.name, 10), 10)} ` +
        `${padEndDisplay(p.finalScore.toFixed(1), 6)} ` +
        `${padEndDisplay(p.momentumScore.toFixed(1), 6)} ` +
        `${padEndDisplay(p.newsScore.toFixed(1), 6)} ` +
        `${padEndDisplay(formatPct(p.bullTotal), 9)} ` +
        `${padEndDisplay(truncateDisplay(sectorStr, 22), 22)} ` +
        `${padEndDisplay(`${p.limitUpCount}次/${p.maxBoardCount}板`, 7)} ` +
        `${truncateDisplay(p.latestReason, 32)}`,
    );
  }

  lines.push("------------------------------------------------------------------------------------------------------");
  lines.push(`  策略提示: ${c.next_day_strategy}`);
  lines.push("");

  return lines.join("\n");
}
