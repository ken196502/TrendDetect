#!/usr/bin/env node
/**
 * TrendDetect Dashboard 生产服务器（零依赖，纯 node:http）。
 *
 * 用于 veFaaS 等只读/受限运行环境，替代 `vite preview`：
 * - 不加载 vite.config.ts，无需写入 node_modules/.vite-temp 临时目录；
 * - 复刻 vite.config.ts 中 weeklyPicksApiPlugin 的两个 API 路由；
 * - 提供 dashboard/dist 静态文件服务与 SPA fallback。
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "dist");
const INDEX_HTML = path.join(DIST_DIR, "index.html");
const OUTPUT_DIR = path.resolve(__dirname, "..", "output");
const JSON_PATH = path.join(OUTPUT_DIR, "weekly-picks.json");
const CSV_PATH = path.join(OUTPUT_DIR, "weekly-picks.csv");

const PORT = Number(process.env.DEPLOY_RUN_PORT) || 5000;
const HOST = "0.0.0.0";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function sendJson(req, res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Length", Buffer.byteLength(body));
  res.end(req.method === "HEAD" ? undefined : body);
}

/** 与 vite.config.ts 的 handleApiRequest 保持一致的 API 语义。 */
function handleApiRequest(req, res, pathname, url) {
  if (pathname === "/api/weekly-picks") {
    try {
      if (!fs.existsSync(JSON_PATH)) {
        sendJson(req, res, 404, { error: "output/weekly-picks.json 不存在，请先生成周度潜力榜单。" });
        return;
      }
      const raw = fs.readFileSync(JSON_PATH, "utf-8");
      const data = JSON.parse(raw);
      const jsonStat = fs.statSync(JSON_PATH);
      const csvExists = fs.existsSync(CSV_PATH);
      const csvStat = csvExists ? fs.statSync(CSV_PATH) : null;
      const csvRowCount = csvExists
        ? fs.readFileSync(CSV_PATH, "utf-8").trim().split(/\r?\n/).length - 1
        : 0;

      sendJson(req, res, 200, {
        ...data,
        _meta: {
          jsonPath: "output/weekly-picks.json",
          csvPath: "output/weekly-picks.csv",
          jsonUpdatedAt: jsonStat.mtime.toISOString(),
          csvUpdatedAt: csvStat ? csvStat.mtime.toISOString() : null,
          csvSizeBytes: csvStat ? csvStat.size : 0,
          csvRowCount: Math.max(0, csvRowCount),
        },
      });
    } catch (err) {
      sendJson(req, res, 500, {
        error: err instanceof Error ? err.message : "读取 weekly-picks.json 失败",
      });
    }
    return;
  }

  if (pathname === "/api/weekly-picks.csv") {
    try {
      if (!fs.existsSync(CSV_PATH)) {
        sendJson(req, res, 404, { error: "output/weekly-picks.csv 不存在" });
        return;
      }
      const csvContent = fs.readFileSync(CSV_PATH, "utf-8");
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      if (url.searchParams.get("download") === "1") {
        res.setHeader("Content-Disposition", 'attachment; filename="weekly-picks.csv"');
      }
      res.setHeader("Content-Length", Buffer.byteLength(csvContent));
      res.end(req.method === "HEAD" ? undefined : csvContent);
    } catch (err) {
      sendJson(req, res, 500, {
        error: err instanceof Error ? err.message : "读取 weekly-picks.csv 失败",
      });
    }
    return;
  }
}

/** 静态文件服务：dist 内文件 → 命中返回；未命中且无扩展名 → SPA fallback index.html。 */
function serveStatic(req, res, pathname) {
  const decoded = decodeURIComponent(pathname);
  let filePath = path.normalize(path.join(DIST_DIR, decoded === "/" ? "index.html" : decoded));

  // 防路径穿越：解析后必须仍位于 dist 目录内
  if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }

  let stat = null;
  try {
    stat = fs.statSync(filePath);
  } catch {
    stat = null;
  }

  if (!stat || !stat.isFile()) {
    // SPA fallback：无扩展名的未知路径回退到 index.html
    if (!path.extname(decoded)) {
      filePath = INDEX_HTML;
      try {
        stat = fs.statSync(filePath);
      } catch {
        res.statusCode = 404;
        res.end("Not Found");
        return;
      }
    } else {
      res.statusCode = 404;
      res.end("Not Found");
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`);
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME_TYPES[ext] ?? "application/octet-stream");
  res.setHeader(
    "Cache-Control",
    isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache",
  );
  if (req.method === "HEAD") {
    res.setHeader("Content-Length", stat.size);
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    res.destroy();
  });
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    res.end("Method Not Allowed");
    return;
  }

  let url;
  try {
    url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  } catch {
    res.statusCode = 400;
    res.end("Bad Request");
    return;
  }

  const pathname = url.pathname;
  if (pathname === "/api/weekly-picks" || pathname === "/api/weekly-picks.csv") {
    handleApiRequest(req, res, pathname, url);
    return;
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`[server] TrendDetect dashboard 已启动: http://${HOST}:${PORT}（dist=${DIST_DIR}，output=${OUTPUT_DIR}）`);
});

server.on("error", (err) => {
  console.error(`[server] 启动失败: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
