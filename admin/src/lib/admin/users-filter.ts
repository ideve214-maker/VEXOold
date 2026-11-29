/**
 * R3：用户管理按账号类型筛选（服务端 /api/admin/users?kind=…，默认 all）。
 * 纯函数、无依赖，node --test 可直接跑。
 */
export type UserKind = "ai" | "human";

/** 用户列表查询参数：kind 只在 ai / human 时才传，all / 不填 = 服务端默认（全部）。 */
export function usersListQuery(
  filter: { status?: string; q?: string; kind?: UserKind },
  cursor?: string | null,
): Record<string, string | number | undefined> {
  return {
    status: filter.status || undefined,
    q: filter.q?.trim() || undefined,
    kind: filter.kind || undefined,
    limit: 50,
    cursor: cursor || undefined,
  };
}
