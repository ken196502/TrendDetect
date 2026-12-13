#!/usr/bin/env tsx
import path from "node:path";
import { parseArgs } from "node:util";
import { runEvaluationReport } from "./report-service.ts";

const argv = process.argv.slice(2);
if (argv[0] === "--") argv.shift();

const { values } = parseArgs({
  args: argv,
  options: {
    days: { type: "string", default: "30" },
    db: { type: "string", default: "output/trend-detect.db" },
    csv: { type: "string", default: "output/consecutive.csv" },
    report: { type: "string", default: "output/report.json" },
    refs: { type: "string", default: "output/references.csv" },
    "min-boards": { type: "string", default: "2" },
    model: { type: "string" },
  },
});

const days = Number(values.days);
const minBoards = Number(values["min-boards"]);
if (!Number.isInteger(days) || days <= 0 || !Number.isInteger(minBoards) || minBoards < 1) {
  console.error("用法: pnpm run report -- [--days 30] [--db output/trend-detect.db] [--csv output/consecutive.csv] [--report output/report.json] [--refs output/references.csv] [--min-boards 2] [--model xxx]");
  console.error("  --days        统计区间：最近 N 个交易日（跳过周末和节假日）");
  console.error("  --db          SQLite 数据库路径（node:sqlite）");
  console.error("  --csv         连板股 CSV 输出路径（由 SQLite 统计生成）");
  console.error("  --report      结构化评估 JSON 输出路径（已校验、程序侧计分排序并附带 references）");
  console.error("  --refs        引用临时 CSV 输出路径（编号,[标题](引用链接),llm读取内容）");
  console.error("  --min-boards  最少板数，默认 2（连板），设为 1 则包含首板");
  console.error("  --model       LLM 模型名，缺省用 .env 的 LLM_MODEL");
  process.exit(1);
}

const dbPath = path.resolve(values.db ?? "output/trend-detect.db");
const csvPath = path.resolve(values.csv ?? "output/consecutive.csv");
const reportPath = path.resolve(values.report ?? "output/report.json");
const refsPath = path.resolve(values.refs ?? "output/references.csv");

console.log(`[report] 最近 ${days} 个交易日连板股（≥${minBoards} 板），库 ${dbPath}`);

try {
  const { report } = await runEvaluationReport({
    days,
    minBoards,
    dbPath,
    csvPath,
    reportPath,
    refsPath,
    model: values.model,
  });
  const output = `${JSON.stringify(report, null, 2)}\n`;
  console.log(`[report] 结构化评估 JSON 已写入 ${reportPath}（板块 ${report.sectors.length} 个，引用 ${report.references.length} 条）\n`);
  console.log(output);
} catch (err) {
  console.error(`[report] LLM 调用或 JSON 解析失败: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
