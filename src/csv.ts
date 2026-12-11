import type { LimitUpRow } from "./types.ts";

function cell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** 2026-12-11 → 261211（YYMMDD）。库里保留 ISO 格式，只在写出 CSV 时转换。 */
function compactDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m || m[1] === undefined || m[2] === undefined || m[3] === undefined) return iso;
  return `${m[1].slice(2)}${m[2]}${m[3]}`;
}

export function toCsv(rows: LimitUpRow[]): string {
  const header = ["日期", "股票", "代码", "连板", "封板在开盘第几分钟", "涨停原因", "所属板块"];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        compactDate(row.date),
        row.name,
        row.code,
        row.boards,
        row.sealBucket,
        row.reason,
        row.sectors,
      ]
        .map(cell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}
