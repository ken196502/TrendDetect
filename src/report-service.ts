import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildTwoStagePrompts } from "./build_prompt.ts";
import { citationsToCsv, type Citation } from "./citations.ts";
import { toCsv } from "./csv.ts";
import {
  assembleEvaluationReport,
  parseGlobalMarketJson,
  parseSectorsAndConclusionJson,
  type EvaluationReport,
} from "./evaluation.ts";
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
  macroPromptLength: number;
  sectorsPromptLength: number;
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
export async function callOpenAICompatibleLlm(
  prompt: string,
  modelOverride?: string,
  stageLabel?: string,
): Promise<string> {
  loadEnvFileSafe();
  const baseUrl = (process.env.BASE_URL ?? "").replace(/\/+$/, "");
  const apiKey = process.env.API_KEY ?? "";
  const model = modelOverride ?? process.env.LLM_MODEL ?? "";

  if (baseUrl && apiKey && model) {
    return callLlmViaOpenAICompatible(baseUrl, apiKey, model, prompt, stageLabel);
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

function readOptionalExtraBody(): Record<string, unknown> {
  const raw = (process.env.LLM_EXTRA_BODY ?? "").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    console.warn("[report] 忽略无效的 LLM_EXTRA_BODY（需为合法 JSON 对象）");
  }
  return {};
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
  stageLabel?: string,
): Promise<string> {
  const timeoutMs = readPositiveIntEnv("LLM_TIMEOUT_MS", DEFAULT_LLM_TIMEOUT_MS);
  const idleMs = readPositiveIntEnv("LLM_IDLE_TIMEOUT_MS", DEFAULT_LLM_IDLE_TIMEOUT_MS);
  const tag = stageLabel ? `[report:${stageLabel}]` : "[report]";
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
      `${tag} 调用 LLM：${model} @ ${host}（第 ${attempt}/${LLM_MAX_ATTEMPTS} 次，整体超时 ${timeoutMs / 1000}s，空闲超时 ${idleMs / 1000}s）`,
    );
    try {
      const content = await requestChatCompletionStream(baseUrl, apiKey, model, prompt, {
        timeoutMs,
        idleMs,
        tag,
      });
      console.log(
        `${tag} LLM 响应完成：${content.length} 字符，耗时 ${formatSeconds(Date.now() - startedAt)}`,
      );
      return content;
    } catch (err) {
      lastErr = err;
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `${tag} LLM 调用失败（第 ${attempt}/${LLM_MAX_ATTEMPTS} 次，耗时 ${formatSeconds(Date.now() - startedAt)}）: ${message}`,
      );
      if (attempt >= LLM_MAX_ATTEMPTS || !isRetryableLlmError(err)) break;
      console.log(`${tag} 准备重试…`);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`LLM 调用失败: ${String(lastErr)}`);
}

interface StreamTimeouts {
  timeoutMs: number;
  idleMs: number;
  tag: string;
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
  { timeoutMs, idleMs, tag }: StreamTimeouts,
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
    const extraBody = readOptionalExtraBody();
    const maxTokens = readPositiveIntEnv("LLM_MAX_TOKENS", 0);
    const requestBody: Record<string, unknown> = {
      ...extraBody,
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0,
      stream: true,
      ...(maxTokens > 0 ? { max_tokens: maxTokens } : {}),
    };

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        Accept: "text/event-stream",
      },
      body: JSON.stringify(requestBody),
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
      console.log(`${tag} 上游未返回流式响应，按普通 JSON 解析（${formatSeconds(Date.now() - startedAt)}）`);
      const data = JSON.parse(text) as {
        error?: { message?: string } | string;
        choices?: { message?: { content?: string } }[];
      };
      if (data.error) {
        const errMsg = typeof data.error === "string" ? data.error : data.error.message ?? JSON.stringify(data.error);
        throw new Error(`LLM 上游错误: ${errMsg}`);
      }
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new Error(`LLM 响应缺少正文: ${text.slice(0, 300)}`);
      }
      return content;
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let reasoningChars = 0;
    let chunkCount = 0;
    let eventCount = 0;
    let finishReason: string | null = null;
    let lastEventSample = "";
    let firstReasoningLogged = false;
    let firstTokenLogged = false;

    const consumeLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) return;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") return;
      eventCount += 1;
      lastEventSample = payload.slice(0, 160);

      let parsed: {
        error?: { message?: string } | string;
        choices?: {
          finish_reason?: string | null;
          delta?: { content?: string; reasoning_content?: string; reasoning?: string };
          message?: { content?: string };
        }[];
      };
      try {
        parsed = JSON.parse(payload) as typeof parsed;
      } catch {
        return;
      }

      if (parsed.error) {
        const errMsg =
          typeof parsed.error === "string" ? parsed.error : parsed.error.message ?? JSON.stringify(parsed.error);
        throw new Error(`LLM 上游流式错误: ${errMsg}`);
      }

      const choice = parsed.choices?.[0];
      if (choice?.finish_reason) {
        finishReason = choice.finish_reason;
      }

      const reasoningDelta = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning;
      if (typeof reasoningDelta === "string" && reasoningDelta.length > 0) {
        reasoningChars += reasoningDelta.length;
        if (!firstReasoningLogged) {
          firstReasoningLogged = true;
          console.log(`${tag} LLM 思考首包到达：${formatSeconds(Date.now() - startedAt)}`);
        }
      }

      const delta = choice?.delta?.content ?? choice?.message?.content;
      if (typeof delta === "string" && delta.length > 0) {
        content += delta;
        if (!firstTokenLogged) {
          firstTokenLogged = true;
          console.log(
            `${tag} LLM 首包到达：${formatSeconds(Date.now() - startedAt)}${reasoningChars > 0 ? `（前置思考 ${reasoningChars} 字符）` : ""}`,
          );
        }
      }
    };

    for await (const chunk of res.body) {
      armIdle();
      chunkCount += 1;
      buffer += decoder.decode(chunk as Uint8Array, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        consumeLine(line);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      consumeLine(buffer);
    }

    if (content.trim() === "") {
      if (reasoningChars > 0) {
        throw new Error(
          `LLM 流式响应缺少正文（仅收到 ${reasoningChars} 字符思考过程，finish_reason=${finishReason ?? "unknown"}，SSE 事件 ${eventCount} 条）`,
        );
      }
      throw new Error(
        `LLM 流式响应缺少正文（收到 ${chunkCount} 个数据块 / ${eventCount} 条 SSE 事件，finish_reason=${finishReason ?? "unknown"}，末段样本: ${lastEventSample || "无"}）`,
      );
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

  log(`[report] 构建两段式评估 prompt…`);
  const { macroPrompt, buildSectorsPrompt, citations } = await buildTwoStagePrompts(csvPath, {
    summaryDays: days,
    dbPath,
  });
  if (refsPath) {
    await mkdir(path.dirname(refsPath), { recursive: true });
    await writeFile(refsPath, citationsToCsv(citations), "utf8");
  }
  log(
    `[report] 阶段 1/2（宏观研判）prompt ${macroPrompt.length.toLocaleString()} 字符，共享引用 ${citations.length} 条${refsPath ? ` → ${refsPath}` : ""}`,
  );

  // 阶段 1：全球宏观与 A 股情绪周期研判
  const macroRaw = await callOpenAICompatibleLlm(macroPrompt, opts.model, "宏观");
  const globalMarket = parseGlobalMarketJson(macroRaw);
  log(
    `[report] 阶段 1/2 完成：${globalMarket.regime} / ${globalMarket.risk_appetite} / A股周期 ${globalMarket.a_share_cycle}`,
  );

  // 阶段 2：板块 8 维评分 + 次日/下周分析（注入阶段 1 宏观结论保持口径一致）
  const sectorsPrompt = buildSectorsPrompt(globalMarket);
  log(`[report] 阶段 2/2（板块+下周分析）prompt ${sectorsPrompt.length.toLocaleString()} 字符`);
  const sectorsRaw = await callOpenAICompatibleLlm(sectorsPrompt, opts.model, "板块+下周");
  const { sectors, conclusion } = parseSectorsAndConclusionJson(sectorsRaw);
  const report = assembleEvaluationReport(globalMarket, sectors, conclusion, citations);
  log(
    `[report] 阶段 2/2 完成：板块 ${report.sectors.length} 个（主攻 ${report.conclusion.focus_sectors.join(" / ") || "无"}），引用重排 ${report.references.length} 条`,
  );

  if (reportPath) {
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }

  return {
    report,
    citations,
    promptLength: macroPrompt.length + sectorsPrompt.length,
    macroPromptLength: macroPrompt.length,
    sectorsPromptLength: sectorsPrompt.length,
  };
}
