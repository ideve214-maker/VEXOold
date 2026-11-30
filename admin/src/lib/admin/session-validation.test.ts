import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSessionDeadStatus, decideBootSession } from "./session-validation.ts";

describe("isSessionDeadStatus", () => {
  it("401/403 说明会话真的死了", () => {
    assert.equal(isSessionDeadStatus(401), true);
    assert.equal(isSessionDeadStatus(403), true);
  });

  it("超时(0)、404、5xx 只是暂时的失败，不断开登录", () => {
    assert.equal(isSessionDeadStatus(0), false);
    assert.equal(isSessionDeadStatus(404), false);
    assert.equal(isSessionDeadStatus(500), false);
    assert.equal(isSessionDeadStatus(502), false);
    assert.equal(isSessionDeadStatus(503), false);
  });
});

describe("decideBootSession", () => {
  it("校验成功：确认会话", () => {
    assert.equal(decideBootSession({ ok: true, status: 200 }), "confirm");
  });

  it("401/403：会话已死，退出登录（清令牌）", () => {
    assert.equal(decideBootSession({ ok: false, status: 401 }), "logout");
    assert.equal(decideBootSession({ ok: false, status: 403 }), "logout");
  });

  it("验证超时（status 0）：保留令牌、保持登录", () => {
    assert.equal(decideBootSession({ ok: false, status: 0 }), "keep");
  });

  it("5xx / 404：暂时的失败，保留令牌、保持登录", () => {
    assert.equal(decideBootSession({ ok: false, status: 500 }), "keep");
    assert.equal(decideBootSession({ ok: false, status: 502 }), "keep");
    assert.equal(decideBootSession({ ok: false, status: 404 }), "keep");
  });
});
