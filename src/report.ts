#!/usr/bin/env tsx
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { toCsv } from "./csv.ts";
import { buildPrompt } from "./build_prompt.ts";
import { attachReferences, citationsToCsv, collectCitationIds } from "./citations.ts";
import { syncMissingDays } from "./jqka.ts";
import { openDb, queryLimitUpRows } from "./sqlite.ts";

// 加载 .env：BASE_URL / API_KEY / LLM_MODEL
try {
  process.loadEnvFile(path.resolve(".env"));
} catch {
  // .env 不存在时忽略，后续若环境变量也缺失会明确报错
}

const argv = process.argv.slice(2);
if (argv[0] === "--") argv.shift();

const { values } = parseArgs({
  args: argv,
  options: {
    days: { type: "string", default: "30" },
    db: { type: "string", default: "output/trend-detect.db" },
    csv: { type: "string", default: "output/consecutive.csv" },
    report: { type: "string", default: "output/report.md" },
    refs: { type: "string", default: "output/references.csv" },
    "min-boards": { type: "string", default: "2" },
    model: { type: "string" },
  },
});

const days = Number(values.days);
const minBoards = Number(values["min-boards"]);
if (!Number.isInteger(days) || days <= 0 || !Number.isInteger(minBoards) || minBoards < 1) {
  console.error("用法: pnpm run report -- [--days 30] [--db output/trend-detect.db] [--csv output/consecutive.csv] [--report output/report.md] [--refs output/references.csv] [--min-boards 2] [--model xxx]");
  console.error("  --days        统计区间：最近 N 个交易日（跳过周末和节假日）");
  console.error("  --db          SQLite 数据库路径（node:sqlite）");
  console.error("  --csv         连板股 CSV 输出路径（由 SQLite 统计生成）");
  console.error("  --report      分析报告输出路径（Markdown，编号已还原为引用链接）");
  console.error("  --refs        引用临时 CSV 输出路径（编号,[标题](引用链接),llm读取内容）");
  console.error("  --min-boards  最少板数，默认 2（连板），设为 1 则包含首板");
  console.error("  --model       LLM 模型名，缺省用 .env 的 LLM_MODEL");
  process.exit(1);
}

const dbPath = path.resolve(values.db ?? "output/trend-detect.db");
const csvPath = path.resolve(values.csv ?? "output/consecutive.csv");
const reportPath = path.resolve(values.report ?? "output/report.md");
const refsPath = path.resolve(values.refs ?? "output/references.csv");

const baseUrl = (process.env.BASE_URL ?? "").replace(/\/+$/, "");
const apiKey = process.env.API_KEY ?? "";
const model = values.model ?? process.env.LLM_MODEL ?? "";
if (!baseUrl || !apiKey || !model) {
  console.error(`[report] LLM 配置缺失：BASE_URL=${baseUrl ? "ok" : "缺"} API_KEY=${apiKey ? "ok" : "缺"} LLM_MODEL=${model || "缺"}（请检查 .env）`);
  process.exit(1);
}

console.log(`[report] 最近 ${days} 个交易日连板股（≥${minBoards} 板），库 ${dbPath}`);

// 1. 补齐 SQLite 缺失数据，再从 SQLite 生成统计 CSV
await mkdir(path.dirname(csvPath), { recursive: true });
const db = openDb(dbPath);
try {
  await syncMissingDays(db, days);
  const rows = queryLimitUpRows(db, days, minBoards);
  await writeFile(csvPath, toCsv(rows), "utf8");
  console.log(`[report] 从 SQLite 统计写入 ${csvPath} 共 ${rows.length} 行`);
} finally {
  db.close();
}

// 2. 构建 prompt（隔夜行情 + A股风格指数 + 快讯 + 连板情绪与抱团特征压缩表），并落一份引用临时 CSV
console.log(`[report] 构建 prompt…`);
const { prompt, citations } = await buildPrompt(csvPath, { summaryDays: days, dbPath });
await mkdir(path.dirname(refsPath), { recursive: true });
await writeFile(refsPath, citationsToCsv(citations), "utf8");
console.log(`[report] prompt ${prompt.length.toLocaleString()} 字符，引用 ${citations.length} 条 → ${refsPath}`);

// 3. 调用 LLM（OpenAI 兼容 /chat/completions）
async function callLlm(): Promise<string> {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.6,
    }),
    signal: AbortSignal.timeout(300_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${text.slice(0, 300)}`);
  const data = JSON.parse(text) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") {
    throw new Error(`LLM 响应缺少正文: ${text.slice(0, 300)}`);
  }
  return content;
}

try {
  const raw = await callLlm();
  // 正文保留 [编号] 角标，文末追加“1. [标题](链接)”参考资料列表
  const report = attachReferences(raw, citations);
  const used = collectCitationIds(raw).length;
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, report, "utf8");
  console.log(`[report] 报告已写入 ${reportPath}（引用编号 ${used} 个）\n`);
  console.log(report);
} catch (err) {
  console.error(`[report] LLM 调用失败: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
