import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  adjBody, applyFrequencyPreset, cleanOverrides, creatingText, dailyBudgetText, diffSettings, intervalRangeText,
  KIND_LABEL, makePersonasApi, normalizeStatPost, outOfRangeHint, parseAdj, parseBoundedCount, parseCount, parseTags,
  pctToRate, presetIdOf, previewShown, rateToPct, resolvePersonaAvatar, sourceErrorText, validatePersonaSettings,
  type CallFn, type PersonaSettings,
} from "./personas.ts";

const base: PersonaSettings = {
  enabled: false, targetCount: 120, model: "",
  activeHours: { quietStart: 1, quietEnd: 7, quietFactor: 0.1 },
  defaults: { postIntervalMinutes: 480, actionIntervalMinutes: 15, likeRate: 0.35, favoriteRate: 0.08, repostRate: 0.03, commentRate: 0.06, replyToUsersRate: 0.7, groupJoinPerDay: 1, groupPostPerDay: 2 },
  categories: ["news", "politics", "sports", "economy"],
  limits: { maxActionsPerTick: 60, aiConcurrency: 2, maxAiCommentsPerPost: 3 },
  avatarStyles: ["notionists", "lorelei"], notifyOnLike: true,
  fastIntervalSeconds: 5, fastBatch: 50,
};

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

describe("AI 内部账号：设置只传改过的字段", () => {
  it("没改动时为空", () => assert.deepEqual(diffSettings(base, structuredClone(base)), {}));
  it("顶层和嵌套字段只带改过的子项", () => {
    const n = structuredClone(base);
    n.targetCount = 5000; n.model = "glm-4.7-flash"; n.defaults.likeRate = 0.5; n.activeHours.quietEnd = 8; n.categories = ["sports"];
    assert.deepEqual(diffSettings(base, n), {
      targetCount: 5000, model: "glm-4.7-flash", defaults: { likeRate: 0.5 }, activeHours: { quietEnd: 8 }, categories: ["sports"],
    });
  });
  it("账号数量不设上限", () => {
    assert.equal(parseCount("100000"), 100000);
    assert.equal(parseCount("-1"), null);
    assert.equal(parseCount("1.5"), null);
  });
});

describe("概率 / 标签 / 单独频率", () => {
  it("百分比和 0–1 互转", () => {
    assert.equal(rateToPct(0.35), "35");
    assert.equal(rateToPct(0.085), "8.5");
    assert.equal(pctToRate("35"), 0.35);
    assert.equal(pctToRate("8.5"), 0.085);
    assert.equal(pctToRate("101"), null);
    assert.equal(pctToRate("abc"), null);
  });
  it("兴趣用顿号空格逗号分隔并去重", () => assert.deepEqual(parseTags("sports、economy, sports  news"), ["sports", "economy", "news"]));
  it("单独频率全空 = null（用默认）", () => {
    assert.equal(cleanOverrides({ likeRate: null }), null);
    assert.deepEqual(cleanOverrides({ likeRate: 0.1, commentRate: undefined }), { likeRate: 0.1 });
  });
  it("创建进度", () => {
    const st = { envEnabled: true, running: true, lastTickAt: null, model: "", modelSource: "default", aiReady: true, lastError: null };
    assert.equal(creatingText({ ...st, accounts: { active: 40, paused: 0, retired: 0, creating: 20 } }, 120), "正在创建 20 个（已有 40 / 目标 120）");
    assert.equal(creatingText({ ...st, accounts: { active: 120, paused: 0, retired: 3, creating: 0 } }, 120), "已就绪 120 / 120");
  });
  it("BAD_FEED 显示原因", () => {
    assert.equal(sourceErrorText("BAD_FEED", "HTTP 404"), "抓不到这个来源：HTTP 404");
    assert.equal(sourceErrorText(undefined, "网络错误"), "网络错误");
  });
});

describe("接口封装（假后端）", () => {
  it("路径参数、查询和请求体按 §8.1", async () => {
    const { call, calls } = mockBackend({
      adminAiPersonasSettings: (o) => ({ settings: { ...base, ...(o.body as object) } }),
      adminAiPersonasAccounts: () => ({ accounts: [], nextCursor: "c2" }),
      adminAiPersonasAccount: (o) => ({ account: { userId: Number((o.params as Record<string, string>).userId) } }),
      adminAiPersonasAccountRetire: () => ({ account: {}, hiddenPosts: 2 }),
      adminAiPersonasStopAll: () => ({ paused: 120, hiddenPosts: 0, removedInteractions: 0 }),
      adminAiPersonasRun: () => ({ result: { actions: [{ userId: 1, kind: "post", ok: true }] } }),
      adminAiPersonasSources: (o) => (o.body ? { __err: { status: 400, code: "BAD_FEED", error: "HTTP 404" } } : { sources: [] }),
      adminAiPersonasSourceTest: () => ({ ok: true, items: [{ title: "a", url: "u", publishedAt: 1 }], ms: 820 }),
      adminAiPersonasLog: () => ({ log: [] }),
    });
    const api = makePersonasApi(call);
    const s = await api.saveSettings({ targetCount: 300 });
    assert.ok(s.ok);
    assert.deepEqual(calls[0], { name: "adminAiPersonasSettings", opts: { body: { targetCount: 300 } } });

    const a = await api.accounts({ status: "active", q: "", cursor: "c1" });
    assert.ok(a.ok && a.data.nextCursor === "c2");
    assert.deepEqual(calls[1].opts.query, { status: "active", q: undefined, cursor: "c1", limit: 50 });

    await api.updateAccount(1203, { status: "paused" });
    assert.deepEqual(calls[2].opts, { params: { userId: "1203" }, body: { status: "paused" } });
    await api.retireAccount(1203, true);
    assert.deepEqual(calls[3].opts.body, { hideContent: true });
    await api.stopAll({ hideContent: false, undoInteractions: true });
    assert.deepEqual(calls[4].opts.body, { hideContent: false, undoInteractions: true });
    await api.run("post");
    assert.deepEqual(calls[5].opts.body, { kind: "post", userId: null });

    const add = await api.addSource({ name: "x", url: "https://x/rss", category: "news", lang: "zh" });
    assert.ok(!add.ok && add.code === "BAD_FEED");
    const t = await api.testSource(3);
    assert.ok(t.ok && t.data.ms === 820 && t.data.items.length === 1);
    assert.deepEqual(calls.at(-1)!.opts.params, { id: "3" });

    await api.log({ kind: "post", userId: "12", before: 900 });
    assert.deepEqual(calls.at(-1)!.opts.query, { kind: "post", userId: "12", before: 900, limit: 100 });
  });
  it("服务器没有这个接口时返回「需服务端更新」", async () => {
    const api = makePersonasApi(mockBackend({}).call);
    const r = await api.overview();
    assert.ok(!r.ok && r.status === 404 && r.error === "需服务端更新");
  });
  it("接口登记在 /api/admin/ai/personas 下", async () => {
    const { DEFAULT_ENDPOINT_MAP } = await import("./backend.ts");
    assert.equal(DEFAULT_ENDPOINT_MAP.adminAiPersonas, "/api/admin/ai/personas");
    assert.equal(DEFAULT_ENDPOINT_MAP.adminAiPersonasAccountRetire, "/api/admin/ai/personas/accounts/:userId/retire");
    assert.equal(DEFAULT_ENDPOINT_MAP.adminAiPersonasSourceTest, "/api/admin/ai/personas/sources/:id/test");
    assert.equal(DEFAULT_ENDPOINT_MAP.adminAiPersonasAvatarStyles, "/api/admin/ai/personas/avatar-styles");
    for (const [k, v] of Object.entries(DEFAULT_ENDPOINT_MAP)) if (k.startsWith("adminAiPersonas")) assert.ok(v.startsWith("/api/admin/ai/personas"));
  });
});

describe("数据调整：新旧返回体", () => {
  const v2 = normalizeStatPost({
    id: "po_x", text: "t", author: null,
    real: { views: 10, likes: 3, saves: 1, reposts: 0 }, ai: { views: 25, likes: 9, saves: 2, reposts: 1 },
    adj: { views: 100, likes: 0, saves: 0, reposts: 0 }, shown: { views: 135, likes: 12, saves: 3, reposts: 1 },
  });
  it("新结构带 AI 和转帖", () => {
    assert.equal(v2.v2, true);
    assert.equal(v2.ai.views, 25);
    assert.equal(v2.shown.reposts, 1);
  });
  it("旧结构（没有 ai / shown）回退", () => {
    const old = normalizeStatPost({ id: "po_y", text: "", real: { views: 5, likes: 1, saves: 0 }, adj: { views: 10, likes: 0, saves: 0 } });
    assert.equal(old.v2, false);
    assert.deepEqual(old.ai, { views: 0, likes: 0, saves: 0, reposts: 0 });
    assert.equal(old.shown.views, 15);
  });
  it("保存只传改过的调整量，允许负数", () => {
    assert.deepEqual(adjBody(v2, { views: "100", likes: "5", saves: "0", reposts: "-1" }), { adj: { likes: 5, reposts: -1 } });
    assert.equal(adjBody(v2, { views: "1.5", likes: "0", saves: "0", reposts: "0" }), null);
    assert.equal(parseAdj(""), 0);
    assert.equal(parseAdj("－3"), -3);
  });
  it("预览显示值 = 真人 + AI + 调整，最小 0", () => {
    assert.equal(previewShown(v2, "views", "50"), 85);
    assert.equal(previewShown(v2, "likes", "-100"), 0);
  });
});

describe("AI 账号头像（avatar.path / url / fallback）", () => {
  it("path 走带令牌拉取，fallback data URI 作为备用图", () => {
    const r = resolvePersonaAvatar({ kind: "image", path: "/api/import/avatar?u=https%3A%2F%2Fx%2Fa.png", fallback: "data:image/svg+xml;base64,AAA" }, "北岸阿杰");
    assert.equal(r.path, "/api/import/avatar?u=https%3A%2F%2Fx%2Fa.png");
    assert.deepEqual(r.direct, ["data:image/svg+xml;base64,AAA"]);
    assert.equal(r.letter, "北");
  });
  it("完整 http(s) url 可直接显示，排在 fallback 前", () => {
    const r = resolvePersonaAvatar({ url: "https://cdn.example/a.jpg", fallback: "data:image/png;base64,B" }, "x");
    assert.equal(r.path, "");
    assert.deepEqual(r.direct, ["https://cdn.example/a.jpg", "data:image/png;base64,B"]);
  });
  it("fallback 可以是文字或 {letter,color}", () => {
    assert.equal(resolvePersonaAvatar({ fallback: "阿" }, "北岸").letter, "阿");
    const o = resolvePersonaAvatar({ fallback: { letter: "L", color: "#5B6CFF" } }, "北岸");
    assert.equal(o.letter, "L"); assert.equal(o.color, "#5B6CFF");
  });
  it("没有头像时用昵称首字；拒绝协议相对 / 外域路径当站内路径", () => {
    assert.equal(resolvePersonaAvatar(null, "晴川").letter, "晴");
    assert.equal(resolvePersonaAvatar({ path: "//evil.example/a.png" }, "a").path, "");
    assert.equal(resolvePersonaAvatar({ path: "/\\evil" }, "a").path, "");
    assert.equal(resolvePersonaAvatar({}, "").letter, "?");
  });
  it("不再把 md_ 拼成 /api/admin/media", () => {
    const r = resolvePersonaAvatar({ kind: "image", image: "md_abc" }, "a");
    assert.equal(r.path, ""); assert.deepEqual(r.direct, []);
  });
  it("apiBinary 的 rawPath 只接受站内相对路径", async () => {
    const { isSafeRelativePath } = await import("./backend.ts");
    assert.ok(isSafeRelativePath("/api/import/avatar?u=x"));
    assert.ok(!isSafeRelativePath("//evil.example/x"));
    assert.ok(!isSafeRelativePath("https://evil.example/x"));
    assert.ok(!isSafeRelativePath("/a b"));
    assert.ok(!isSafeRelativePath("/\\evil"));
  });
});

describe("Bug 8：频率预设与范围", () => {
  it("有界数字：超出范围返回 null；账号数量仍不设上限", () => {
    assert.equal(parseBoundedCount("60", 5, 120), 60);
    assert.equal(parseBoundedCount("121", 5, 120), null);
    assert.equal(parseBoundedCount("999999999", 5, 120), null);
    assert.equal(parseBoundedCount("4", 5, 120), null);
    assert.equal(parseCount("100000"), 100000);
  });
  it("预设：慢/标准/快都在新范围内；改过一个数就是自定义", () => {
    const slow = applyFrequencyPreset(base, "slow");
    assert.equal(slow.defaults.postIntervalMinutes, 120);
    assert.equal(slow.defaults.actionIntervalMinutes, 60);
    assert.equal(slow.defaults.commentIntervalMinutes, 30);
    assert.equal(slow.limits.commentConcurrency, 1);
    assert.equal(slow.limits.maxCommentsPerTick, 5);
    assert.equal(slow.limits.maxActionsPerTick, 20);
    assert.equal(slow.limits.aiConcurrency, 1);
    assert.equal(presetIdOf(slow), "slow");
    const fast = applyFrequencyPreset(base, "fast");
    assert.equal(fast.defaults.postIntervalMinutes, 30);
    assert.equal(fast.defaults.commentIntervalMinutes, 5);
    assert.equal(fast.limits.commentConcurrency, 3);
    assert.equal(fast.limits.maxCommentsPerTick, 20);
    assert.equal(fast.limits.maxActionsPerTick, 50);
    assert.equal(fast.limits.aiConcurrency, 2);
    assert.equal(presetIdOf(fast), "fast");
    assert.equal(presetIdOf(base), "custom");
    const tweaked = applyFrequencyPreset(base, "standard");
    tweaked.defaults.postIntervalMinutes = 61;
    assert.equal(presetIdOf(tweaked), "custom");
    assert.equal(applyFrequencyPreset(base, "standard").defaults.postIntervalMinutes, 60);
    // 只改评论间隔也是自定义
    const tweaked2 = applyFrequencyPreset(base, "standard");
    tweaked2.defaults.commentIntervalMinutes = 11;
    assert.equal(presetIdOf(tweaked2), "custom");
  });
  it("每档都说清实际随机范围和每天的量", () => {
    assert.equal(intervalRangeText(20), "20 分钟 → 实际 10–30 分钟随机");
    assert.equal(intervalRangeText(60), "60 分钟 → 实际 30–90 分钟随机");
    const s = applyFrequencyPreset(base, "standard");
    assert.equal(dailyBudgetText(s), "约每天每账号发 24 条、评论约 144 条、做 72 次动作；120 个账号合计约每天 2880 条帖子");
  });
  it("校验只拦改过的字段：老默认值（480/60）不改也能保存", () => {
    assert.deepEqual(validatePersonaSettings(base, base), []);
    const changed = structuredClone(base);
    changed.defaults.postIntervalMinutes = 999;
    assert.deepEqual(validatePersonaSettings(changed, base), ["发帖间隔请填 5 到 120 之间"]);
    const bad2 = structuredClone(base);
    bad2.limits.aiConcurrency = 5;
    bad2.limits.maxActionsPerTick = 51;
    assert.deepEqual(validatePersonaSettings(bad2, base), ["每轮动作请填 1 到 50 之间", "AI 并发请填 1 到 2 之间"]);
    const bad3 = structuredClone(base);
    bad3.defaults.likeRate = 1.5;
    assert.deepEqual(validatePersonaSettings(bad3, base), ["点赞概率请填 0% 到 100% 之间"]);
    // R2-11：评论间隔 / 评论并发 / 每轮评论超范围也拦
    const bad4 = structuredClone(base);
    bad4.defaults.commentIntervalMinutes = 0;
    bad4.limits.commentConcurrency = 11;
    bad4.limits.maxCommentsPerTick = 101;
    assert.deepEqual(validatePersonaSettings(bad4, base), ["评论间隔请填 1 到 60 之间", "评论并发请填 1 到 10 之间", "每轮评论请填 1 到 100 之间"]);
    // 老服务端没给评论字段时不拦（base 本来就没有）
    assert.equal(base.defaults.commentIntervalMinutes, undefined);
    assert.deepEqual(validatePersonaSettings(base, base), []);
    // 没传 orig 时全量校验：默认 480/60 本身就超新上限。
    assert.ok(validatePersonaSettings(base).includes("发帖间隔请填 5 到 120 之间"));
    assert.ok(validatePersonaSettings(base).includes("每轮动作请填 1 到 50 之间"));
  });
  it("老值超上限时给提示，不超不提示", () => {
    assert.match(outOfRangeHint("postIntervalMinutes", 480), /超出新上限/);
    assert.equal(outOfRangeHint("postIntervalMinutes", 60), "");
    assert.equal(outOfRangeHint("maxActionsPerTick", 50), "");
  });
});

describe("R2-9：转帖速率控制", () => {
  it("预设里有转帖间隔和每天转帖上限（慢 120/1、标准 60/3、快 30/5）", () => {
    const slow = applyFrequencyPreset(base, "slow");
    assert.equal(slow.defaults.repostIntervalMinutes, 120);
    assert.equal(slow.limits.maxRepostsPerDay, 1);
    const standard = applyFrequencyPreset(base, "standard");
    assert.equal(standard.defaults.repostIntervalMinutes, 60);
    assert.equal(standard.limits.maxRepostsPerDay, 3);
    const fast = applyFrequencyPreset(base, "fast");
    assert.equal(fast.defaults.repostIntervalMinutes, 30);
    assert.equal(fast.limits.maxRepostsPerDay, 5);
  });
  it("老服务端没返回新字段时，预设识别不受影响", () => {
    // base 本来就没有 repostIntervalMinutes / maxRepostsPerDay；把它改成标准档的其他数值后仍应识别为 standard。
    const s = structuredClone(base);
    s.defaults.postIntervalMinutes = 60; s.defaults.actionIntervalMinutes = 20;
    s.defaults.likeRate = 0.35; s.defaults.favoriteRate = 0.08; s.defaults.repostRate = 0.03;
    s.defaults.commentRate = 0.06; s.defaults.replyToUsersRate = 0.7;
    s.defaults.groupJoinPerDay = 1; s.defaults.groupPostPerDay = 2;
    s.limits.maxActionsPerTick = 30; s.limits.aiConcurrency = 1; s.limits.maxAiCommentsPerPost = 3;
    assert.equal(presetIdOf(s), "standard");
  });
  it("新字段改过后预设变自定义", () => {
    const s = applyFrequencyPreset(base, "standard");
    assert.equal(presetIdOf(s), "standard");
    const changed = structuredClone(s);
    changed.defaults.repostIntervalMinutes = 90;
    assert.equal(presetIdOf(changed), "custom");
  });
  it("转帖间隔 / 每天转帖上限超范围时拦住，并报实际范围", () => {
    const bad = structuredClone(base);
    bad.defaults.repostIntervalMinutes = 3;
    assert.deepEqual(validatePersonaSettings(bad, base), ["转帖间隔请填 5 到 1440 之间"]);
    const bad2 = structuredClone(base);
    bad2.limits.maxRepostsPerDay = 101;
    assert.deepEqual(validatePersonaSettings(bad2, base), ["每天转帖上限请填 0 到 100 之间"]);
    const ok = structuredClone(base);
    ok.defaults.repostIntervalMinutes = 60; ok.limits.maxRepostsPerDay = 3;
    assert.deepEqual(validatePersonaSettings(ok, base), []);
  });
  it("老值缺失时不拦：没改过新字段也能保存", () => {
    assert.deepEqual(validatePersonaSettings(base, base), []);
  });
  it("diffSettings 只带改过的新字段", () => {
    const n = structuredClone(base);
    n.defaults.repostIntervalMinutes = 45;
    assert.deepEqual(diffSettings(base, n), { defaults: { repostIntervalMinutes: 45 } });
    const n2 = structuredClone(base);
    n2.limits.maxRepostsPerDay = 2;
    assert.deepEqual(diffSettings(base, n2), { limits: { maxRepostsPerDay: 2 } });
  });
});

describe("R3：AI 关注控制", () => {
  it("每天关注上限 0–50：0（关掉）和 50 通过，51 和负数拦住", () => {
    const zero = structuredClone(base);
    zero.limits.maxFollowsPerDay = 0;
    assert.deepEqual(validatePersonaSettings(zero, base), []);
    const max = structuredClone(base);
    max.limits.maxFollowsPerDay = 50;
    assert.deepEqual(validatePersonaSettings(max, base), []);
    const over = structuredClone(base);
    over.limits.maxFollowsPerDay = 51;
    assert.deepEqual(validatePersonaSettings(over, base), ["每天关注上限请填 0 到 50 之间"]);
    const neg = structuredClone(base);
    neg.limits.maxFollowsPerDay = -1;
    assert.deepEqual(validatePersonaSettings(neg, base), ["每天关注上限请填 0 到 50 之间"]);
  });
  it("老服务端没返回关注字段时不拦：没改过也能保存", () => {
    assert.deepEqual(validatePersonaSettings(base, base), []);
  });
  it("diffSettings 只带改过的关注字段", () => {
    const n = structuredClone(base);
    n.limits.maxFollowsPerDay = 5;
    assert.deepEqual(diffSettings(base, n), { limits: { maxFollowsPerDay: 5 } });
    const n2 = structuredClone(base);
    n2.defaults.followOfficialFirst = false;
    assert.deepEqual(diffSettings(base, n2), { defaults: { followOfficialFirst: false } });
  });
  it("切频率预设不会清掉关注设置", () => {
    const s = structuredClone(base);
    s.limits.maxFollowsPerDay = 10;
    s.defaults.followOfficialFirst = false;
    const slow = applyFrequencyPreset(s, "slow");
    assert.equal(slow.limits.maxFollowsPerDay, 10);
    assert.equal(slow.defaults.followOfficialFirst, false);
    assert.equal(slow.defaults.postIntervalMinutes, 120);
    assert.equal(presetIdOf(slow), "slow");
  });
  it("关注字段不影响预设识别（预设里没有这些键）", () => {
    const s = applyFrequencyPreset(base, "standard");
    s.limits.maxFollowsPerDay = 5;
    s.defaults.followOfficialFirst = true;
    assert.equal(presetIdOf(s), "standard");
  });
});

describe("fix11：AI 投票 / 参加活动", () => {
  it("KIND_LABEL 有投票和参加活动", () => {
    assert.equal(KIND_LABEL.vote, "投票");
    assert.equal(KIND_LABEL.join_activity, "参加活动");
  });
  it("预设三档带上投票概率和每天投票/参加上限（慢 0.1/1、标准 0.3/5、快 0.5/10）", () => {
    const slow = applyFrequencyPreset(base, "slow");
    assert.equal(slow.defaults.voteRate, 0.1);
    assert.equal(slow.defaults.maxVotesPerDay, 1);
    const standard = applyFrequencyPreset(base, "standard");
    assert.equal(standard.defaults.voteRate, 0.3);
    assert.equal(standard.defaults.maxVotesPerDay, 5);
    const fast = applyFrequencyPreset(base, "fast");
    assert.equal(fast.defaults.voteRate, 0.5);
    assert.equal(fast.defaults.maxVotesPerDay, 10);
    assert.equal(presetIdOf(standard), "standard");
    const tweaked = structuredClone(standard);
    tweaked.defaults.voteRate = 0.4;
    assert.equal(presetIdOf(tweaked), "custom");
  });
  it("校验：投票概率超 1 拦住，每天投票/参加上限 51 拦住，0.3/5 放行", () => {
    const badRate = structuredClone(base);
    badRate.defaults.voteRate = 1.5;
    assert.deepEqual(validatePersonaSettings(badRate, base), ["投票概率请填 0% 到 100% 之间"]);
    const badMax = structuredClone(base);
    badMax.defaults.maxVotesPerDay = 51;
    assert.deepEqual(validatePersonaSettings(badMax, base), ["每天投票/参加上限请填 0 到 50 之间"]);
    const ok = structuredClone(base);
    ok.defaults.voteRate = 0.3; ok.defaults.maxVotesPerDay = 5;
    assert.deepEqual(validatePersonaSettings(ok, base), []);
    const zero = structuredClone(base);
    zero.defaults.voteRate = 0; zero.defaults.maxVotesPerDay = 0;
    assert.deepEqual(validatePersonaSettings(zero, base), []);
  });
  it("老服务端没返回投票字段时不拦：没改过也能保存", () => {
    assert.deepEqual(validatePersonaSettings(base, base), []);
    assert.equal(base.defaults.voteRate, undefined);
    assert.equal(base.defaults.maxVotesPerDay, undefined);
  });
  it("diffSettings 只带改过的投票字段", () => {
    const n = structuredClone(base);
    n.defaults.voteRate = 0.3; n.defaults.maxVotesPerDay = 5;
    assert.deepEqual(diffSettings(base, n), { defaults: { voteRate: 0.3, maxVotesPerDay: 5 } });
  });
});
