const SHANGHAI = "Asia/Shanghai";

/** 把同花顺的 unix 秒转成北京时间 HH:mm:ss。 */
export function formatShanghaiTime(unixSeconds: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SHANGHAI,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(unixSeconds * 1000));
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "00";
  return `${pick("hour")}:${pick("minute")}:${pick("second")}`;
}

/**
 * 封板时间 → 开盘后第几分钟区间，每 20 分钟一段（按交易时长计，午休不计入）。
 * 9:30=第0分钟，11:30=第120分钟，13:00=第120分钟，15:00=第240分钟。
 * 9:30 之前（集合竞价封板）记为「0」；11:30、15:00 归入前一段。
 */
export function sealTimeBucket(hhmmss: string): string {
  const matched = /^(\d{2}):(\d{2}):(\d{2})$/.exec(hhmmss);
  if (!matched) {
    console.error(`[time] 无法解析封板时间: ${hhmmss}`);
    return "";
  }
  const hours = Number(matched[1]);
  const minutes = Number(matched[2]);
  const seconds = Number(matched[3]);
  const total = hours * 3600 + minutes * 60 + seconds;
  const open = 9 * 3600 + 30 * 60;
  const morningClose = 11 * 3600 + 30 * 60;
  const afternoonOpen = 13 * 3600;
  const afternoonClose = 15 * 3600;

  if (total < open) return "0";
  if (total === morningClose) return "100-120";
  if (total >= afternoonClose) return total === afternoonClose ? "220-240" : "非交易时段";

  let elapsed: number;
  if (total <= morningClose) {
    elapsed = (total - open) / 60;
  } else if (total < afternoonOpen) {
    console.error(`[time] 封板时间落在午休非交易时段: ${hhmmss}`);
    return "非交易时段";
  } else {
    elapsed = 120 + (total - afternoonOpen) / 60;
  }

  const start = Math.floor(elapsed / 20) * 20;
  return `${start}-${start + 20}`;
}

/** 首板记 1；「N天M板」取 M。解析失败返回 0。 */
export function boardCount(highDays: string): number {
  if (highDays === "首板") return 1;
  const matched = /(\d+)板/.exec(highDays);
  if (!matched?.[1]) return 0;
  return Number(matched[1]);
}
