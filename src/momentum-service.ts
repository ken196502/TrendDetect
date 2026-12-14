import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { syncMissingDays } from "./jqka.ts";
import {
  CHART_OHLC_BARS,
  calcCombinedMomentum,
  calcPeriodMomentum,
  calcPeriodMomentumFromBars,
  type CombinedMomentum,
  type PeriodMomentum,
} from "./momentum.ts";
import { openDb, queryRecentLimitUpStocks, type RecentLimitUpStock } from "./sqlite.ts";
import { fetchStockMultiPeriodKLines } from "./tencent.ts";

export interface StockMomentumRecord {
  stock: RecentLimitUpStock;
  combined: CombinedMomentum | null;
  day: PeriodMomentum | null;
  week: PeriodMomentum | null;
  month: PeriodMomentum | null;
  error?: string;
}

export interface MomentumDataset {
  generatedAt: string;
  params: {
    days: number;
    minBoards: number;
    window: number;
  };
  totalStocks: number;
  failedStocks: number;
  records: StockMomentumRecord[];
}

export interface MomentumScanOptions {
  days?: number;
  minBoards?: number;
  windowSize?: number;
  concurrency?: number;
  dbPath?: string;
  outCsvPath?: string;
  outJsonPath?: string;
  skipSync?: boolean;
  recalc?: boolean;
  onProgress?: (completed: number, total: number, failed: number, elapsedSec: string) => void;
}

/** 离线重算只改得分，近端 K 线按日期对齐后原样保留。 */
function withPreservedOhlc(
  next: PeriodMomentum | null,
  prev: PeriodMomentum | null,
): PeriodMomentum | null {
  if (!next) return null;
  const ohlc = prev?.ohlc;
  if (!ohlc || ohlc.length === 0) return next;
  const dates = new Set(next.bars.map((bar) => bar.date));
  const aligned = ohlc.filter((bar) => dates.has(bar.date));
  if (aligned.length === 0) return next;
  return { ...next, ohlc: aligned };
}

function formatPctNum(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "";
  return (val * 100).toFixed(2);
}

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function toMomentumCsv(records: StockMomentumRecord[]): string {
  const header = [
    "代码",
    "股票",
    "总动量(%)",
    "方向",
    "总多头分(%)",
    "总空头分(%)",
    "日多头分(%)",
    "日空头分(%)",
    "周多头分(%)",
    "周空头分(%)",
    "月多头分(%)",
    "月空头分(%)",
    "近2周涨停次数",
    "最高板数",
    "最近涨停日",
    "涨停原因",
    "所属板块",
  ];
  const lines = [header.join(",")];
  for (const r of records) {
    lines.push(
      [
        r.stock.code,
        r.stock.name,
        formatPctNum(r.combined?.momentum),
        r.combined?.direction ?? "",
        formatPctNum(r.combined?.bullTotal),
        formatPctNum(r.combined?.bearTotal),
        formatPctNum(r.day?.bull.total),
        formatPctNum(r.day?.bear.total),
        formatPctNum(r.week?.bull.total),
        formatPctNum(r.week?.bear.total),
        formatPctNum(r.month?.bull.total),
        formatPctNum(r.month?.bear.total),
        String(r.stock.limitUpCount),
        String(r.stock.maxBoardCount),
        r.stock.latestLimitUpDate,
        r.stock.latestReason,
        r.stock.latestSectors,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function loop(): Promise<void> {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => loop());
  await Promise.all(workers);
  return results;
}

export async function loadMomentumJson(jsonPath: string): Promise<MomentumDataset> {
  const raw = await readFile(jsonPath, "utf8");
  const parsed = JSON.parse(raw) as MomentumDataset;
  if (!parsed || !Array.isArray(parsed.records)) {
    throw new Error(`动量 JSON 格式无效: ${jsonPath}`);
  }
  return parsed;
}

export function recalcMomentumRecords(
  records: StockMomentumRecord[],
  windowSize = 5,
): StockMomentumRecord[] {
  return records.map((r) => {
    const day = withPreservedOhlc(
      r.day ? calcPeriodMomentumFromBars(r.day.bars, windowSize) : null,
      r.day,
    );
    const week = withPreservedOhlc(
      r.week ? calcPeriodMomentumFromBars(r.week.bars, windowSize) : null,
      r.week,
    );
    const month = withPreservedOhlc(
      r.month ? calcPeriodMomentumFromBars(r.month.bars, windowSize) : null,
      r.month,
    );
    const combined = calcCombinedMomentum(day, week, month);
    return {
      stock: r.stock,
      combined,
      day,
      week,
      month,
      ...(r.error ? { error: r.error } : {}),
    };
  });
}

export async function runMomentumScan(opts: MomentumScanOptions = {}): Promise<MomentumDataset> {
  const days = opts.days ?? 10;
  const minBoards = opts.minBoards ?? 1;
  const windowSize = opts.windowSize ?? 5;
  const concurrency = opts.concurrency ?? 6;
  const dbPath = path.resolve(opts.dbPath ?? "output/trend-detect.db");
  const outCsvPath = opts.outCsvPath ? path.resolve(opts.outCsvPath) : undefined;
  const outJsonPath = opts.outJsonPath ? path.resolve(opts.outJsonPath) : undefined;
  const skipSync = Boolean(opts.skipSync);
  const recalc = Boolean(opts.recalc);

  let records: StockMomentumRecord[];
  let failed = 0;

  if (recalc) {
    if (!outJsonPath) {
      throw new Error("离线重算模式需要指定 outJsonPath");
    }
    const cached = await loadMomentumJson(outJsonPath);
    records = recalcMomentumRecords(cached.records, windowSize);
    failed = records.filter((r) => Boolean(r.error)).length;
  } else {
    const db = openDb(dbPath);
    let stocks: RecentLimitUpStock[];
    try {
      if (!skipSync) {
        await syncMissingDays(db, days);
      }
      stocks = queryRecentLimitUpStocks(db, days, minBoards);
    } finally {
      db.close();
    }

    let completed = 0;
    const startedAt = Date.now();

    records = await runWithConcurrency(stocks, concurrency, async (stock) => {
      try {
        const klines = await fetchStockMultiPeriodKLines(
          stock.code,
          Math.max(windowSize + 3, CHART_OHLC_BARS),
        );
        const day = calcPeriodMomentum(klines.day, windowSize);
        const week = calcPeriodMomentum(klines.week, windowSize);
        const month = calcPeriodMomentum(klines.month, windowSize);
        const combined = calcCombinedMomentum(day, week, month);
        completed += 1;
        if (completed % 100 === 0 || completed === stocks.length) {
          const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
          opts.onProgress?.(completed, stocks.length, failed, elapsed);
        }
        return { stock, combined, day, week, month } satisfies StockMomentumRecord;
      } catch (err) {
        completed += 1;
        failed += 1;
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[momentum] ${stock.code} ${stock.name} 失败: ${msg}`);
        return {
          stock,
          combined: null,
          day: null,
          week: null,
          month: null,
          error: msg,
        } satisfies StockMomentumRecord;
      }
    });
  }

  const sorted = [...records].sort((a, b) => {
    const am = a.combined?.momentum ?? Number.NEGATIVE_INFINITY;
    const bm = b.combined?.momentum ?? Number.NEGATIVE_INFINITY;
    return bm - am;
  });

  const dataset: MomentumDataset = {
    generatedAt: new Date().toISOString(),
    params: { days, minBoards, window: windowSize },
    totalStocks: sorted.length,
    failedStocks: failed,
    records: sorted,
  };

  if (outCsvPath) {
    await mkdir(path.dirname(outCsvPath), { recursive: true });
    await writeFile(outCsvPath, toMomentumCsv(sorted), "utf8");
  }
  if (outJsonPath) {
    await mkdir(path.dirname(outJsonPath), { recursive: true });
    await writeFile(outJsonPath, `${JSON.stringify(dataset, null, 2)}\n`, "utf8");
  }

  return dataset;
}
