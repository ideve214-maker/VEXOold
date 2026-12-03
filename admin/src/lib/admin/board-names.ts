/**
 * 榜单名称自定义（管理端）：纯数据处理，不碰 DOM、不调接口。
 *
 * 后端口径（game-config.mjs）：榜单键列表 CFG.leaderboardBoards，
 * 显示名 CFG.leaderboardBoardNames（排行榜读口的 name 字段、结算邮件都用它）。
 * 管理端经 G1 配置读写（#45/#46）：rewards 段、键 leaderboardBoardNames，
 * 值是 {boardKey: 显示名}（后端正在把这个键接进 G1，见主聊派单）。
 */

export const BOARD_NAME_MAX_LEN = 10;

/** 展示顺序：先按这个顺序排已有的键，其余键按原顺序排在后面。 */
export const BOARD_NAME_ORDER = [
  "mall",
  "popularity",
  "income",
  "ability",
  "charm",
  "friends",
] as const;

export type BoardNamesMap = Record<string, string>;

function rec(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

/**
 * 解析后端返回的榜单名表。只保留“键是字符串、值是非空字符串”的条目；
 * 空表、非对象、或一条有效名字都没有时返回 null（页面显示“暂无榜单名称配置”）。
 */
export function parseBoardNames(value: unknown): BoardNamesMap | null {
  const obj = rec(value);
  if (!obj) return null;
  const out: BoardNamesMap = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string" && v.trim() !== "") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** 榜单键的展示顺序：先按 BOARD_NAME_ORDER，已有的排前面；其余按原顺序跟在后面。 */
export function orderBoardNameKeys(map: BoardNamesMap): string[] {
  const keys = Object.keys(map);
  const ordered: string[] = [];
  for (const k of BOARD_NAME_ORDER) {
    if (keys.includes(k)) ordered.push(k);
  }
  for (const k of keys) {
    if (!ordered.includes(k)) ordered.push(k);
  }
  return ordered;
}

/** 单个榜单名校验：空或超长返回报错文案，通过返回 null。 */
export function validateBoardName(name: string): string | null {
  if (name.trim() === "") return "榜单名不能为空";
  if ([...name].length > BOARD_NAME_MAX_LEN) return `榜单名最多 ${BOARD_NAME_MAX_LEN} 个字`;
  return null;
}
