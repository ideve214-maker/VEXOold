// fix10：额度卡按账号归并 + 每模块实际生效模型（全部是本地假接口，不访问外网、不需要真实密钥）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {groupQuotaItems, ZHIPU_BALANCE_URL} from '../ai-quota.mjs';

const ENV_KEY = 'zhipu-env-key-NOT-REAL-fix10';
const REVIEW_KEY = 'zhipu-review-key-NOT-REAL-0001';
let T = Date.parse('2026-11-29T02:00:00+08:00');
const json = (o, status = 200) => new Response(JSON.stringify(o), {status, headers: {'content-type': 'application/json'}});
// 假的“外网”：余额接口返回现金 0（账号级数据），资源包接口一律 404；不访问外网、不需要真实密钥。
async function fakeNet(url) {
  if (String(url) === ZHIPU_BALANCE_URL) return json({code: 200, msg: '操作成功', success: true, data: {balance: 0, availableBalance: 0, rechargeAmount: 0, giveAmount: 0, totalSpendAmount: 0, frozenBalance: 0}});
  return json({error: 'not found'}, 404);
}

// ---------- groupQuotaItems（纯函数，不建 app）----------
const usage = (calls, tokens) => ({today: {calls, searches: 0, errors: 0, promptTokens: tokens, completionTokens: 0, tokens}, week: {calls: calls * 7, searches: 0, errors: 0, promptTokens: tokens * 7, completionTokens: 0, tokens: tokens * 7}});
const item = (over = {}) => ({
  id: 'env', name: '智谱 AI', type: 'zhipu', typeName: '智谱', model: 'glm-5.3-flash', builtin: true,
  keyMasked: 'aa…11', configured: true, active: true, search: true, source: 'provider', balanceApi: true,
  balance: 0, currency: 'CNY', unit: 'token', totalGranted: 0, used: 0,
  resourcePackages: [
    {name: 'GLM-5.3-FlashX', remaining: 3000000, total: 3000000, unit: 'token', expiresAt: Date.parse('2026-12-14T00:00:00+08:00')},
    {name: 'GLM-5.3-Flash', remaining: 10800000, total: 10800000, unit: 'token', expiresAt: Date.parse('2026-12-14T00:00:00+08:00')},
  ],
  detail: {frozen: 0}, fetchedAt: T, error: null, stale: false,
  budgetTokens: null, budgetSince: null, usedSinceBudget: null, estimatedRemainingTokens: 13800000,
  lowBalance: 1, low: false, empty: false, usage: usage(10, 100),
  packageTokens: 13800000, packageSource: 'provider', packagesError: null, cashApplies: false, cashNote: 'resource_package', cashExempt: false, freeModel: false,
  ...over,
});

test('同一账号的两个 key 合并成一张卡，用量按 key 保留', () => {
  const a = item({keyMasked: 'aa…11', usage: usage(5, 50)});
  const b = item({id: 'aiprov_1', builtin: false, keyMasked: 'bb…22', active: false, model: 'glm-5.3-flashx', usage: usage(7, 70)});
  const groups = groupQuotaItems([a, b]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].members.length, 2);
  assert.equal(groups[0].packageTokens, 13800000);
  assert.equal(groups[0].resourcePackages.length, 2);
  assert.deepEqual(groups[0].members.map(m => m.usage.today.calls), [5, 7]);
  assert.deepEqual(groups[0].members.map(m => m.keyMasked), ['aa…11', 'bb…22']);
});

test('不同账号 / 不同厂商不合并', () => {
  const a = item();
  const otherAcct = item({id: 'aiprov_2', builtin: false, keyMasked: 'cc…33', balance: 5, packageTokens: 100,
    resourcePackages: [{name: 'GLM-5.3-Flash', remaining: 100, total: 100, unit: 'token'}]});
  const kimi = item({id: 'aiprov_3', type: 'moonshot', typeName: 'Kimi', name: 'Kimi', balance: 3.21, resourcePackages: [], packageTokens: null});
  assert.equal(groupQuotaItems([a, otherAcct]).length, 2);
  assert.equal(groupQuotaItems([a, kimi]).length, 2);
  assert.equal(groupQuotaItems([a, otherAcct, kimi]).length, 3);
});

test('估算和查错的卡不参与归并', () => {
  const est = item({id: 'aiprov_4', source: 'estimated'});
  const err = item({id: 'aiprov_5', error: '余额查询失败'});
  const groups = groupQuotaItems([item(), est, err]);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map(g => g.members.length), [1, 1, 1]);
});

test('预算设置不同不合并（卡面数字会不同）', () => {
  const a = item();
  const b = item({id: 'aiprov_6', builtin: false, budgetTokens: 20000000});
  assert.equal(groupQuotaItems([a, b]).length, 2);
});

// ---------- effectiveModels（走 HTTP 接口，和管理端看到的一致）----------
let srv, base, tok;
async function call(m, p, body, t = tok) {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch {}
  return {s: r.status, j, text};
}
const noKeys = text => { for (const k of [ENV_KEY, REVIEW_KEY]) assert.ok(!text.includes(k), '响应里出现了完整密钥'); };

test.before(async () => {
  srv = createApp({adminUsername: 'ops_fix10', adminPassword: 'OpsUsrPass1', clock: () => T,
    aiEnv: {AI_API_KEY: ENV_KEY, AI_API_BASE: 'https://open.bigmodel.cn/api/paas/v4', ADMIN_AI_KEY_SECRET: 'unit-test-secret'},
    aiFetch: fakeNet, adminAiOpts: {fetchImpl: fakeNet}});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  tok = (await call('POST', '/api/admin/auth/login', {username: 'ops_fix10', password: 'OpsUsrPass1'}, null)).j.token;
});
test.after(() => srv.close());

test('额度接口返回 groups：单 key 时和 providers 一一对应', async () => {
  const q = (await call('GET', '/api/admin/ai/quota')).j;
  assert.ok(Array.isArray(q.groups), 'quota 响应里要有 groups');
  assert.equal(q.groups.length, q.providers.length);
  assert.deepEqual(q.groups.map(g => g.members.length), q.providers.map(() => 1));
});

test('每模块实际生效模型：专属优先，没有专属走全局/当前使用', async () => {
  const m = await call('POST', '/api/admin/ai/model', {provider: 'zhipu', model: 'glm-5.3-flash'});
  assert.equal(m.s, 200);
  assert.equal(m.j.model, 'glm-5.3-flash');
  const add = await call('POST', '/api/admin/ai/providers', {type: 'zhipu', name: '智谱审查', apiKey: REVIEW_KEY, model: 'glm-5.3-flashx', purpose: 'review'});
  assert.equal(add.s, 200);
  const revId = add.j.savedId;
  const ov = await call('GET', '/api/admin/ai/providers');
  noKeys(ov.text);
  const eff = ov.j.effectiveModels;
  assert.equal(eff.globalModel, 'glm-5.3-flash');
  assert.deepEqual([eff.models.review.model, eff.models.review.source, eff.models.review.providerId, eff.models.review.used],
    ['glm-5.3-flashx', 'provider', revId, true]);
  assert.deepEqual([eff.models.posting.model, eff.models.posting.source], ['glm-5.3-flash', 'global']);
  assert.deepEqual([eff.models.assistant.model, eff.models.assistant.source], ['glm-5.3-flash', 'global']);
  // fix4（R2-2）已把 nickname 和 deity 从用途列表删除（昵称生成是本地词库，不调 LLM；deity 是孤儿键），
  // 所以这里只在它们还在列表里时才断言 used:false。
  if (eff.models.nickname) assert.equal(eff.models.nickname.used, false);
  if (eff.models.deity) assert.equal(eff.models.deity.used, false);
});
