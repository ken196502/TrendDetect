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

/** LLM 请求整体超时（毫秒），可用 LLM_TIMEOUT_MS 覆盖。 */
const DEFAULT_LLM_TIMEOUT_MS = 600_000;
/** 流式响应两次数据之间允许的最长间隔（毫秒），可用 LLM_IDLE_TIMEOUT_MS 覆盖。 */
const DEFAULT_LLM_IDLE_TIMEOUT_MS = 180_000;
/** LLM 调用最大尝试次数（含首次）。 */
const LLM_MAX_ATTEMPTS = 2;

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name] ?? "");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

/** HTTP 4xx（429 除外）属于配置/参数问题，重试无意义。 */
function isRetryableLlmError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const status = /LLM HTTP (\d{3})/.exec(err.message)?.[1];
  if (status) return status === "429" || Number(status) >= 500;
  return true;
}

async function callLlmViaOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
): Promise<string> {
  const timeoutMs = readPositiveIntEnv("LLM_TIMEOUT_MS", DEFAULT_LLM_TIMEOUT_MS);
  const idleMs = readPositiveIntEnv("LLM_IDLE_TIMEOUT_MS", DEFAULT_LLM_IDLE_TIMEOUT_MS);
  const host = (() => {
    try {
      return new URL(baseUrl).host;
    } catch {
      return baseUrl;
    }
  })();

  let lastErr: unknown;
  for (let attempt = 1; attempt <= LLM_MAX_ATTEMPTS; attempt += 1) {
    const startedAt = Date.now();
    console.log(
      `[report] 调用 LLM：${model} @ ${host}（第 ${attempt}/${LLM_MAX_ATTEMPTS} 次，整体超时 ${timeoutMs / 1000}s，空闲超时 ${idleMs / 1000}s）`,
    );
    try {
      const content = await requestChatCompletionStream(baseUrl, apiKey, model, prompt, {
        timeoutMs,
        idleMs,
      });
      console.log(
        `[report] LLM 响应完成：${content.length} 字符，耗时 ${formatSeconds(Date.now() - startedAt)}`,
      );
      return content;
    } catch (err) {
      lastErr = err;
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `[report] LLM 调用失败（第 ${attempt}/${LLM_MAX_ATTEMPTS} 次，耗时 ${formatSeconds(Date.now() - startedAt)}）: ${message}`,
      );
      if (attempt >= LLM_MAX_ATTEMPTS || !isRetryableLlmError(err)) break;
      console.log(`[report] 准备重试…`);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`LLM 调用失败: ${String(lastErr)}`);
}

interface StreamTimeouts {
  timeoutMs: number;
  idleMs: number;
}

/**
 * 以流式方式请求 chat/completions：
 * - 整体超时 timeoutMs；
 * - 相邻数据块间隔超过 idleMs 视为上游挂起，立刻中断；
 * - 网关忽略 stream 参数返回普通 JSON 时按非流式解析。
 */
async function requestChatCompletionStream(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
  { timeoutMs, idleMs }: StreamTimeouts,
): Promise<string> {
  const controller = new AbortController();
  let abortReason = "";
  const totalTimer = setTimeout(() => {
    abortReason = `整体超时 ${timeoutMs / 1000}s`;
    controller.abort();
  }, timeoutMs);
  let idleTimer: NodeJS.Timeout | undefined;
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      abortReason = `超过 ${idleMs / 1000}s 未收到新数据`;
      controller.abort();
    }, idleMs);
  };
  const cleanup = () => {
    clearTimeout(totalTimer);
    if (idleTimer) clearTimeout(idleTimer);
  };

  armIdle();
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0,
        stream: true,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`LLM HTTP ${res.status}: ${text.slice(0, 300)}`);
    }

    const startedAt = Date.now();
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/event-stream") || !res.body) {
      // 非流式响应无法用「数据块间隔」判断挂起，只保留整体超时
      if (idleTimer) clearTimeout(idleTimer);
      const text = await res.text();
      console.log(`[report] 上游未返回流式响应，按普通 JSON 解析（${formatSeconds(Date.now() - startedAt)}）`);
      const data = JSON.parse(text) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new Error(`LLM 响应缺少正文: ${text.slice(0, 300)}`);
      }
      return content;
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let firstTokenLogged = false;
    for await (const chunk of res.body) {
      armIdle();
      buffer += decoder.decode(chunk as Uint8Array, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") continue;
        let parsed: { choices?: { delta?: { content?: string } }[] };
        try {
          parsed = JSON.parse(payload) as typeof parsed;
        } catch {
          continue;
        }
        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta.length > 0) {
          content += delta;
          if (!firstTokenLogged) {
            firstTokenLogged = true;
            console.log(`[report] LLM 首包到达：${formatSeconds(Date.now() - startedAt)}`);
          }
        }
      }
    }
    if (content.trim() === "") {
      throw new Error(`LLM 流式响应缺少正文（已收到 ${buffer.length} 字符残片）`);
    }
    return content;
  } catch (err) {
    if (abortReason) throw new Error(`LLM 请求被中断：${abortReason}`);
    throw err;
  } finally {
    cleanup();
  }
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
