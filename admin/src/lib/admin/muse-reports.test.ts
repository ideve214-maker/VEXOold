import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatMuseReportTime, looksLikeSecret, makeMuseReportsApi, mapMuseReport, statusLabel,
  validateMuseReportDraft, validateMuseReply, type CallFn, type MuseReport,
} from "./muse-reports.ts";
import { DEFAULT_ENDPOINT_MAP } from "./backend.ts";

/** 假后端：记录每次调用，按接口名返回预设结果；没登记的接口模拟旧服务器 404。 */
function mockBackend(routes: Record<string, (opts: Record<string, unknown>) => unknown>) {
  const calls: { name: string; opts: Record<string, unknown> }[] = [];
  const call: CallFn = async <T,>(name: string, opts: Record<string, unknown> = {}) => {
    calls.push({ name, opts });
    const h = routes[name];
    if (!h) return { ok: false as const, status: 404, error: "需服务端更新" };
    const out = h(opts) as { __err?: { status: number; code: string; error: string } };
    if (out && out.__err) return { ok: false as const, ...out.__err };
    return { ok: true as const, data: out as T };
  };
  return { call, calls };
}

const rawReport = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "mr_abc",
  title: "五子棋开始按钮没反应",
  description: "点开始没反应",
  module: "用户端",
  steps: "打开五子棋，点开始",
  status: "new",
  queueStatus: "open",
  adminUsername: "ops",
  replyCount: 1,
  lastReplyAt: 1793635200000,
  createdAt: 1793635100000,
  updatedAt: 1793635100000,
  replies: [
    { id: 1, author: "user", authorLabel: "管理员", content: "补充：页面没报错", createdAt: 1793635150000 },
    { id: 2, author: "muse", authorLabel: "慕斯", content: "收到，正在看。", createdAt: 1793635200000 },
  ],
  ...over,
});

describe("向慕斯报问题：表单校验", () => {
  it("标题和描述必填、超长拦截", () => {
    assert.deepEqual(validateMuseReportDraft({ title: "", description: "", module: "", steps: "" }), [
      "请填写问题标题",
      "请填写问题描述",
    ]);
    assert.ok(validateMuseReportDraft({ title: "标".repeat(101), description: "d", module: "", steps: "" }).includes("标题最多 100 字"));
    assert.ok(validateMuseReportDraft({ title: "t", description: "描".repeat(5001), module: "", steps: "" }).includes("描述最多 5000 字"));
    assert.ok(validateMuseReportDraft({ title: "t", description: "d", module: "模".repeat(41), steps: "" }).includes("模块名过长"));
    assert.deepEqual(validateMuseReportDraft({ title: "首页转帖太多", description: "全是转帖", module: "用户端", steps: "" }), []);
  });
  it("带密钥内容拦截；只提“密码”不拦截", () => {
    assert.equal(looksLikeSecret("我的 api_key = sk-abcdefghij1234567890"), true);
    assert.equal(looksLikeSecret("password = hunter2abc"), true);
    assert.equal(looksLikeSecret("密码登录失败，首页全是转帖"), false);
    assert.equal(looksLikeSecret("请把密钥发我看看"), false);
    assert.ok(validateMuseReportDraft({ title: "t", description: "api_key = sk-abcdefghij1234567890", module: "", steps: "" }).includes("内容里可能有密码或密钥，请删掉再提交"));
  });
  it("追问校验", () => {
    assert.equal(validateMuseReply("   "), "请填写追问内容");
    assert.equal(validateMuseReply("补充：还是不行"), null);
    assert.equal(validateMuseReply("secret = abcdefghij"), "内容里可能有密码或密钥，请删掉再提交");
  });
});

describe("向慕斯报问题：映射与时间", () => {
  it("mapMuseReport 补全缺失字段；非法状态默认 new", () => {
    const r = mapMuseReport({ id: "mr_x", title: "t" });
    assert.ok(r);
    assert.equal(r!.status, "new");
    assert.equal(r!.queueStatus, "open");
    assert.equal(r!.description, "");
    assert.equal(r!.replyCount, 0);
    assert.equal(r!.lastReplyAt, null);
    assert.equal(mapMuseReport(null), null);
    assert.equal(mapMuseReport({ title: "没 id" }), null);
    const done = mapMuseReport(rawReport({ status: "done" }));
    assert.equal(done!.status, "done");
    assert.equal(done!.queueStatus, "done");
    assert.equal(done!.replies!.length, 2);
    assert.equal(done!.replies![1].author, "muse");
    assert.equal(done!.replies![1].authorLabel, "慕斯");
  });
  it("状态标签与时间格式", () => {
    assert.equal(statusLabel("new"), "待处理");
    assert.equal(statusLabel("read"), "处理中");
    assert.equal(statusLabel("done"), "已处理");
    assert.equal(formatMuseReportTime(null), "");
    assert.equal(formatMuseReportTime(1795915100000), "11-29 09:18");
  });
});

describe("向慕斯报问题：接口封装（假后端）", () => {
  it("列表 / 详情 / 上报 / 追问 / 改状态按约定发请求", async () => {
    const { call, calls } = mockBackend({
      adminMuseReports: (o) =>
        o.body
          ? { report: rawReport({ id: "mr_new", title: (o.body as Record<string, string>).title }) }
          : { reports: [rawReport()], nextCursor: null },
      adminMuseReport: () => ({ report: rawReport() }),
      adminMuseReportReplies: () => ({ report: rawReport({ replyCount: 2 }) }),
      adminMuseReportStatus: () => ({ report: rawReport({ status: "done" }) }),
    });
    const api = makeMuseReportsApi(call);
    const list = await api.list({ status: "open", limit: 20 });
    assert.ok(list.ok && list.data.reports.length === 1 && list.data.reports[0].id === "mr_abc");
    assert.deepEqual(calls[0].opts.query, { status: "open", cursor: undefined, limit: 20 });
    const get = await api.get("mr_abc");
    assert.ok(get.ok && get.data.report.replies!.length === 2);
    assert.deepEqual(calls[1].opts, { params: { id: "mr_abc" } });
    const sub = await api.submit({ title: "首页转帖太多", description: "全是转帖", module: "用户端", steps: "" });
    assert.ok(sub.ok && sub.data.report.id === "mr_new");
    assert.deepEqual(calls[2].opts.body, { title: "首页转帖太多", description: "全是转帖", module: "用户端", steps: "" });
    const rep = await api.reply("mr_abc", "补充：还是不行");
    assert.ok(rep.ok && rep.data.report.replyCount === 2);
    assert.deepEqual(calls[3].opts, { params: { id: "mr_abc" }, method: "POST", body: { content: "补充：还是不行" } });
    const st = await api.setStatus("mr_abc", "done");
    assert.ok(st.ok && st.data.report.status === "done");
    assert.deepEqual(calls[4].opts.body, { status: "done" });
  });
  it("服务器没有这个接口时返回「需服务端更新」", async () => {
    const api = makeMuseReportsApi(mockBackend({}).call);
    const r = await api.list();
    assert.ok(!r.ok && r.status === 404 && r.error === "需服务端更新");
  });
  it("接口登记在 /api/admin/muse-reports 下", () => {
    assert.equal(DEFAULT_ENDPOINT_MAP.adminMuseReports, "/api/admin/muse-reports");
    assert.equal(DEFAULT_ENDPOINT_MAP.adminMuseReport, "/api/admin/muse-reports/:id");
    assert.equal(DEFAULT_ENDPOINT_MAP.adminMuseReportReplies, "/api/admin/muse-reports/:id/replies");
    assert.equal(DEFAULT_ENDPOINT_MAP.adminMuseReportStatus, "/api/admin/muse-reports/:id/status");
    for (const [k, v] of Object.entries(DEFAULT_ENDPOINT_MAP)) if (k.startsWith("adminMuseReport")) assert.ok(v.startsWith("/api/admin/muse-reports"));
  });
});
