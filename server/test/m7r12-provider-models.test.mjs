// 2.1.x 管理端「编辑 AI 接口」：对话模型下拉框 —— 服务端按服务商拉 /models 列表，
// 免费模型标 free，密钥绝不外泄；拉不到时智谱给规范清单兜底，其他服务商返回空列表，前端降级手动输入。
// 全部用本地假接口，不访问外网、不需要真实密钥。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {listProviderModels, parseModelList, isZhipuBase, clearModelsCache} from '../ai-provider-models.mjs';

const ENV_KEY = 'zhipu-env-key-NOT-REAL-1234';
const Z_KEY = 'sk-zhipu-NOT-REAL-5678';
const C_KEY = 'sk-custom-NOT-REAL-abcd';
let T = Date.parse('2026-11-29T02:00:00+08:00');
const hits = [];
const json = (o, status = 200) => new Response(JSON.stringify(o), {status, headers: {'content-type': 'application/json'}});

// 假的“外网”：按网址返回各家 /models 的样子
async function fakeNet(url, init = {}) {
  const u = String(url), auth = (init.headers || {}).Authorization || '';
  hits.push({url: u, auth});
  if (u === 'https://open.bigmodel.cn/api/paas/v4/models') {
    if (auth !== 'Bearer ' + ENV_KEY && auth !== 'Bearer ' + Z_KEY) return json({error: {message: 'invalid key'}}, 401);
    return json({data: [{id: 'glm-4.7-flash', object: 'model'}, {id: 'glm-5.3-flash', object: 'model'}, {id: 'glm-4-flash-250414', object: 'model'}], object: 'list'});
  }
  if (u === 'https://llm.example.com/v1/models') {
    if (auth !== 'Bearer ' + C_KEY) return json({error: {message: 'bad key'}}, 401);
    return json({models: [{slug: 'chat-x'}, {slug: 'chat-y'}]});
  }
  if (u === 'https://down.example.com/v1/models') return json({error: 'boom'}, 500);
  if (u.endsWith('/chat/completions')) {
    return json({choices: [{message: {role: 'assistant', content: 'p'}}], usage: {prompt_tokens: 3, completion_tokens: 1, total_tokens: 4}});
  }
  return json({error: 'not found'}, 404);
}

let srv, base, tok;
async function call(m, p, body, t = tok) {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch {}
  return {s: r.status, j, text};
}
const noKeys = text => { for (const k of [ENV_KEY, Z_KEY, C_KEY]) assert.ok(!text.includes(k), '响应里出现了完整密钥'); };

test.before(async () => {
  clearModelsCache();
  srv = createApp({adminUsername: 'ops_models', adminPassword: 'OpsUsrPass1', clock: () => T,
    aiEnv: {AI_API_KEY: ENV_KEY, AI_API_BASE: 'https://open.bigmodel.cn/api/paas/v4', ADMIN_AI_KEY_SECRET: 'unit-test-secret'},
    aiFetch: fakeNet, adminAiOpts: {fetchImpl: fakeNet}});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  tok = (await call('POST', '/api/admin/auth/login', {username: 'ops_models', password: 'OpsUsrPass1'}, null)).j.token;
});
test.after(() => srv.close());

test('parseModelList：OpenAI data[].id、智谱 models[].slug、字符串数组都认；非法 id 丢掉、去重', () => {
  assert.deepEqual(parseModelList({data: [{id: 'glm-4.7-flash'}, {id: 'glm-5.3-flash'}]}), ['glm-4.7-flash', 'glm-5.3-flash']);
  assert.deepEqual(parseModelList({models: [{slug: 'chat-x'}, {slug: 'chat-y'}]}), ['chat-x', 'chat-y']);
  assert.deepEqual(parseModelList({data: ['a-model', 'b-model']}), ['a-model', 'b-model']);
  assert.deepEqual(parseModelList({data: [{id: 'dup'}, {id: 'dup'}, {id: ''}, {id: 'deepseek-chat'}, {id: 'bad id'}, {id: 'x'.repeat(90)}]}), ['dup']);
  assert.deepEqual(parseModelList(null), []);
  assert.deepEqual(parseModelList({data: 'not-an-array'}), []);
});

test('isZhipuBase：只认智谱官方域名', () => {
  assert.equal(isZhipuBase('https://open.bigmodel.cn/api/paas/v4'), true);
  assert.equal(isZhipuBase('https://open.bigmodel.cn'), true);
  assert.equal(isZhipuBase('https://api.z.ai/api/paas/v4'), true);
  assert.equal(isZhipuBase('https://api.moonshot.cn/v1'), false);
  assert.equal(isZhipuBase('https://bigmodel.cn.evil.example/v1'), false);
  assert.equal(isZhipuBase('not-a-url'), false);
});

test('listProviderModels（单元）：智谱拉到列表并标 free；slug 形状也认；失败降级；60 秒缓存', async () => {
  clearModelsCache();
  hits.length = 0;
  const z = await listProviderModels({id: 'aiprov_z', base: 'https://open.bigmodel.cn/api/paas/v4', key: Z_KEY, model: 'glm-5.3-flash', keyHint: 'sk-…5678'},
    {fetchImpl: fakeNet, isFree: m => ['glm-4.7-flash', 'glm-4-flash-250414'].includes(m)});
  assert.equal(z.source, 'provider');
  assert.deepEqual(z.models.map(m => [m.id, m.free, m.current]),
    [['glm-4.7-flash', true, false], ['glm-5.3-flash', false, true], ['glm-4-flash-250414', true, false]]);
  assert.equal(hits.filter(h => h.url.endsWith('/models')).length, 1);
  assert.equal(hits[0].auth, 'Bearer ' + Z_KEY, '用的是这家自己的 key');
  // 60 秒内不再拉
  await listProviderModels({id: 'aiprov_z', base: 'https://open.bigmodel.cn/api/paas/v4', key: Z_KEY, model: 'glm-5.3-flash', keyHint: 'sk-…5678'}, {fetchImpl: fakeNet, isFree: () => false});
  assert.equal(hits.filter(h => h.url.endsWith('/models')).length, 1, '缓存期内不应重复拉');
  const z2 = await listProviderModels({id: 'aiprov_z', base: 'https://open.bigmodel.cn/api/paas/v4', key: Z_KEY, model: 'glm-5.3-flash', keyHint: 'sk-…5678'}, {fetchImpl: fakeNet, refresh: true, isFree: () => false});
  assert.equal(z2.cached, undefined);
  assert.equal(hits.filter(h => h.url.endsWith('/models')).length, 2, 'refresh=1 绕过缓存');

  const c = await listProviderModels({id: 'aiprov_c', base: 'https://llm.example.com/v1', key: C_KEY, model: 'chat-x', keyHint: 'sk-…abcd'}, {fetchImpl: fakeNet, isFree: () => false});
  assert.equal(c.source, 'provider');
  assert.deepEqual(c.models.map(m => [m.id, m.free, m.current]), [['chat-x', false, true], ['chat-y', false, false]]);

  // 非智谱拉不到：空列表 + 手动填写提示
  const d = await listProviderModels({id: 'aiprov_d', base: 'https://down.example.com/v1', key: C_KEY, model: 'm', keyHint: 'sk-…abcd'}, {fetchImpl: fakeNet, isFree: () => false});
  assert.deepEqual([d.source, d.models, d.error], ['none', [], '这个接口没有返回模型列表，请手动填写模型名']);

  // 智谱拉不到：规范清单兜底（4 项，免费的标 free）
  const f = await listProviderModels({id: 'aiprov_f', base: 'https://down.example.com/v1', key: C_KEY, model: 'glm-4.7-flash', keyHint: 'sk-…abcd'}, {fetchImpl: async () => { throw new Error('down'); }, isFree: () => false});
  assert.equal(f.source, 'none', 'down.example.com 不是智谱地址，不给规范清单');
  const fz = await listProviderModels({id: 'aiprov_fz', base: 'https://open.bigmodel.cn/api/paas/v4', key: 'bad-key', model: 'glm-4.7-flash', keyHint: 'ba…-key'}, {fetchImpl: async () => { throw new Error('down'); }, isFree: () => false});
  assert.equal(fz.source, 'fallback');
  assert.deepEqual(fz.models.map(m => m.id), ['glm-5.3-flash', 'glm-5.3-flashx', 'glm-4.7-flash', 'glm-4-flash-250414']);
  assert.deepEqual(fz.models.map(m => m.free), [false, false, true, true]);
  assert.match(fz.error, /常用模型/);

  // 没配密钥
  const nk = await listProviderModels({id: 'aiprov_nk', base: 'https://open.bigmodel.cn/api/paas/v4', key: '', model: 'glm-4.7-flash'}, {fetchImpl: fakeNet});
  assert.deepEqual([nk.source, nk.models, nk.error], ['none', [], '还没有配置密钥']);
  const kb = await listProviderModels({id: 'aiprov_kb', base: 'https://open.bigmodel.cn/api/paas/v4', key: '', keyBroken: true, model: 'glm-4.7-flash'}, {fetchImpl: fakeNet});
  assert.match(kb.error, /重新填写/);
});

test('GET /api/admin/ai/providers/:id/models：要管理员登录；未知 id 404；返回里绝不含完整密钥', async () => {
  clearModelsCache();
  assert.equal((await call('GET', '/api/admin/ai/providers/env/models', null, null)).s, 401);
  assert.equal((await call('GET', '/api/admin/ai/providers/nope/models')).j.error.code, 'NOT_FOUND');
  hits.length = 0;
  const r = await call('GET', '/api/admin/ai/providers/env/models');
  assert.equal(r.s, 200);
  noKeys(r.text);
  assert.equal(r.j.providerId, 'env');
  assert.equal(r.j.source, 'provider');
  assert.deepEqual(r.j.models.map(m => m.id), ['glm-4.7-flash', 'glm-5.3-flash', 'glm-4-flash-250414']);
  assert.equal(r.j.models.find(m => m.id === 'glm-4.7-flash').free, true, 'glm-4.7-flash 标免费');
  assert.equal(r.j.models.find(m => m.id === 'glm-5.3-flash').free, false, 'glm-5.3-flash 是收费的，不能标免费');
  assert.ok(hits.some(h => h.url === 'https://open.bigmodel.cn/api/paas/v4/models' && h.auth === 'Bearer ' + ENV_KEY));

  // 自定义服务商：slug 形状也能列出来
  const add = await call('POST', '/api/admin/ai/providers', {type: 'custom', name: '兼容接口', baseUrl: 'https://llm.example.com/v1', model: 'chat-x', apiKey: C_KEY});
  assert.equal(add.s, 200);
  const id = add.j.savedId;
  const r2 = await call('GET', `/api/admin/ai/providers/${id}/models`);
  assert.equal(r2.s, 200);
  noKeys(r2.text);
  assert.deepEqual(r2.j.models.map(m => m.id), ['chat-x', 'chat-y']);
  assert.ok(r2.j.models.every(m => m.free === false), '非智谱不标免费');

  // 拉不到的自定义服务商：空列表，前端降级手动输入
  const add2 = await call('POST', '/api/admin/ai/providers', {type: 'custom', name: '挂掉的接口', baseUrl: 'https://down.example.com/v1', model: 'm', apiKey: C_KEY});
  const r3 = await call('GET', `/api/admin/ai/providers/${add2.j.savedId}/models`);
  assert.equal(r3.s, 200);
  assert.deepEqual([r3.j.source, r3.j.models], ['none', []]);
  assert.match(r3.j.error, /手动填写/);
});
