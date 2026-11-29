import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { describeEffectiveModels, quotaGroups } from "./quota-groups.ts";
import type { AiQuotaItem, AiQuotaOverview, AiProviderPurpose, EffectiveModels } from "./ai-api.ts";

const usage = { today: { calls: 1, searches: 0, errors: 0, promptTokens: 10, completionTokens: 5, tokens: 15 }, week: { calls: 7, searches: 0, errors: 0, promptTokens: 70, completionTokens: 35, tokens: 105 } };
const item = (over: Partial<AiQuotaItem> = {}): AiQuotaItem => ({
  id: "env", name: "智谱 AI", type: "zhipu", typeName: "智谱", model: "glm-5.3-flash", builtin: true, keyMasked: "aa…11", configured: true,
  active: true, search: true, source: "provider", balanceApi: true, balance: 0, currency: "CNY", unit: "token",
  totalGranted: 0, used: 0, resourcePackages: [], detail: null, fetchedAt: 1, error: null, stale: false,
  budgetTokens: null, budgetSince: null, usedSinceBudget: null, estimatedRemainingTokens: 0,
  lowBalance: 1, low: false, empty: false, usage,
  ...over,
});
const overview = (providers: AiQuotaItem[], groups?: AiQuotaOverview["groups"]): AiQuotaOverview =>
  ({ providers, groups, activeId: null, searchProviderId: null, ttlMs: 60000, at: 1 });

describe("额度分组卡（旧服务器兼容）", () => {
  it("没有 groups 时每个 key 单独一张卡", () => {
    const gs = quotaGroups(overview([item({ id: "env" }), item({ id: "aiprov_1", builtin: false, keyMasked: "bb…22", active: false })]));
    assert.equal(gs.length, 2);
    assert.deepEqual(gs.map((g) => g.members.length), [1, 1]);
    assert.equal(gs[1].members[0].keyMasked, "bb…22");
  });
  it("服务端给了 groups 就直接用", () => {
    const a = item({ id: "env" }), b = item({ id: "aiprov_1", builtin: false, active: false });
    const g = { ...a, id: "group-env", members: [a, b] };
    const gs = quotaGroups(overview([a, b], [g]));
    assert.equal(gs.length, 1);
    assert.equal(gs[0].members.length, 2);
  });
  it("空数据返回空数组", () => {
    assert.deepEqual(quotaGroups(null), []);
  });
});

const purposes: AiProviderPurpose[] = [
  { id: "posting", label: "AI 发帖" }, { id: "review", label: "AI 审查" }, { id: "assistant", label: "AI 助手" }, { id: "nickname", label: "昵称生成" },
];
const eff: EffectiveModels = {
  globalModel: "glm-5.3-flash",
  models: {
    posting: { model: "glm-5.3-flash", source: "global", used: true },
    review: { model: "glm-5.3-flashx", source: "provider", providerId: "aiprov_r", providerName: "智谱审查", used: true },
    assistant: { model: "glm-5.3-flash", source: "global", providerId: "env", providerName: "智谱（服务器默认）", used: true },
    nickname: { model: "glm-5.3-flash", source: "global", used: false },
  },
};

describe("全局模型实际覆盖", () => {
  it("专属优先、没有专属的走全局、没调用的单独列", () => {
    const s = describeEffectiveModels(eff, purposes);
    assert.deepEqual(s.covered, ["AI 发帖", "AI 助手"]);
    assert.deepEqual(s.byProvider, [{ label: "AI 审查", model: "glm-5.3-flashx", providerName: "智谱审查" }]);
    assert.deepEqual(s.byActive, []);
    assert.deepEqual(s.unused, ["昵称生成"]);
  });
  it("没有 effective 数据时全部为空（旧服务器走老文案）", () => {
    assert.deepEqual(describeEffectiveModels(null, purposes), { covered: [], byProvider: [], byActive: [], unused: [] });
  });
});
