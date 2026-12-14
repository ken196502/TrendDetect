import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildPrompt } from "./build_prompt.ts";
import { citationsToCsv, type Citation } from "./citations.ts";
import { toCsv } from "./csv.ts";
import { parseEvaluationJson, type EvaluationReport } from "./evaluation.ts";
import { syncMissingDays } from "./jqka.ts";
import { openDb, queryLimitUpRows } from "./sqlite.ts";

export interface RunReportOptions {
  days?: number;
  minBoards?: number;
  dbPath?: string;
  csvPath?: string;
  reportPath?: string;
  refsPath?: string;
  model?: string;
  skipSync?: boolean;
  log?: (msg: string) => void;
}

export interface RunReportResult {
  report: EvaluationReport;
  citations: Citation[];
  promptLength: number;
}

export function loadEnvFileSafe(envPath = ".env"): void {
  try {
    process.loadEnvFile(path.resolve(envPath));
  } catch {
    // .env 不存在时忽略，后续若环境变量也缺失会明确报错
  }
}

/**
 * LLM 调用：
 * 1. .env 配置了 BASE_URL/API_KEY/LLM_MODEL 时，走 OpenAI 兼容接口（原有行为）。
 * 2. 未配置时，回退到沙箱内置 LLM（coze-coding-dev-sdk），保证部署环境开箱可用。
 */
export async function callOpenAICompatibleLlm(prompt: string, modelOverride?: string): Promise<string> {
  loadEnvFileSafe();
  const baseUrl = (process.env.BASE_URL ?? "").replace(/\/+$/, "");
  const apiKey = process.env.API_KEY ?? "";
  const model = modelOverride ?? process.env.LLM_MODEL ?? "";

  if (baseUrl && apiKey && model) {
    return callLlmViaOpenAICompatible(baseUrl, apiKey, model, prompt);
  }
  if (modelOverride) {
    throw new Error(
      `LLM 配置缺失：BASE_URL=${baseUrl ? "ok" : "缺"} API_KEY=${apiKey ? "ok" : "缺"} LLM_MODEL=${model || "缺"}（请检查 .env）`,
    );
  }
  return callLlmViaSandboxSdk(prompt);
}

async function callLlmViaOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
): Promise<string> {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0,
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

/** 沙箱内置 LLM 回退（coze-coding-dev-sdk，仅限后端使用）。 */
async function callLlmViaSandboxSdk(prompt: string): Promise<string> {
  const { LLMClient, Config } = await import("coze-coding-dev-sdk");
  const client = new LLMClient(new Config());
  const response = await client.invoke(
    [{ role: "user", content: prompt }],
    { temperature: 0.2, thinking: "disabled" },
  );
  const content = response?.content ?? "";
  if (typeof content !== "string" || content.trim() === "") {
    throw new Error("沙箱 LLM 响应缺少正文");
  }
  return content;
}

export async function loadEvaluationReport(reportPath: string): Promise<EvaluationReport> {
  const raw = await readFile(reportPath, "utf8");
  const parsed = JSON.parse(raw) as EvaluationReport;
  if (!parsed || !parsed.global_market || !Array.isArray(parsed.sectors) || !parsed.conclusion) {
    throw new Error(`评估报告 JSON 格式无效: ${reportPath}`);
  }
  return parsed;
}

export async function runEvaluationReport(opts: RunReportOptions = {}): Promise<RunReportResult> {
  const days = opts.days ?? 30;
  const minBoards = opts.minBoards ?? 2;
  const dbPath = path.resolve(opts.dbPath ?? "output/trend-detect.db");
  const csvPath = path.resolve(opts.csvPath ?? "output/consecutive.csv");
  const reportPath = opts.reportPath ? path.resolve(opts.reportPath) : undefined;
  const refsPath = opts.refsPath ? path.resolve(opts.refsPath) : undefined;
  const log = opts.log ?? console.log;

  await mkdir(path.dirname(csvPath), { recursive: true });
  const db = openDb(dbPath);
  try {
    if (!opts.skipSync) {
      await syncMissingDays(db, days);
    }
    const rows = queryLimitUpRows(db, days, minBoards);
    await writeFile(csvPath, toCsv(rows), "utf8");
    log(`[report] 从 SQLite 统计写入 ${csvPath} 共 ${rows.length} 行`);
  } finally {
    db.close();
  }

  log(`[report] 构建资讯评估 prompt…`);
  const { prompt, citations } = await buildPrompt(csvPath, { summaryDays: days, dbPath });
  if (refsPath) {
    await mkdir(path.dirname(refsPath), { recursive: true });
    await writeFile(refsPath, citationsToCsv(citations), "utf8");
  }
  log(`[report] prompt ${prompt.length.toLocaleString()} 字符，引用 ${citations.length} 条${refsPath ? ` → ${refsPath}` : ""}`);

  const raw = await callOpenAICompatibleLlm(prompt, opts.model);
  const report = parseEvaluationJson(raw, citations);

  if (reportPath) {
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }

  return { report, citations, promptLength: prompt.length };
}
