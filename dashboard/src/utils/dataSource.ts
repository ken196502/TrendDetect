import type { WeeklyPicksData } from '../types';

const API_JSON = '/api/weekly-picks';
const API_CSV = '/api/weekly-picks.csv?download=1';
const STATIC_JSON = '/data/weekly-picks.json';
const STATIC_CSV = '/data/weekly-picks.csv';

/**
 * 同一份前端适配两种部署形态：
 * - Coze/veFaaS：dashboard/server.mjs 提供 /api/weekly-picks（实时读 output/）。
 * - EdgeOne Pages 等纯静态托管：读取构建产物 /data/weekly-picks.json。
 * 优先走 API，失败（404/非 JSON）时回退静态文件。
 */
let liveApi = true;

async function readJson(url: string): Promise<WeeklyPicksData> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as WeeklyPicksData;
}

export async function fetchWeeklyPicks(): Promise<WeeklyPicksData> {
  try {
    const data = await readJson(API_JSON);
    liveApi = true;
    return data;
  } catch (err) {
    try {
      const data = await readJson(STATIC_JSON);
      liveApi = false;
      return data;
    } catch {
      throw err;
    }
  }
}

export function csvDownloadUrl(): string {
  return liveApi ? API_CSV : STATIC_CSV;
}
