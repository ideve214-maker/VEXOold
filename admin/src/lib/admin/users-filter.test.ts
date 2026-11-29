import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { usersListQuery } from "./users-filter.ts";

describe("R3：用户管理按类型筛选（kind）", () => {
  it("默认不传 kind（服务端默认全部），每页 50 条", () => {
    assert.deepEqual(usersListQuery({}), { status: undefined, q: undefined, kind: undefined, limit: 50, cursor: undefined });
  });
  it("AI 账号 / 真实用户传 kind=ai / human", () => {
    assert.equal(usersListQuery({ kind: "ai" }).kind, "ai");
    assert.equal(usersListQuery({ kind: "human" }).kind, "human");
  });
  it("状态和搜索词一起传，空搜索词不传", () => {
    const q = usersListQuery({ status: "banned", q: "  ", kind: "ai" });
    assert.equal(q.status, "banned");
    assert.equal(q.q, undefined);
    assert.equal(q.kind, "ai");
    const q2 = usersListQuery({ status: "active", q: "张三", kind: "human" });
    assert.equal(q2.q, "张三");
    assert.equal(q2.kind, "human");
  });
  it("加载更多时把游标和筛选一起带上", () => {
    const q = usersListQuery({ status: "active", kind: "ai" }, "cursor-123");
    assert.equal(q.cursor, "cursor-123");
    assert.equal(q.kind, "ai");
    assert.equal(q.limit, 50);
  });
});
