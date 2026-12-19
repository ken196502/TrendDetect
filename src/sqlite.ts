import { DatabaseSync } from "node:sqlite";
import type { LimitUpRow } from "./types.ts";

/**
 * Node 自带 node:sqlite 存储，两张表：
 * - stock(code PK, name)：股票基础信息
 * - limit_up(date, code PK)：每日涨停明细（存全部涨停，统计口径在查询时过滤）
 * 补齐时与腾讯上证日K的交易日历比对（见 jqka.ts syncMissingDays）。
 */
export function openDb(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS stock (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS limit_up (
      date        TEXT NOT NULL,
      code        TEXT NOT NULL,
      boards      TEXT NOT NULL,
      board_count INTEGER NOT NULL,
      seal_time   TEXT NOT NULL,
      seal_bucket TEXT NOT NULL,
      reason      TEXT NOT NULL,
      sectors     TEXT NOT NULL,
      reason_info TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (date, code),
      FOREIGN KEY (code) REFERENCES stock(code)
    )
  `);
  const cols = db.prepare("PRAGMA table_info(limit_up)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "reason_info")) {
    db.exec("ALTER TABLE limit_up ADD COLUMN reason_info TEXT NOT NULL DEFAULT ''");
  }
  return db;
}

/** 落库一个交易日的全量涨停数据，同日期覆盖重写。 */
export function saveDayToDb(db: DatabaseSync, date: string, rows: LimitUpRow[]): void {
  const upsertStock = db.prepare(
    "INSERT INTO stock (code, name) VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET name = excluded.name",
  );
  const insertLimitUp = db.prepare(`
    INSERT OR REPLACE INTO limit_up
      (date, code, boards, board_count, seal_time, seal_bucket, reason, sectors, reason_info)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM limit_up WHERE date = ?").run(date);
    for (const r of rows) {
      upsertStock.run(r.code, r.name);
      insertLimitUp.run(
        date,
        r.code,
        r.boards,
        r.boardCount,
        r.sealTime,
        r.sealBucket,
        r.reason,
        r.sectors,
        r.reasonInfo ?? "",
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** 库内已有数据的交易日（去重），升序。 */
export function getTradingDates(db: DatabaseSync): string[] {
  const rows = db.prepare("SELECT DISTINCT date FROM limit_up ORDER BY date ASC").all() as { date: string }[];
  return rows.map((r) => r.date);
}

/** 找出指定日期中尚未写入任何 reason_info 的日期（用于旧库增量回填）。 */
export function getDatesMissingReasonInfo(db: DatabaseSync, dates: string[]): string[] {
  if (dates.length === 0) return [];
  const placeholders = dates.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT date FROM limit_up
       WHERE date IN (${placeholders})
       GROUP BY date
       HAVING MAX(length(reason_info)) = 0`,
    )
    .all(...dates) as { date: string }[];
  return rows.map((r) => r.date);
}

/** 回填指定交易日各只股票的同花顺 block_top 介绍说明。 */
export function updateDayReasonInfo(
  db: DatabaseSync,
  date: string,
  reasonInfoByCode: Map<string, string>,
): void {
  if (reasonInfoByCode.size === 0) return;
  const stmt = db.prepare("UPDATE limit_up SET reason_info = ? WHERE date = ? AND code = ?");
  db.exec("BEGIN");
  try {
    for (const [code, info] of reasonInfoByCode.entries()) {
      if (!info) continue;
      stmt.run(info, date, code);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** 统计口径查询：最近 days 个交易日、板数 >= minBoards，日期倒序、日内按封板区间升序。 */
export function queryLimitUpRows(db: DatabaseSync, days: number, minBoards: number): LimitUpRow[] {
  return db.prepare(`
    WITH recent AS (SELECT DISTINCT date FROM limit_up ORDER BY date DESC LIMIT ?)
    SELECT lu.date,
           s.name,
           lu.code,
           lu.boards,
           lu.board_count AS boardCount,
           lu.seal_time   AS sealTime,
           lu.seal_bucket AS sealBucket,
           lu.reason,
           lu.sectors,
           lu.reason_info AS reasonInfo
    FROM limit_up lu
    JOIN stock s ON s.code = lu.code
    JOIN recent r ON r.date = lu.date
    WHERE lu.board_count >= ?
    ORDER BY lu.date DESC, lu.seal_time ASC, lu.board_count DESC, lu.code ASC
  `).all(days, minBoards) as unknown as LimitUpRow[];
}

/** 便捷读取：打开指定 SQLite 库，拉取最近 days 个交易日的全量涨停（含首板）后关闭。 */
export function readAllLimitUpRows(dbPath: string, days: number): LimitUpRow[] {
  const db = openDb(dbPath);
  try {
    return queryLimitUpRows(db, days, 1);
  } finally {
    db.close();
  }
}

export interface RecentLimitUpStock {
  code: string;
  name: string;
  limitUpCount: number;
  maxBoardCount: number;
  latestLimitUpDate: string;
  latestBoards: string;
  latestReason: string;
  latestSectors: string;
  latestReasonInfo?: string;
}

/** 查询最近 days 个交易日内出现过涨停（板数 >= minBoards）的去重个股及摘要信息。 */
export function queryRecentLimitUpStocks(
  db: DatabaseSync,
  days: number,
  minBoards = 1,
): RecentLimitUpStock[] {
  return db.prepare(`
    WITH recent AS (
      SELECT DISTINCT date FROM limit_up ORDER BY date DESC LIMIT ?
    ),
    filtered AS (
      SELECT lu.date,
             lu.code,
             s.name,
             lu.boards,
             lu.board_count,
             lu.reason,
             lu.sectors,
             lu.reason_info,
             ROW_NUMBER() OVER (PARTITION BY lu.code ORDER BY lu.date DESC) AS rn
      FROM limit_up lu
      JOIN stock s ON s.code = lu.code
      JOIN recent r ON r.date = lu.date
      WHERE lu.board_count >= ?
    ),
    agg AS (
      SELECT code,
             COUNT(*) AS limitUpCount,
             MAX(board_count) AS maxBoardCount
      FROM filtered
      GROUP BY code
    ),
    latest_info AS (
      SELECT code,
             reason_info,
             ROW_NUMBER() OVER (PARTITION BY code ORDER BY date DESC) AS rn
      FROM filtered
      WHERE reason_info <> ''
    )
    SELECT f.code,
           f.name,
           a.limitUpCount,
           a.maxBoardCount,
           f.date AS latestLimitUpDate,
           f.boards AS latestBoards,
           f.reason AS latestReason,
           f.sectors AS latestSectors,
           COALESCE(li.reason_info, '') AS latestReasonInfo
    FROM filtered f
    JOIN agg a ON a.code = f.code
    LEFT JOIN latest_info li ON li.code = f.code AND li.rn = 1
    WHERE f.rn = 1
    ORDER BY f.date DESC, a.limitUpCount DESC, a.maxBoardCount DESC, f.code ASC
  `).all(days, minBoards) as unknown as RecentLimitUpStock[];
}
