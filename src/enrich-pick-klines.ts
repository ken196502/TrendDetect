/**
 * 给已生成的榜单补近端日/周/月 K 线。
 * 写入 output/weekly-picks.json 的 klines，并回填 output/momentum.json 的 ohlc，
 * 这样下次 weekly-picks 重算仍能带上侧边预览用的 K 线。
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { KLineBar, MultiPeriodKLines } from "./tencent.ts";
import { fetchStockMultiPeriodKLines } from "./tencent.ts";
import { CHART_OHLC_BARS, type PeriodMomentum } from "./momentum.ts";
import type { StockMomentumRecord } from "./momentum-service.ts";
import type { PickKLine, PickKLines, WeeklyPicksReport } from "./weekly-picks.ts";

const PICKS_PATH = path.resolve("output/weekly-picks.json");
const MOMENTUM_PATH = path.resolve("output/momentum.json");
const CONCURRENCY = 4;
const BAR_COUNTS = { day: 30, week: 12, month: 12 } as const;
const FETCH_COUNT = Math.max(BAR_COUNTS.day, BAR_COUNTS.week, BAR_COUNTS.month);

function toPickBars(bars: KLineBar[], maxBars: number): PickKLine[] {
  return bars.slice(-maxBars).map((bar) => ({
    date: bar.date,
    open: bar.open,
    close: bar.close,
    high: bar.high,
    low: bar.low,
  }));
}

function toOhlc(bars: KLineBar[]): KLineBar[] {
  return bars.slice(-CHART_OHLC_BARS);
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function loop(): Promise<void> {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => loop());
  await Promise.all(workers);
  return results;
}

function attachOhlc(period: PeriodMomentum | null, bars: KLineBar[]): PeriodMomentum | null {
  if (!period) return period;
  const ohlc = toOhlc(bars);
  if (ohlc.length === 0) return period;
  return { ...period, ohlc };
}

async function main(): Promise<void> {
  const picksRaw = await readFile(PICKS_PATH, "utf8");
  const report = JSON.parse(picksRaw) as WeeklyPicksReport;
  const codes = report.picks.map((pick) => pick.code);
  console.log(`[enrich-klines] 榜单 ${codes.length} 只，开始拉取近 ${FETCH_COUNT} 根日/周/月 K 线，并发 ${CONCURRENCY}`);

  let done = 0;
  let failed = 0;
  const started = Date.now();
  const byCode = new Map<string, { snapshot: PickKLines; raw: MultiPeriodKLines }>();

  await mapPool(codes, CONCURRENCY, async (code) => {
    const pick = report.picks.find((item) => item.code === code);
    const label = `${code} ${pick?.name ?? ""}`;
    try {
      const klines = await fetchStockMultiPeriodKLines(code, FETCH_COUNT);
      const snapshot: PickKLines = {
        day: toPickBars(klines.day, BAR_COUNTS.day),
        week: toPickBars(klines.week, BAR_COUNTS.week),
        month: toPickBars(klines.month, BAR_COUNTS.month),
      };
      byCode.set(code, { snapshot, raw: klines });
      done += 1;
      console.log(
        `[enrich-klines] ${done}/${codes.length} ${label} 日${snapshot.day.length} 周${snapshot.week.length} 月${snapshot.month.length}`,
      );
      return snapshot;
    } catch (err) {
      failed += 1;
      done += 1;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[enrich-klines] ${done}/${codes.length} ${label} 失败: ${msg}`);
      return null;
    }
  });

  let attached = 0;
  for (const pick of report.picks) {
    const hit = byCode.get(pick.code);
    if (!hit) continue;
    pick.klines = hit.snapshot;
    attached += 1;
  }
  await writeFile(PICKS_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[enrich-klines] 已写入 ${PICKS_PATH}，补上 ${attached} 只`);

  const momentumRaw = await readFile(MOMENTUM_PATH, "utf8");
  const momentum = JSON.parse(momentumRaw) as { records: StockMomentumRecord[] };
  let momentumUpdated = 0;
  for (const record of momentum.records) {
    const hit = byCode.get(record.stock.code);
    if (!hit) continue;
    record.day = attachOhlc(record.day, hit.raw.day);
    record.week = attachOhlc(record.week, hit.raw.week);
    record.month = attachOhlc(record.month, hit.raw.month);
    momentumUpdated += 1;
    console.log(`[enrich-klines] 回填动量 ohlc ${record.stock.code} ${record.stock.name}`);
  }

  await writeFile(MOMENTUM_PATH, `${JSON.stringify(momentum, null, 2)}\n`, "utf8");
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `[enrich-klines] 完成：榜单 ${attached}，动量 ohlc ${momentumUpdated}，失败 ${failed}，耗时 ${elapsed}s`,
  );
}

main();
