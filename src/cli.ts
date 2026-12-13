#!/usr/bin/env tsx
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { toCsv } from "./csv.ts";
import { syncMissingDays } from "./jqka.ts";
import { openDb, queryLimitUpRows } from "./sqlite.ts";

const argv = process.argv.slice(2);
if (argv[0] === "--") argv.shift();

const { values } = parseArgs({
  args: argv,
  options: {
    days: { type: "string", default: "30" },
    out: { type: "string", default: "output/consecutive.csv" },
    db: { type: "string", default: "output/trend-detect.db" },
    "min-boards": { type: "string", default: "2" },
  },
});

const days = Number(values.days);
const minBoards = Number(values["min-boards"]);
if (!Number.isInteger(days) || days <= 0) {
  console.error("用法: pnpm run limit-up -- [--days 30] [--out output/consecutive.csv] [--db output/trend-detect.db] [--min-boards 2]");
  console.error("  --days        统计区间：最近 N 个交易日（跳过周末和节假日）");
  console.error("  --out         CSV 输出路径");
  console.error("  --db          SQLite 数据库路径（node:sqlite，表 limit_up）");
  console.error("  --min-boards  最少板数，连板为 2（即前一个交易日也涨停）；设为 1 则包含首板");
  process.exit(1);
}
if (!Number.isInteger(minBoards) || minBoards < 1) {
  console.error(`[cli] --min-boards 必须是 >= 1 的整数，收到 ${values["min-boards"]}`);
  process.exit(1);
}

const outPath = path.resolve(values.out ?? "output/consecutive.csv");
const dbPath = path.resolve(values.db ?? "output/trend-detect.db");
console.log(`[cli] 最近 ${days} 个交易日连板股（≥${minBoards} 板），库 ${dbPath}，输出 ${outPath}`);

await mkdir(path.dirname(outPath), { recursive: true });
const db = openDb(dbPath);
try {
  await syncMissingDays(db, days);
  const rows = queryLimitUpRows(db, days, minBoards);
  await writeFile(outPath, toCsv(rows), "utf8");
  console.log(`[cli] 从 SQLite 统计写入 ${outPath} 共 ${rows.length} 行`);
} finally {
  db.close();
}
