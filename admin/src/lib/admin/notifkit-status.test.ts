import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readNotifkitStatus } from "./notifkit-status.ts";

const full = {
  configured: true, envEnabled: true, flagOn: true, enabled: true,
  url: "http://127.0.0.1:3000", template: "nova-notification", channels: ["push"],
  sent: 12, failed: 2, lastError: "timeout", lastOkAt: 1795880000000,
  health: { ok: true, status: 200, body: { status: "ok" } },
  metrics: { ok: true, status: 200, body: { queues: { normal: 3, priority: 1 } } },
  logs: { ok: true, status: 200, rows: [
    { taskId: "t1", templateId: "nova-notification", channel: "push", status: "delivered", timestamp: "2026-11-29T00:00:00.000Z" },
    { task_id: "t2", template_id: "nova-notification", channel: "push", state: "failed", created_at: "2026-11-29T00:01:00.000Z" },
  ] },
};

describe("notifkit 状态归一化", () => {
  it("完整返回全部映射", () => {
    const st = readNotifkitStatus(full);
    assert.ok(st);
    assert.equal(st.configured, true);
    assert.equal(st.enabled, true);
    assert.equal(st.flagOn, true);
    assert.equal(st.url, "http://127.0.0.1:3000");
    assert.deepEqual(st.channels, ["push"]);
    assert.equal(st.sent, 12);
    assert.equal(st.failed, 2);
    assert.equal(st.lastError, "timeout");
    assert.equal(st.lastOkAt, 1795880000000);
    assert.equal(st.reachable, true);
    assert.equal(st.healthError, null);
    assert.deepEqual(st.queueDepths, [{ label: "normal", depth: 3 }, { label: "priority", depth: 1 }]);
    assert.equal(st.logs.length, 2);
    assert.equal(st.logs[0].taskId, "t1");
    assert.equal(st.logs[0].status, "delivered");
    assert.equal(st.logs[1].taskId, "t2");
    assert.equal(st.logs[1].status, "failed");
  });

  it("未配置时 health/metrics/logs 为 null，reachable 为 null", () => {
    const st = readNotifkitStatus({ configured: false, enabled: false, flagOn: true, url: null, template: "nova-notification", channels: ["push"], sent: 0, failed: 0, lastError: null, lastOkAt: null, health: null, metrics: null, logs: null });
    assert.ok(st);
    assert.equal(st.configured, false);
    assert.equal(st.enabled, false);
    assert.equal(st.reachable, null);
    assert.deepEqual(st.queueDepths, []);
    assert.deepEqual(st.logs, []);
  });

  it("health 失败时 reachable 为 false，healthError 透传", () => {
    const st = readNotifkitStatus({ ...full, health: { ok: false, status: 0, error: "timeout" } });
    assert.ok(st);
    assert.equal(st.reachable, false);
    assert.equal(st.healthError, "timeout");
  });

  it("metrics 用 queueDepths 键也能读到队列深度", () => {
    const st = readNotifkitStatus({ ...full, metrics: { ok: true, status: 200, body: { queueDepths: { email: 5 } } } });
    assert.ok(st);
    assert.deepEqual(st.queueDepths, [{ label: "email", depth: 5 }]);
  });

  it("缺字段/异形收敛成默认值，不抛错", () => {
    const st = readNotifkitStatus({ configured: "1", sent: "3", channels: "push,email", logs: { ok: true, rows: [{}, null, "x"] } });
    assert.ok(st);
    assert.equal(st.configured, true);
    assert.equal(st.sent, 3);
    assert.deepEqual(st.channels, ["push", "email"]);
    assert.equal(st.logs.length, 1);
    assert.equal(st.logs[0].taskId, "");
  });

  it("非对象返回 null", () => {
    assert.equal(readNotifkitStatus(null), null);
    assert.equal(readNotifkitStatus("x"), null);
    assert.equal(readNotifkitStatus([1, 2]), null);
  });
});
