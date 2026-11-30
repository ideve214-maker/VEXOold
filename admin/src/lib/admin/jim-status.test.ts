import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readJimStatus } from "./jim-status.ts";

const full = {
  configured: true, mode: "pilot", rawMode: "pilot", appKey: "nova",
  wsUrl: "wss://47.239.0.90/im", apiBase: "http://127.0.0.1:9001",
  mapsReady: true, mappedConversations: 2, mappedMessages: 5,
  sent: 3, failed: 1, imported: 4, recalled: 1, markedRead: 2,
  lastError: "timeout", lastOkAt: 1795880000000,
  reachable: true, healthError: null,
  conversations: [
    { novaConvId: "cv_dm", jimConverId: "dm:1:2", jimGroupId: null, kind: "dm", e2ee: true, enabled: true, migratedAt: 1795880000000 },
    { novaConvId: "cv_g1", jimConverId: "cv_g1", jimGroupId: "cv_g1", kind: "group", e2ee: false, enabled: false, migratedAt: 1795880000000 },
  ],
  requiredServerSettings: [
    { key: "OpenSensitive", want: false, why: "敏感词过滤开启后会改写密文" },
    { key: "HisMsgSaveDay", want: 0, why: "默认 180 天会删旧消息" },
    { key: "adminPassword", want: "changed", why: "默认密码须改" },
  ],
};

describe("JuggleIM 状态归一化", () => {
  it("完整返回全部映射", () => {
    const st = readJimStatus(full);
    assert.ok(st);
    assert.equal(st.configured, true);
    assert.equal(st.mode, "pilot");
    assert.equal(st.appKey, "nova");
    assert.equal(st.wsUrl, "wss://47.239.0.90/im");
    assert.equal(st.mappedConversations, 2);
    assert.equal(st.mappedMessages, 5);
    assert.equal(st.sent, 3);
    assert.equal(st.failed, 1);
    assert.equal(st.imported, 4);
    assert.equal(st.recalled, 1);
    assert.equal(st.markedRead, 2);
    assert.equal(st.lastError, "timeout");
    assert.equal(st.lastOkAt, 1795880000000);
    assert.equal(st.reachable, true);
    assert.equal(st.healthError, null);
    assert.equal(st.conversations.length, 2);
    assert.equal(st.conversations[0].novaConvId, "cv_dm");
    assert.equal(st.conversations[0].e2ee, true);
    assert.equal(st.conversations[0].enabled, true);
    assert.equal(st.conversations[1].kind, "group");
    assert.equal(st.conversations[1].enabled, false);
    assert.equal(st.requiredServerSettings.length, 3);
    assert.equal(st.requiredServerSettings[0].key, "OpenSensitive");
    assert.equal(st.requiredServerSettings[0].want, false);
    assert.equal(st.requiredServerSettings[2].want, "changed");
  });

  it("未配置时 reachable 为 null，会话与必填设置为空", () => {
    const st = readJimStatus({ configured: false, mode: "off", sent: 0, failed: 0, reachable: null, conversations: [], requiredServerSettings: [] });
    assert.ok(st);
    assert.equal(st.configured, false);
    assert.equal(st.mode, "off");
    assert.equal(st.reachable, null);
    assert.deepEqual(st.conversations, []);
    assert.deepEqual(st.requiredServerSettings, []);
  });

  it("不可达时 reachable 为 false，healthError 透传", () => {
    const st = readJimStatus({ ...full, reachable: false, healthError: "connect ECONNREFUSED" });
    assert.ok(st);
    assert.equal(st.reachable, false);
    assert.equal(st.healthError, "connect ECONNREFUSED");
  });

  it("非法 mode 收敛为 off；缺字段用默认值；非对象返回 null", () => {
    const st = readJimStatus({ ...full, mode: "nonsense" });
    assert.ok(st);
    assert.equal(st.mode, "off");
    const st2 = readJimStatus({});
    assert.ok(st2);
    assert.equal(st2.configured, false);
    assert.equal(st2.sent, 0);
    assert.equal(readJimStatus(null), null);
    assert.equal(readJimStatus("x"), null);
    assert.equal(readJimStatus([]), null);
  });
});
