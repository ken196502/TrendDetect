/** 同花顺涨停池个股。字段与 dataapi/limit_up/limit_up_pool 返回一致。 */
export interface PoolStock {
  code: string;
  name: string;
  first_limit_up_time: string | number;
  last_limit_up_time?: string;
  reason_type?: string;
  high_days?: string;
  change_rate?: number;
  latest?: number;
  limit_up_type?: string;
  market_type?: string;
}

export interface PoolPage {
  limit: number;
  total: number;
  count: number;
  page: number;
}

export interface PoolResponse {
  status_code: number;
  status_msg?: string;
  data?: {
    page?: PoolPage;
    info?: PoolStock[];
    date?: string;
  };
}

/** 同花顺板块涨停。字段与 dataapi/limit_up/block_top 返回一致。 */
export interface BlockStock {
  code: string;
  name: string;
  reason_type?: string;
  reason_info?: string;
  continue_num?: number;
  high?: string;
  first_limit_up_time?: string;
}

export interface BlockItem {
  code: string;
  name: string;
  limit_up_num?: number;
  stock_list?: BlockStock[];
}

export interface BlockResponse {
  status_code: number;
  status_msg?: string;
  data?: BlockItem[];
}

export interface LimitUpRow {
  date: string;
  code: string;
  name: string;
  /** high_days 原文，例如 首板、2天2板 */
  boards: string;
  /** 从 high_days 解析出的板数，首板为 1 */
  boardCount: number;
  sealTime: string;
  sealBucket: string;
  reason: string;
  sectors: string;
  /** 同花顺 block_top 返回的个股异动介绍说明（非热门板块涨停股为空） */
  reasonInfo?: string;
}
