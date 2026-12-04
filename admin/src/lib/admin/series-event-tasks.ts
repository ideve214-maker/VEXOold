/**
 * 系列活动任务编辑（管理端）：纯数据处理，不碰 DOM、不调接口。
 *
 * 后端口径（game.mjs series_event_tasks 段，目录 V1.3 §六）：key 是 task_key，
 * 读口每项是 {title（只读显示，取 CFG.seriesEventTasks 里的中文标题）, target, enabled}；
 * 写口只认 {target, enabled}（写 title 会 400 BAD_CONFIG），一次一键。
 * 管理端读口取 title 作行标签、只写回 {target, enabled}。
 */

export type SeriesEventTask = { target: number; enabled: boolean };

export type SeriesEventTasksMap = Record<string, SeriesEventTask>;

export type SeriesEventTasksParsed = {
  tasks: SeriesEventTasksMap;
  titles: Record<string, string>;
};

function rec(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

/**
 * 解析后端返回的系列活动任务表。只保留 target 是 ≥1 整数、enabled 是布尔值的条目；
 * title 是非空字符串时记进 titles（行标签），没有 title 的行用 task_key 当标签；
 * 一条有效任务都没有时返回 null（页面显示“暂无系列活动任务配置”）。
 */
export function parseSeriesEventTasks(value: unknown): SeriesEventTasksParsed | null {
  const obj = rec(value);
  if (!obj) return null;
  const tasks: SeriesEventTasksMap = {};
  const titles: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const row = rec(v);
    if (!row) continue;
    const target = row.target;
    const enabled = row.enabled;
    if (typeof target !== "number" || !Number.isInteger(target) || target < 1) continue;
    if (typeof enabled !== "boolean") continue;
    tasks[k] = { target, enabled };
    if (typeof row.title === "string" && row.title.trim() !== "") titles[k] = row.title;
  }
  return Object.keys(tasks).length > 0 ? { tasks, titles } : null;
}

/** 任务类别：se_daily_* 是每日任务，se_series_* 是系列任务；其他前缀不打标签。 */
export function taskKind(key: string): "每日" | "系列" | null {
  if (key.startsWith("se_daily_")) return "每日";
  if (key.startsWith("se_series_")) return "系列";
  return null;
}

/** 目标数字校验：须是 ≥1 的整数，通过返回 null。 */
export function validateSeriesEventTaskTarget(target: unknown): string | null {
  if (typeof target !== "number" || !Number.isInteger(target) || target < 1) {
    return "目标须为 ≥1 的整数";
  }
  return null;
}
