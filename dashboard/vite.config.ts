import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const OUTPUT_DIR = path.resolve(__dirname, '../output');
const JSON_PATH = path.join(OUTPUT_DIR, 'weekly-picks.json');
const CSV_PATH = path.join(OUTPUT_DIR, 'weekly-picks.csv');

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
): void {
  const rawUrl = req.url ?? '/';
  const url = new URL(rawUrl, 'http://localhost');

  if (url.pathname === '/api/weekly-picks') {
    try {
      if (!fs.existsSync(JSON_PATH)) {
        sendJson(res, 404, { error: 'output/weekly-picks.json 不存在，请先生成周度潜力榜单。' });
        return;
      }
      const raw = fs.readFileSync(JSON_PATH, 'utf-8');
      const data = JSON.parse(raw);
      const jsonStat = fs.statSync(JSON_PATH);
      const csvExists = fs.existsSync(CSV_PATH);
      const csvStat = csvExists ? fs.statSync(CSV_PATH) : null;
      const csvRowCount = csvExists
        ? fs.readFileSync(CSV_PATH, 'utf-8').trim().split(/\r?\n/).length - 1
        : 0;

      sendJson(res, 200, {
        ...data,
        _meta: {
          jsonPath: 'output/weekly-picks.json',
          csvPath: 'output/weekly-picks.csv',
          jsonUpdatedAt: jsonStat.mtime.toISOString(),
          csvUpdatedAt: csvStat ? csvStat.mtime.toISOString() : null,
          csvSizeBytes: csvStat ? csvStat.size : 0,
          csvRowCount: Math.max(0, csvRowCount),
        },
      });
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : '读取 weekly-picks.json 失败',
      });
    }
    return;
  }

  if (url.pathname === '/api/weekly-picks.csv') {
    try {
      if (!fs.existsSync(CSV_PATH)) {
        sendJson(res, 404, { error: 'output/weekly-picks.csv 不存在' });
        return;
      }
      const csvContent = fs.readFileSync(CSV_PATH, 'utf-8');
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      if (url.searchParams.get('download') === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="weekly-picks.csv"');
      }
      res.end(csvContent);
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : '读取 weekly-picks.csv 失败',
      });
    }
    return;
  }

  next();
}

function weeklyPicksApiPlugin(): Plugin {
  return {
    name: 'weekly-picks-api',
    configureServer(server) {
      server.middlewares.use(handleApiRequest);
      if (fs.existsSync(OUTPUT_DIR)) {
        server.watcher.add(JSON_PATH);
        server.watcher.add(CSV_PATH);
        server.watcher.on('change', (changedFile) => {
          if (changedFile === JSON_PATH || changedFile === CSV_PATH) {
            server.ws.send({
              type: 'custom',
              event: 'weekly-picks:updated',
              data: { file: path.basename(changedFile), ts: Date.now() },
            });
          }
        });
      }
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleApiRequest);
    },
  };
}

/**
 * 纯静态托管（EdgeOne Pages 等）没有 /api 中间件，
 * 构建时把榜单数据复制到 dist/data/，前端按静态文件读取。
 */
function weeklyPicksStaticAssetsPlugin(): Plugin {
  return {
    name: 'weekly-picks-static-assets',
    apply: 'build',
    writeBundle(options) {
      const outDir = path.resolve(options.dir ?? path.join(__dirname, 'dist'));
      const dataDir = path.join(outDir, 'data');
      fs.mkdirSync(dataDir, { recursive: true });
      for (const file of ['weekly-picks.json', 'weekly-picks.csv']) {
        const src = path.join(OUTPUT_DIR, file);
        if (!fs.existsSync(src)) {
          console.warn(`[weekly-picks] 未找到 ${src}，静态站点将没有榜单数据`);
          continue;
        }
        fs.copyFileSync(src, path.join(dataDir, file));
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), weeklyPicksApiPlugin(), weeklyPicksStaticAssetsPlugin()],
  server: {
    port: Number(process.env.DEPLOY_RUN_PORT) || 5173,
    strictPort: Boolean(process.env.DEPLOY_RUN_PORT),
    host: '0.0.0.0',
    allowedHosts: true,
  },
  preview: {
    port: Number(process.env.DEPLOY_RUN_PORT) || 4173,
    strictPort: Boolean(process.env.DEPLOY_RUN_PORT),
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
