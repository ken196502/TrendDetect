#!/usr/bin/env tsx
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import type { EvaluationReport } from "./evaluation.ts";
import {
  aggregateLhbByStock,
  fetchRecentLhbRecords,
  type StockLhbControl,
} from "./eastmoney-lhb.ts";
import { backfillRecentReasonInfo, syncMissingDays } from "./jqka.ts";
import {
  loadMomentumJson,
  runMomentumScan,
  type MomentumDataset,
} from "./momentum-service.ts";
import {
  loadEvaluationReport,
  runEvaluationReport,
} from "./report-service.ts";
import { openDb, readAllLimitUpRows } from "./sqlite.ts";
import {
  buildWeeklyPicks,
  formatWeeklyPicksTerminal,
  toWeeklyPicksCsv,
} from "./weekly-picks.ts";

function printHelp(): void {
  console.log(`用法: pnpm run weekly-picks -- [选项]

结合【动量计算模块】与【资讯评估模块】，生成下周潜力个股榜单（终端表格 + CSV + JSON）。

常用选项:
  --top <n>                榜单展示前 N 只个股（默认 20）
  --reuse                  优先复用已有的 momentum.json 和 report.json（若缺失则自动生成）
  --reuse-momentum         复用已有的 momentum.json（不重拉腾讯 K 线）
  --reuse-report           复用已有的 report.json（不重调 LLM）
  --only-matched           仅保留命中资讯评估板块的标的
  --exclude-avoid          排除命中「规避」板块的标的
  --direction <bull|all>   动量方向过滤：bull 仅偏多（默认），all 全部

权重选项（自动归一化）:
  --momentum-weight <num>  动量得分权重（默认 0.45）
  --news-weight <num>      资讯板块权重（默认 0.45）
  --activity-weight <num>  涨停活跃度权重（默认 0.10）

数据与模型选项:
  --days <n>               动量候选池回溯交易日数（默认 10，约2周）
  --report-days <n>        资讯评估连板情绪回溯天数（默认 30）
  --min-boards <n>         动量候选池最少板数（默认 1）
  --window <n>             动量 K 线窗口根数（默认 5）
  --concurrency <n>        腾讯 K 线拉取并发数（默认 6）
  --skip-sync              跳过 SQLite 涨停数据增量同步
  --model <name>           LLM 模型名（缺省用 .env 的 LLM_MODEL）

路径选项:
  --db <path>              SQLite 路径（默认 output/trend-detect.db）
  --momentum-json <path>   动量 JSON 路径（默认 output/momentum.json）
  --report-json <path>     资讯评估 JSON 路径（默认 output/report.json）
  --out-csv <path>         CSV 榜单路径（默认 output/weekly-picks.csv）
  --out-json <path>        JSON 榜单路径（默认 output/weekly-picks.json）
  -h, --help               显示帮助`);
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

const argv = process.argv.slice(2);
if (argv[0] === "--") argv.shift();

const { values } = parseArgs({
  args: argv,
  options: {
    top: { type: "string", default: "20" },
    days: { type: "string", default: "10" },
    "report-days": { type: "string", default: "30" },
    "min-boards": { type: "string", default: "1" },
    window: { type: "string", default: "5" },
    concurrency: { type: "string", default: "6" },
    direction: { type: "string", default: "bull" },
    "only-matched": { type: "boolean", default: false },
    "exclude-avoid": { type: "boolean", default: false },
    "momentum-weight": { type: "string", default: "0.45" },
    "news-weight": { type: "string", default: "0.45" },
    "activity-weight": { type: "string", default: "0.10" },
    reuse: { type: "boolean", default: false },
    "reuse-momentum": { type: "boolean", default: false },
    "reuse-report": { type: "boolean", default: false },
    "skip-sync": { type: "boolean", default: false },
    model: { type: "string" },
    db: { type: "string", default: "output/trend-detect.db" },
    "momentum-json": { type: "string", default: "output/momentum.json" },
    "report-json": { type: "string", default: "output/report.json" },
    "out-csv": { type: "string", default: "output/weekly-picks.csv" },
    "out-json": { type: "string", default: "output/weekly-picks.json" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  printHelp();
  process.exit(0);
}

const topN = Number(values.top);
const days = Number(values.days);
const reportDays = Number(values["report-days"]);
const minBoards = Number(values["min-boards"]);
const windowSize = Number(values.window);
const concurrency = Number(values.concurrency);
const momentumWeight = Number(values["momentum-weight"]);
const newsWeight = Number(values["news-weight"]);
const activityWeight = Number(values["activity-weight"]);
const direction = values.direction === "all" ? "all" : values.direction === "bull" ? "bull" : null;

if (
  !direction ||
  !Number.isInteger(topN) ||
  topN < 1 ||
  !Number.isInteger(days) ||
  days < 1 ||
  !Number.isInteger(reportDays) ||
  reportDays < 1 ||
  !Number.isInteger(minBoards) ||
  minBoards < 1 ||
  !Number.isInteger(windowSize) ||
  windowSize < 2 ||
  !Number.isInteger(concurrency) ||
  concurrency < 1 ||
  !Number.isFinite(momentumWeight) ||
  momentumWeight < 0 ||
  !Number.isFinite(newsWeight) ||
  newsWeight < 0 ||
  !Number.isFinite(activityWeight) ||
  activityWeight < 0 ||
  momentumWeight + newsWeight + activityWeight <= 0
) {
  console.error("[weekly-picks] 参数无效，请使用 --help 查看用法。");
  process.exit(1);
}

const dbPath = path.resolve(values.db ?? "output/trend-detect.db");
const momentumJsonPath = path.resolve(values["momentum-json"] ?? "output/momentum.json");
const momentumCsvPath = path.resolve(path.dirname(momentumJsonPath), "momentum.csv");
const reportJsonPath = path.resolve(values["report-json"] ?? "output/report.json");
const refsCsvPath = path.resolve(path.dirname(reportJsonPath), "references.csv");
const consecutiveCsvPath = path.resolve(path.dirname(reportJsonPath), "consecutive.csv");
const outCsvPath = path.resolve(values["out-csv"] ?? "output/weekly-picks.csv");
const outJsonPath = path.resolve(values["out-json"] ?? "output/weekly-picks.json");

const wantReuseMomentum = Boolean(values.reuse || values["reuse-momentum"]);
const wantReuseReport = Boolean(values.reuse || values["reuse-report"]);
const skipSync = Boolean(values["skip-sync"]);

const canReuseMomentum = wantReuseMomentum && (await fileExists(momentumJsonPath));
const canReuseReport = wantReuseReport && (await fileExists(reportJsonPath));

if (wantReuseMomentum && !canReuseMomentum) {
  console.log(`[weekly-picks] 未找到 ${momentumJsonPath}，将实时执行动量计算…`);
}
if (wantReuseReport && !canReuseReport) {
  console.log(`[weekly-picks] 未找到 ${reportJsonPath}，将实时执行资讯评估…`);
}

// 若任一模块需要实时运行且未跳过同步，先统一做一次 SQLite 补齐
if ((!canReuseMomentum || !canReuseReport) && !skipSync) {
  const syncDays = Math.max(!canReuseMomentum ? days : 0, !canReuseReport ? reportDays : 0);
  console.log(`[weekly-picks] 同步最近 ${syncDays} 个交易日涨停数据到 ${dbPath}…`);
  await mkdir(path.dirname(dbPath), { recursive: true });
  const db = openDb(dbPath);
  try {
    await syncMissingDays(db, syncDays);
  } finally {
    db.close();
  }
}

async function getMomentumDataset(): Promise<MomentumDataset> {
  if (canReuseMomentum) {
    console.log(`[weekly-picks] 复用已有动量数据: ${momentumJsonPath}`);
    return loadMomentumJson(momentumJsonPath);
  }
  console.log(
    `[weekly-picks] 执行动量计算（近 ${days} 个交易日，≥${minBoards}板，窗口=${windowSize}，并发=${concurrency}）…`,
  );
  return runMomentumScan({
    days,
    minBoards,
    windowSize,
    concurrency,
    dbPath,
    outCsvPath: momentumCsvPath,
    outJsonPath: momentumJsonPath,
    skipSync: true,
    onProgress: (completed, total, failed, elapsed) => {
      console.log(`[momentum] 进度 ${completed}/${total}（失败 ${failed}，耗时 ${elapsed}s）`);
    },
  });
}

async function getEvaluationReport(): Promise<EvaluationReport> {
  if (canReuseReport) {
    console.log(`[weekly-picks] 复用已有资讯评估报告: ${reportJsonPath}`);
    return loadEvaluationReport(reportJsonPath);
  }
  console.log(`[weekly-picks] 执行资讯评估（连板回溯 ${reportDays} 天）…`);
  const { report } = await runEvaluationReport({
    days: reportDays,
    minBoards: 2,
    dbPath,
    csvPath: consecutiveCsvPath,
    reportPath: reportJsonPath,
    refsPath: refsCsvPath,
    model: values.model,
    skipSync: true,
  });
  return report;
}

async function getLhbData(): Promise<{
  byStock: Map<string, StockLhbControl>;
  nameCodeMap: Map<string, string>;
}> {
  try {
    const records = await fetchRecentLhbRecords(Math.max(days, 10));
    const byStock = aggregateLhbByStock(records);
    const nameCodeMap = new Map<string, string>();
    for (const rec of records) {
      if (rec.name && rec.code) nameCodeMap.set(rec.name, rec.code);
    }
    console.log(`[weekly-picks] 东财龙虎榜清洗完成：${records.length} 条记录，覆盖 ${byStock.size} 只个股`);
    return { byStock, nameCodeMap };
  } catch (err) {
    console.error(
      `[weekly-picks] 东财龙虎榜抓取失败（非致命，跳过控盘度附加）: ${err instanceof Error ? err.message : err}`,
    );
    return { byStock: new Map(), nameCodeMap: new Map() };
  }
}

try {
  // 三个模块互不干扰，并发执行
  const [momentumDataset, evaluationReport, lhbData] = await Promise.all([
    getMomentumDataset(),
    getEvaluationReport(),
    getLhbData(),
  ]);

  // 合并 SQLite 涨停全量股票与龙虎榜股票的「简称 → 代码」字典，确保报告点名龙头均能生成雪球链接
  const extraNameCodeMap = new Map<string, string>(lhbData.nameCodeMap);
  // 连板回溯窗口（report-days）内每只股票的最高连板数，用于判定龙头「曾进入连板梯队」
  const ladderMaxBoardByCode = new Map<string, number>();
  // 代码 → 同花顺 block_top 最新个股介绍说明（dbRows 按 date DESC 排序，首次命中即最新）
  const extraReasonInfoByCode = new Map<string, string>();
  if (await fileExists(dbPath)) {
    if (!skipSync) {
      const db = openDb(dbPath);
      try {
        await backfillRecentReasonInfo(db, Math.max(days, reportDays));
      } finally {
        db.close();
      }
    }
    try {
      const dbRows = readAllLimitUpRows(dbPath, Math.max(reportDays, 30));
      const ladderDates = [...new Set(dbRows.map((r) => r.date))].sort().reverse().slice(0, reportDays);
      const ladderDateSet = new Set(ladderDates);
      for (const row of dbRows) {
        if (row.name && row.code) extraNameCodeMap.set(row.name, row.code);
        if (row.code && ladderDateSet.has(row.date)) {
          ladderMaxBoardByCode.set(row.code, Math.max(ladderMaxBoardByCode.get(row.code) ?? 0, row.boardCount));
        }
        const info = row.reasonInfo?.trim();
        if (row.code && info && !extraReasonInfoByCode.has(row.code)) {
          extraReasonInfoByCode.set(row.code, info);
        }
      }
    } catch {
      // 忽略本地库读取异常，回退龙虎榜与动量字典
    }
  }

  const weeklyReport = buildWeeklyPicks(
    momentumDataset.records,
    evaluationReport,
    {
      direction,
      onlyMatched: Boolean(values["only-matched"]),
      excludeAvoid: Boolean(values["exclude-avoid"]),
      momentumWeight,
      newsWeight,
      activityWeight,
    },
    lhbData.byStock,
    extraNameCodeMap,
    ladderMaxBoardByCode,
    extraReasonInfoByCode,
  );

  await mkdir(path.dirname(outCsvPath), { recursive: true });
  await mkdir(path.dirname(outJsonPath), { recursive: true });

  await Promise.all([
    writeFile(outCsvPath, toWeeklyPicksCsv(weeklyReport.picks), "utf8"),
    writeFile(outJsonPath, `${JSON.stringify(weeklyReport, null, 2)}\n`, "utf8"),
  ]);

  console.log(formatWeeklyPicksTerminal(weeklyReport, topN));
  console.log(`[weekly-picks] 已生成榜单文件:`);
  console.log(`  - CSV:      ${outCsvPath}`);
  console.log(`  - JSON:     ${outJsonPath}`);
} catch (err) {
  console.error(`[weekly-picks] 执行失败: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
