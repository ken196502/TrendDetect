# AGENTS.md

## 项目概览

TrendDetect：A 股涨停趋势检测与轮动分析工具。

- **CLI 工具链**（`src/`，tsx + TypeScript，Node 24）：同花顺涨停数据同步 → SQLite（`node:sqlite`）→ 腾讯日/周/月 K 线动量计算 → LLM 资讯评估 → 生成周度潜力榜单。
- **Dashboard**（`dashboard/`，Vite 6 + React 19 + lucide-react）：读取 `output/weekly-picks.json` 展示总览/板块轮动/宏观分析/潜力榜单。
- **数据流**：`src/jqka.ts`（同花顺涨停池）→ `src/sqlite.ts`（node:sqlite）→ `src/tencent.ts`（腾讯 K 线）→ `src/momentum-service.ts`（动量）→ `src/build_prompt.ts`（东方财富快照/快讯 + gate.io BTC）→ `src/report-service.ts`（LLM 评估）→ `src/weekly-picks.ts`（合成榜单）→ `output/*.json|csv`。
- 所有产物文件写入 `output/`（已被 .gitignore 忽略）。

## 构建与运行命令

```bash
pnpm install                      # 根目录依赖（tsx/typescript/coze-coding-dev-sdk）
pnpm -C dashboard install         # dashboard 依赖（vite/react）
pnpm -C dashboard run build       # tsc -b && vite build → dashboard/dist
pnpm preview                      # 生产预览（vite preview，读 DEPLOY_RUN_PORT，含 API 中间件）
pnpm dev                          # dashboard 开发模式（vite dev，HMR）

pnpm start                        # 涨停同步 + 连板统计（cli.ts）
pnpm momentum                     # 动量扫描（momentum-cli.ts）
pnpm report                       # LLM 资讯评估（report.ts）
pnpm weekly-picks                 # 完整周度榜单流水线（weekly-picks-cli.ts）
```

## 沙箱部署要点

- `.coze`：`[dev]/[deploy]` 的 build 为双目录 install + dashboard build；run 为 `node dashboard/server.mjs`。
- **生产服务器**（`dashboard/server.mjs`，零依赖纯 node:http）：
  - 不加载 vite.config.ts，规避 veFaaS 只读/受限运行时下 `node_modules/.vite-temp` mkdir 失败问题；
  - 复刻 weeklyPicksApiPlugin 的 API 语义 + dist 静态服务 + SPA fallback + 路径穿越防护；
  - 端口读 `process.env.DEPLOY_RUN_PORT`，host `0.0.0.0`；带 hash 的 assets 长缓存。
- `dashboard/vite.config.ts`：端口读 `process.env.DEPLOY_RUN_PORT`，host `0.0.0.0`，`strictPort`/`allowedHosts` 已适配沙箱代理（`vite preview` / `vite dev` 手动预览时生效）。
- **API 由 Vite 插件中间件提供**（`vite.config.ts` 的 `weeklyPicksApiPlugin`，dev 模式生效；生产环境由 `dashboard/server.mjs` 提供等价实现）：
  - `GET /api/weekly-picks`：读 `output/weekly-picks.json`，附加 `_meta`（更新时间/行数）
  - `GET /api/weekly-picks.csv`：CSV 榜单，`?download=1` 触发附件下载
- LLM 调用（`src/report-service.ts` 的 `callOpenAICompatibleLlm`）：
  1. `.env` 配置 `BASE_URL`/`API_KEY`/`LLM_MODEL` → 走 OpenAI 兼容接口（上游原行为，参考 `.env.example`）
  2. 未配置 → 回退沙箱内置 LLM（`coze-coding-dev-sdk`，仅限后端）
- LLM 请求走流式（`stream: true` + SSE 增量拼正文），超时与重试规则：整体超时 `LLM_TIMEOUT_MS`（默认 600s）、空闲超时 `LLM_IDLE_TIMEOUT_MS`（默认 180s，相邻数据块超过即判定上游挂起）、最多 2 次尝试（HTTP 4xx 非 429 不重试）。构建日志会打印首包耗时与总耗时，便于定位慢请求。
- 数据刷新：重新运行 `pnpm weekly-picks -- --days 5 --report-days 10`（约 1–3 分钟），preview 模式下接口实时读盘，无需重启。
- **生产部署数据**：`output/weekly-picks.json` 与 `output/weekly-picks.csv` 已纳入 git 追踪（.gitignore 白名单），随部署包上传；其余产物（momentum.json/report.json/db）不进包。更新数据后需重新提交这两个文件并重新部署。

## 双部署形态（Coze + EdgeOne Pages）

前端同一套代码适配两种运行环境，数据源由 `dashboard/src/utils/dataSource.ts` 自动选择：

- **Coze / veFaaS（动态）**：`node dashboard/server.mjs` 提供 `/api/weekly-picks`，前端优先走 API，CSV 链接为 `/api/weekly-picks.csv?download=1`。
- **EdgeOne Pages（纯静态）**：`edgeone.json` 配置 install/build/outputDirectory；构建时 `weeklyPicksStaticAssetsPlugin` 把 `output/weekly-picks.json|csv` 复制到 `dashboard/dist/data/`；前端在 `/api` 不可用时自动回退 `/data/weekly-picks.json`，CSV 链接切为 `/data/weekly-picks.csv`。
- EdgeOne 控制台建项目时：仓库根目录、构建产物 `dashboard/dist`、Node 22.11.0；构建命令与输出目录已由 `edgeone.json` 声明。
- **EdgeOne 构建阶段生成数据（零数据 commit）**：`edgeone.json` 的 `installCommand` 同时装根目录与 dashboard 依赖，`buildCommand` 先跑 `tsx src/weekly-picks-cli.ts --days 5 --report-days 10` 再 `dashboard build`；Node 22 需 `NODE_OPTIONS=--experimental-sqlite`（`node:sqlite` 在 22.x 仍为实验特性）。构建环境的 SQLite 每次从零同步最近 10 个交易日，`output/weekly-picks.json|csv` 由流水线现场覆盖后复制进 `dist/data/`。
- 构建阶段需要 EdgeOne 项目环境变量 `BASE_URL`/`API_KEY`/`LLM_MODEL`（否则回退 `coze-coding-dev-sdk`，构建环境不可用）。
- **双区域部署（国内生成 + 国际托管）**：国内项目构建末尾用 `npx edgeone pages deploy dashboard/dist -n $EDGEONE_INTL_PROJECT -t $EDGEONE_API_TOKEN` 把产物推到 EdgeOne 国际版项目，拿到免备案的稳定域名；国际版项目只做 CLI 上传、不要接 Git 自动部署（否则境外节点重跑流水线抓不到行情）。缺这两个环境变量时该步骤自动跳过。
- **每日更新**：EdgeOne 项目设置 → 部署钩子 → 新建（main 分支），得到免鉴权 POST URL；本机 macOS `crontab` 调用 `~/.local/bin/trenddetect-redeploy.sh` 触发（已移除 GitHub Actions，避免 `on: schedule` 6–21 小时延迟）：周一至周五北京 15:00（A 股收盘后）、周一至周五北京 18:17（龙虎榜更新后）与周二至周六北京 04:17/05:17（脚本按 `America/New_York` 16 点段过滤，自动适配夏/冬令时美股收盘后）。钩子 URL 存放在 `~/.config/trenddetect/edgeone-deploy-hook`（权限 `600`），日志在 `~/.local/state/trenddetect/redeploy.log`。

## 代码风格

- TypeScript + ESM（`"type": "module"`），import 带显式 `.ts` 后缀。
- 参数解析用 `node:util` 的 `parseArgs`；文件 IO 优先 `node:fs/promises`。
- 中文注释与终端输出；错误信息保留中文上下文。
- SQLite 用 Node 24 内置 `node:sqlite`（`DatabaseSync`），无原生依赖。
- 评分/排名等算术由程序侧完成，LLM 仅输出结构化 JSON（`src/evaluation.ts` 定义 Schema 与校验）。

## 常见问题

- 页面提示「weekly-picks.json 不存在」：沙箱内先运行 `pnpm weekly-picks` 生成数据；生产环境则确认这两个榜单文件已提交并重新部署（生产为只读运行时，无法现场跑流水线）。
- 「隔夜行情快照 抓取失败: fetch failed」：东方财富接口偶发不可达，属非致命容错，榜单仍会生成。
- 动量候选池为空：确认 SQLite 已同步（去掉 `--skip-sync`）。
