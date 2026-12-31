export interface DimensionScore {
  score: number;
  reason: string;
}

export interface SectorDimensionScores {
  macro_support: DimensionScore;
  policy_support: DimensionScore;
  theme_freshness: DimensionScore;
  industry_outlook: DimensionScore;
  theme_grandeur?: DimensionScore;
  substitution_prospect?: DimensionScore;
  capital_control: DimensionScore;
  main_force_control?: DimensionScore;
}

export interface SectorReport {
  rank: number;
  sector: string;
  keywords?: string[];
  leaders_or_catalyst: string;
  scores: SectorDimensionScores;
  risk: string;
  total_score: number;
  average_score: number;
}

export interface GlobalAsset {
  asset: string;
  performance: string;
  signal: '偏多' | '中性' | '偏空' | string;
  driver: string;
}

export interface GlobalMarket {
  regime: string;
  risk_appetite: string;
  summary: string;
  assets: GlobalAsset[];
  a_share_cycle: string;
  short_term_sentiment?: string;
  a_share_impact: string;
}

export interface Conclusion {
  summary: string;
  focus_sectors: string[];
  watch_sectors: string[];
  avoid_sectors: string[];
  next_day_strategy: string;
}

export type Tier = '主攻' | '观察' | '规避' | '未命中';
export type PositionStage = '低位蓄势' | '刚启动' | '中位接力' | '高位预警';
export type ControlLevel = '强控盘' | '较强控盘' | '中性分歧' | '筹码发散' | '主力派发';

export interface StockLhbControl {
  appearances: number;
  latestDate: string;
  latestExplain: string;
  latestSignalTag: string;
  latestSignalType: string;
  latestSuccessRate: number | null;
  totalNetAmtWan: number;
  latestNetRatio: number;
  controlScore: number;
  controlLevel: ControlLevel;
  rating: 1 | 2 | 3 | 4 | 5;
  note: string;
  detailUrl: string;
}

export interface MatchedSectorInfo {
  sector: string;
  rank: number;
  totalScore: number;
  averageScore: number;
  tier: Tier;
  matchedKeywords: string[];
  isDirectLeader: boolean;
  risk: string;
  leadersOrCatalyst: string;
  dimensionScores: SectorDimensionScores;
}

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

export interface WeeklyPick {
  rank: number;
  code: string;
  name: string;
  finalScore: number;
  momentumScore: number;
  newsScore: number;
  activityScore: number;
  riskPenalty?: number;
  riskReasons?: string[];
  maPullbackBonus?: number;
  maPullbackLabels?: string[];
  positionStage?: PositionStage;
  direction: string;
  bullTotal: number;
  bearTotal: number;
  bullBearEdge: number;
  dayBull: number;
  weekBull: number;
  monthBull: number;
  klines?: PickKLines;
  limitUpCount: number;
  maxBoardCount: number;
  /** 连板回溯窗口内最高连板数（龙头判定依据，旧数据可能缺失） */
  ladderMaxBoard?: number;
  latestLimitUpDate: string;
  latestBoards: string;
  latestReason: string;
  latestSectors: string;
  /** 同花顺 block_top 返回的个股介绍说明（若有） */
  reasonInfo?: string;
  matchedSector: MatchedSectorInfo | null;
  allMatchedSectors: string[];
  tier: Tier;
  tags: string[];
  lhbControl?: StockLhbControl | null;
}

export interface ReferenceItem {
  id: number;
  title: string;
  url: string;
}

export interface WeeklyPicksData {
  generatedAt: string;
  params: {
    direction: string;
    onlyMatched: boolean;
    excludeAvoid: boolean;
    momentumWeight: number;
    newsWeight: number;
    activityWeight: number;
  };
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
  globalMarket: GlobalMarket;
  conclusion: Conclusion;
  sectors: SectorReport[];
  picks: WeeklyPick[];
  references: ReferenceItem[];
  stockCodes?: Record<string, string>;
  _meta?: {
    jsonPath: string;
    csvPath: string;
    jsonUpdatedAt: string;
    csvUpdatedAt: string | null;
    csvSizeBytes: number;
    csvRowCount: number;
  };
}
