import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readServerStatus, serviceStateLabel } from "./server-status.ts";

const FULL = {
  ok: true,
  at: 1730000000000,
  uptimeSec: 86461,
  node: "v22.23.5",
  version: "2.1.3",
  commit: "ba4662b",
  resources: {
    memory: { total: 1879048192, free: 1000000000, used: 879048192, usedPct: 47 },
    cpu: { cores: 2, load1: 0.56, load5: 0.4, load15: 0.3 },
    disk: { available: true, total: 27000000000, free: 25000000000, used: 2000000000, usedPct: 7, reason: "" },
  },
  crowdsec: {
    available: true,
    decisions: [
      { id: 1, ip: "1.2.3.4", scope: "ip", reason: "crowdsecurity/ssh-bf", action: "ban", source: "crowdsec", country: "US", events: 6, expiration: "3h59m46s", createdAt: "2026-11-29T10:00:00Z" },
    ],
    alerts: [
      { id: 9, ip: "1.2.3.4", reason: "crowdsecurity/ssh-bf", country: "US", as: "1234 EXAMPLE", decisions: ["ban:1"], events: 6, createdAt: "2026-11-29T10:00:00Z" },
    ],
    error: null,
  },
  services: [
    { name: "nova", state: "active" },
    { name: "nginx", state: "inactive" },
    { name: "weird", state: "bogus" },
  ],
  logs: { available: true, lines: ["Nov 29 10:00:01 started", "Nov 29 10:00:02 listening"], error: null },
};

describe("readServerStatus", () => {
  it("完整返回按原样读出", () => {
    const st = readServerStatus(FULL);
    assert.ok(st);
    assert.equal(st.at, 1730000000000);
    assert.equal(st.version, "2.1.3");
    assert.equal(st.memory.total, 1879048192);
    assert.equal(st.memory.usedPct, 47);
    assert.equal(st.cpu.cores, 2);
    assert.equal(st.cpu.load1, 0.56);
    assert.equal(st.disk.usedPct, 7);
    assert.equal(st.crowdsec.available, true);
    assert.equal(st.crowdsec.decisions.length, 1);
    assert.equal(st.crowdsec.decisions[0].ip, "1.2.3.4");
    assert.deepEqual(st.crowdsec.alerts[0].decisions, ["ban:1"]);
    assert.equal(st.services.length, 3);
    assert.equal(st.services[2].state, "unknown");
    assert.equal(st.logs.lines.length, 2);
  });

  it("缺字段收敛成默认值，不抛错", () => {
    assert.equal(readServerStatus(null), null);
    assert.equal(readServerStatus("nope"), null);
    const st = readServerStatus({});
    assert.ok(st);
    assert.equal(st.memory.total, 0);
    assert.equal(st.crowdsec.available, false);
    assert.deepEqual(st.crowdsec.decisions, []);
    assert.deepEqual(st.services, []);
    assert.equal(st.logs.available, false);
    const partial = readServerStatus({
      resources: { memory: { total: "1024" }, disk: { available: "yes" } },
      crowdsec: { decisions: [{ ip: "1.1.1.1" }, { noip: true }, null] },
      services: [{ name: "nova" }],
    });
    assert.ok(partial);
    assert.equal(partial.memory.total, 1024);
    assert.equal(partial.disk.available, true);
    assert.equal(partial.crowdsec.decisions.length, 1);
    assert.equal(partial.services[0].state, "unknown");
  });

  it("日志行数上限 100", () => {
    const st = readServerStatus({ logs: { available: true, lines: Array.from({ length: 150 }, (_, i) => `line ${i}`) } });
    assert.ok(st);
    assert.equal(st.logs.lines.length, 100);
  });
});

describe("serviceStateLabel", () => {
  it("六种状态都有中文", () => {
    assert.equal(serviceStateLabel("active"), "运行中");
    assert.equal(serviceStateLabel("inactive"), "已停止");
    assert.equal(serviceStateLabel("failed"), "失败");
    assert.equal(serviceStateLabel("activating"), "启动中");
    assert.equal(serviceStateLabel("deactivating"), "停止中");
    assert.equal(serviceStateLabel("unknown"), "未知");
    assert.equal(serviceStateLabel("bogus"), "未知");
  });
});
