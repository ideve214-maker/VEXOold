/**
 * 启动时会话校验：只有 401/403 才说明会话真的死了。
 *
 * 超时（status 0）、5xx、404 等只是暂时的网络/服务端问题，不能因此删令牌、
 * 踢回登录页——否则服务器一卡，记住登录就白存了。
 */
export function isSessionDeadStatus(status: number): boolean {
  return status === 401 || status === 403;
}

export type BootSessionAction = "confirm" | "keep" | "logout";

/**
 * 根据 remoteMe 的结果决定启动时怎么处理保存的会话：
 * - 成功 → confirm：会话有效，刷新本地档案；
 * - 401/403 → logout：会话真的死了，清令牌、退回登录页；
 * - 超时（status 0）、5xx、404 等 → keep：只是暂时的失败，令牌和登录态都保留，稍后重验。
 */
export function decideBootSession(me: { ok: boolean; status: number }): BootSessionAction {
  if (me.ok) return "confirm";
  if (isSessionDeadStatus(me.status)) return "logout";
  return "keep";
}
