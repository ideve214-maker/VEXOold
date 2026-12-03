/** 系列活动列表（管理端）：纯数据处理，不碰 DOM、不调接口。 */

export type SeriesEventRow = {
  seriesId: string;
  status: string | null;
  startsAt: number | null;
  endsAt: number | null;
  dailyCap: number | null;
  createdAt: number | null;
  updatedAt: number | null;
};

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function rec(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

/** 单行映射：series_id 缺失的行丢弃（不是合法的系列活动记录）。 */
export function mapSeriesEventRow(item: unknown): SeriesEventRow | null {
  const it = rec(item);
  if (!it) return null;
  const seriesId = str(it.series_id);
  if (!seriesId) return null;
  return {
    seriesId,
    status: str(it.status),
    startsAt: num(it.starts_at),
    endsAt: num(it.ends_at),
    dailyCap: num(it.daily_cap),
    createdAt: num(it.created_at),
    updatedAt: num(it.updated_at),
  };
}

/** 排序：按创建时间倒序；创建时间缺失时按更新时间倒序；都没有时按系列 id 排。 */
export function sortSeriesEvents(rows: SeriesEventRow[]): SeriesEventRow[] {
  const key = (r: SeriesEventRow) => r.createdAt ?? r.updatedAt ?? null;
  return [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka != null && kb != null && ka !== kb) return kb - ka;
    if (ka != null && kb == null) return -1;
    if (ka == null && kb != null) return 1;
    return a.seriesId < b.seriesId ? -1 : a.seriesId > b.seriesId ? 1 : 0;
  });
}

/**
 * 列表读口响应解析。接受 {events: [...]}，也接受裸数组；
 * 其他形状返回空数组（列表页显示“暂无系列活动”，不炸掉页面）。
 */
export function parseSeriesEventsResponse(json: unknown): SeriesEventRow[] {
  const body = rec(json);
  const raw = body && Array.isArray(body.events)
    ? body.events
    : Array.isArray(json)
      ? json
      : [];
  const rows: SeriesEventRow[] = [];
  for (const item of raw) {
    const row = mapSeriesEventRow(item);
    if (row) rows.push(row);
  }
  return sortSeriesEvents(rows);
}
