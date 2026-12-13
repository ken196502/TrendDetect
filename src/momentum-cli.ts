#!/usr/bin/env tsx
import path from "node:path";
import { parseArgs } from "node:util";
import type { PeriodMomentum } from "./momentum.ts";
import { runMomentumScan, type StockMomentumRecord } from "./momentum-service.ts";

function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "";
  return `${(val * 100).toFixed(2)}%`;
}

function printRankedTable(records: StockMomentumRecord[], limit = 30): void {
  const valid = records.filter((r) => r.combined !== null);
  console.log(`\n=== 日周月汇总纯动量总榜 (Top ${Math.min(limit, valid.length)} / 共 ${valid.length} 只) ===`);
  if (valid.length === 0) {
    console.log("  (无有效标的)");
    return;
  }
  console.log(
    "排名  代码     股票        总动量(向)      日(同向)    周(同向)    月(同向)    涨停次  涨停原因",
  );
  for (let i = 0; i < Math.min(limit, valid.length); i += 1) {
    const r = valid[i]!;
    const c = r.combined!;
    const pick = (p: PeriodMomentum | null): string => {
      if (!p) return "N/A";
      const val = c.direction === "空" ? p.bear.total : p.bull.total;
      return formatPct(val);
    };
    const totalStr = `${formatPct(c.momentum)}(${c.direction})`;
    console.log(
      `${String(i + 1).padStart(3)}   ${r.stock.code.padEnd(8)} ${r.stock.name.padEnd(10)} ` +
        `${totalStr.padEnd(15)} ${pick(r.day).padEnd(11)} ${pick(r.week).padEnd(11)} ${pick(r.month).padEnd(11)} ` +
        `${String(r.stock.limitUpCount).padStart(4)}    ${r.stock.latestReason.slice(0, 28)}`,
    );
  }
}

const argv = process.argv.slice(2);
if (argv[0] === "--") argv.shift();

const { values } = parseArgs({
  args: argv,
  options: {
    days: { type: "string", default: "10" },
    "min-boards": { type: "string", default: "1" },
    window: { type: "string", default: "5" },
    concurrency: { type: "string", default: "6" },
    top: { type: "string", default: "30" },
    db: { type: "string", default: "output/trend-detect.db" },
    out: { type: "string", default: "output/momentum.csv" },
    json: { type: "string", default: "output/momentum.json" },
    "skip-sync": { type: "boolean", default: false },
    recalc: { type: "boolean", default: false },
  },
});

const days = Number(values.days);
const minBoards = Number(values["min-boards"]);
const windowSize = Number(values.window);
const concurrency = Number(values.concurrency);
const topN = Number(values.top);
const skipSync = Boolean(values["skip-sync"]);
const recalc = Boolean(values.recalc);

if (
  !Number.isInteger(days) ||
  days <= 0 ||
  !Number.isInteger(minBoards) ||
  minBoards < 1 ||
  !Number.isInteger(windowSize) ||
  windowSize < 2 ||
  !Number.isInteger(concurrency) ||
  concurrency < 1 ||
  !Number.isInteger(topN) ||
  topN < 1
) {
  console.error(
    "用法: pnpm run momentum -- [--days 10] [--min-boards 1] [--window 5] [--concurrency 6] [--top 30] [--db output/trend-detect.db] [--out output/momentum.csv] [--json output/momentum.json] [--skip-sync] [--recalc]",
  );
  process.exit(1);
}

const dbPath = path.resolve(values.db ?? "output/trend-detect.db");
const outPath = path.resolve(values.out ?? "output/momentum.csv");
const jsonPath = path.resolve(values.json ?? "output/momentum.json");

if (recalc) {
  console.log(`[momentum] 离线重算模式：从 ${jsonPath} 读取已拉取的日/周/月 K 线得分…`);
} else {
  console.log(
    `[momentum] 近 ${days} 个交易日（约2周）涨停去重股票（≥${minBoards}板），开始拉取腾讯日/周/月K并汇总计算 ${windowSize} 根纯动量（并发=${concurrency}）…`,
  );
}

const dataset = await runMomentumScan({
  days,
  minBoards,
  windowSize,
  concurrency,
  dbPath,
  outCsvPath: outPath,
  outJsonPath: jsonPath,
  skipSync,
  recalc,
  onProgress: (completed, total, failed, elapsed) => {
    console.log(`[momentum] 进度 ${completed}/${total}（失败 ${failed}，耗时 ${elapsed}s）`);
  },
});

const sorted = dataset.records;
const failed = dataset.failedStocks;
const posCount = sorted.filter((r) => r.combined !== null && r.combined.momentum > 0).length;
const bullCount = sorted.filter((r) => r.combined?.direction === "多").length;
const bearCount = sorted.filter((r) => r.combined?.direction === "空").length;

console.log(
  `\n[momentum] 完成！CSV → ${outPath}，JSON → ${jsonPath}（成功 ${sorted.length - failed}/${sorted.length}，有效三周期 ${bullCount + bearCount} 只：偏多 ${bullCount} / 偏空 ${bearCount}，总动量>0 共 ${posCount} 只）`,
);

printRankedTable(sorted, topN);
