// 第二轮修复（2.1.4 R2-1/2/3/4/5/6/7/9）服务端测试：用途隔离、审帖改名、热门刷新、
// 模型唯一优先级、canonical 清单 + temperature 兜底、自动广告方向、推荐热度兜底、转帖节流。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {openDb} from '../db.mjs';
import {createAiProviders} from '../ai-providers.mjs';
import {createAiRouter} from '../ai-failover.mjs';
import {temperatureFor, AI_MODEL_CATALOG} from '../ai-model.mjs';
import {createAiAssist} from '../ai-assist.mjs';
import {createWebSearch} from '../ai-web-search.mjs';
import {createAiPersonas, DEFAULT_SETTINGS} from '../ai-personas.mjs';
import {AUTO_DIRECTION_POOL} from '../ai-auto-ads.mjs';

const ENV_KEY = 'zhipu-env-key-NOT-REAL-5678';
let seq = 0;
let T = Date.parse('2026-11-21T12:00:00+08:00');
const clock = () => T;

function boot(opts = {}) {
  const srv = createApp({clock, adminUsername: 'fix4_ops', adminPassword: 'Fix4Pass1',
    aiEnv: {AI_API_KEY: ENV_KEY, ADMIN_AI_AUTO_ADS: '1', ...(opts.aiEnv || {})},
    aiFetch: opts.aiFetch || (async () => { throw new Error('offline'); }),
    adminAiOpts: {fetchImpl: opts.llm || (async () => { throw new Error('offline'); })},
    importAuto: false, scheduleAuto: false});
  return srv;
}
async function listen(srv) {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const call = async (m, p, body, tok) => {
    const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
    let j = null; try { j = await r.json(); } catch {}
    return {s: r.status, j};
  };
  const adminTok = (await call('POST', '/api/admin/auth/login', {username: 'fix4_ops', password: 'Fix4Pass1'}, null)).j.token;
  const acc = async (n) => {
    const u = n + (++seq);
    const r = await call('POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
    assert.equal(r.s, 200, JSON.stringify(r.j));
    return {tok: r.j.token, id: r.j.user.id, u};
  };
  const close = () => new Promise(r => { srv.close(r); srv.closeAllConnections?.(); });
  return {srv, base, call, adminTok, acc, close, db: srv.db};
}
async function postAs(b, a, text, extra = {}) {
  const r = await b.call('POST', '/api/posts', {text, ...extra}, a.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r.j.post.id;
}
function engage(db, postId, {likes = [], comments = [], saves = [], reposts = []} = {}) {
  for (const uid of likes) db.prepare('INSERT INTO post_reactions(post_id,user_id,emoji_idx,created_at) VALUES(?,?,0,?)').run(postId, uid, T);
  comments.forEach((uid, i) => db.prepare('INSERT INTO post_comments(id,post_id,author_id,parent_id,text,created_at,deleted_at) VALUES(?,?,?,?,?,?,NULL)').run('cm_' + postId + '_' + i, postId, uid, null, '评', T));
  for (const uid of saves) db.prepare("INSERT INTO saved_items(user_id,kind,target,created_at) VALUES(?,'post',?,?)").run(uid, postId, T);
  reposts.forEach((uid, i) => db.prepare('INSERT INTO posts(id,author_id,text,created_at,updated_at,repost_of) VALUES(?,?,?,?,?,?)').run('po_rt_' + postId + '_' + i, uid, '', T, T, postId));
}

// ---------- R2-1 / R2-2：用途与 env 用途 ----------
test('R2-1/R2-2：purposes 剩 6 项，无 deity/nickname，review 叫“AI 审帖”；env 只能改 purpose', async () => {
  const b = await listen(boot());
  try {
    const ov = (await b.call('GET', '/api/admin/ai/providers', null, b.adminTok)).j;
    assert.deepEqual(ov.purposes.map(p => p.id), ['posting', 'bot_post', 'bot_comment', 'review', 'assistant']);
    assert.equal(ov.purposes.find(p => p.id === 'review').label, 'AI 审帖');
    // env 改用途：只接受 purpose
    const ok = await b.call('POST', '/api/admin/ai/providers/env', {purpose: 'posting'}, b.adminTok);
    assert.equal(ok.s, 200, JSON.stringify(ok.j));
    assert.equal(ok.j.providers.find(p => p.id === 'env').purpose, 'posting');
    assert.equal(ok.j.savedId, 'env');
    // env 改别的字段仍拒绝
    const bad = await b.call('POST', '/api/admin/ai/providers/env', {purpose: 'posting', model: 'glm-4-flash'}, b.adminTok);
    assert.equal(bad.s, 400, JSON.stringify(bad.j));
    assert.equal(bad.j.error.code, 'BUILTIN');
    // 新建接口指定已删除的用途拒绝
    const bad2 = await b.call('POST', '/api/admin/ai/providers', {type: 'zhipu', name: 'GLM #X', apiKey: '<redacted>', model: 'glm-4.7-flash', purpose: 'deity'}, b.adminTok);
    assert.equal(bad2.s, 400, JSON.stringify(bad2.j));
    assert.equal(bad2.j.error.code, 'BAD_PURPOSE');
    // 清掉 env 用途
    const clr = await b.call('POST', '/api/admin/ai/providers/env', {purpose: ''}, b.adminTok);
    assert.equal(clr.s, 200, JSON.stringify(clr.j));
    assert.equal(clr.j.providers.find(p => p.id === 'env').purpose, null);
  } finally { await b.close(); }
});

test('R2-1b：chain 用途隔离——同用途额度用完报 AI_ALL_EXHAUSTED（带 purpose），不串到别的模块；通用调用仍可容灾', async () => {
  const db = openDb(':memory:');
  const providers = createAiProviders(db, {env: {AI_API_KEY: ENV_KEY}, now: clock});
  const p1 = providers.save({id: 1}, {type: 'zhipu', name: 'GLM #1', apiKey: '<redacted>', model: 'glm-4.7-flash', purpose: 'posting'});
  const p2 = providers.save({id: 1}, {type: 'zhipu', name: 'GLM #2', apiKey: '<redacted>', model: 'glm-4.7-flash', purpose: 'posting'});
  // providersFor：同用途只列同用途；没人管的用途只列通用备用
  assert.deepEqual(providers.providersFor('posting').map(p => p.id), [p1.id, p2.id]);
  assert.deepEqual(providers.providersFor('review').map(p => p.id), ['env']);
  const router = createAiRouter(db, {providers, quota: {exhaustion: async p => (p.purpose === 'posting' ? {exhausted: true, reason: 'balance'} : {exhausted: false}), markExhausted: () => {}}, audit: () => {}});
  await assert.rejects(router.call('chat', async p => 'ok:' + p.id, {purpose: 'posting'}),
    e => e.code === 'AI_ALL_EXHAUSTED' && e.s === 503 && e.extra && e.extra.purpose === 'posting');
  assert.equal(await router.call('chat', async p => 'ok:' + p.id), 'ok:env');
  // 旧数据清理：残留的 deity/nickname 用途在 providers 初始化时清掉（不用 SQL 迁移，旧库可能没有 purpose 列）
  db.prepare('UPDATE ai_providers SET purpose=? WHERE id=?').run('deity', p1.id);
  createAiProviders(db, {env: {AI_API_KEY: ENV_KEY}, now: clock});
  assert.equal(db.prepare('SELECT purpose FROM ai_providers WHERE id=?').get(p1.id).purpose, null);
});

test('R2-5a：GET /api/admin/ai/model 的 presets 是全站唯一清单（5 个，带 id/label/free）', async () => {
  const b = await listen(boot());
  try {
    const g = (await b.call('GET', '/api/admin/ai/model', null, b.adminTok)).j;
    assert.equal(g.presets.length, 5, JSON.stringify(g.presets));
    for (const p of g.presets) assert.ok(p.id && p.model === p.id && p.label && typeof p.free === 'boolean', JSON.stringify(p));
    assert.deepEqual(g.presets.map(p => p.id), ['glm-5.3-flash', 'glm-5.3-flashx', 'glm-4.7-flash', 'glm-4-flash-250414', 'glm-4-flash']);
    assert.ok(!g.presets.some(p => p.id === 'glm-5.3'), '未验证的 glm-5.3 不进清单');
    assert.equal(AI_MODEL_CATALOG.length, 5);
  } finally { await b.close(); }
});

// ---------- R2-4：审查模型唯一优先级 ----------
test('R2-4：审查页模型优先于全站模型；保存返回实际生效值；日志记实际调用的模型', async () => {
  const seen = [];
  const aiFetch = async (url, init = {}) => {
    const body = JSON.parse(init.body || '{}');
    seen.push({model: body.model, temperature: body.temperature});
    return new Response(JSON.stringify({choices: [{message: {role: 'assistant', content: JSON.stringify({verdict: 'allow', category: '', reason: ''})}}]}), {status: 200, headers: {'content-type': 'application/json'}});
  };
  const b = await listen(boot({aiFetch}));
  try {
    // 只设全站模型：审查页跟全站
    await b.call('POST', '/api/admin/ai/model', {model: 'glm-4.7-flash'}, b.adminTok);
    let g = (await b.call('GET', '/api/admin/ai-moderation', null, b.adminTok)).j;
    assert.equal(g.settings.model, 'glm-4.7-flash');
    assert.equal(g.settings.effectiveSource, 'global');
    // 审查页设自己的模型：优先于全站
    const sv = await b.call('POST', '/api/admin/ai-moderation', {enabled: true, model: 'glm-4-flash-250414'}, b.adminTok);
    assert.equal(sv.s, 200, JSON.stringify(sv.j));
    assert.equal(sv.j.settings.model, 'glm-4-flash-250414');
    assert.equal(sv.j.settings.effectiveModel, 'glm-4-flash-250414');
    assert.equal(sv.j.settings.effectiveSource, 'moderation');
    g = (await b.call('GET', '/api/admin/ai-moderation', null, b.adminTok)).j;
    assert.equal(g.settings.model, 'glm-4-flash-250414');
    // 审查页 status 的 models 与全站清单同源（含 5.x）
    assert.ok(g.status.models.includes('glm-5.3-flash') && g.status.models.includes('glm-4-flash'), JSON.stringify(g.status.models));
    // 实际调用用审查页的模型，日志也记这个模型
    const t = await b.call('POST', '/api/admin/ai-moderation/test', {text: '你好世界'}, b.adminTok);
    assert.equal(t.s, 200, JSON.stringify(t.j));
    assert.equal(seen[seen.length - 1].model, 'glm-4-flash-250414', JSON.stringify(seen));
    g = (await b.call('GET', '/api/admin/ai-moderation', null, b.adminTok)).j;
    assert.equal(g.logs[0].model, 'glm-4-flash-250414', JSON.stringify(g.logs[0]));
  } finally { await b.close(); }
});

// ---------- R2-5：temperatureFor 兜底 ----------
test('R2-5b：GLM-5.x 一律 temperature=1；助手/联网搜索不再 400', async () => {
  assert.equal(temperatureFor('glm-5.3-flash', 0.2), 1);
  assert.equal(temperatureFor('glm-5.3-flashx', 0), 1);
  assert.equal(temperatureFor('glm-4.7-flash', 0.2), 0.2);
  assert.equal(temperatureFor('glm-4.7-flash', undefined), 0.7);
  // AI 助手（ai-assist）：全局模型切到 GLM-5.3-Flash，翻译也不再 400
  const db = openDb(':memory:');
  const seen = [];
  const fake = async (url, init = {}) => {
    seen.push(JSON.parse(init.body || '{}'));
    return new Response(JSON.stringify({choices: [{message: {role: 'assistant', content: 'hello'}}]}), {status: 200, headers: {'content-type': 'application/json'}});
  };
  const assist = createAiAssist(db, {env: {AI_API_KEY: ENV_KEY, AI_MODEL: 'glm-5.3-flash'}, fetchImpl: fake, now: clock});
  const tr = await assist.translate({id: 1}, {text: '你好'});
  assert.equal(tr.text, 'hello');
  assert.equal(seen[0].model, 'glm-5.3-flash');
  assert.equal(seen[0].temperature, 1, JSON.stringify(seen[0]));
  // 联网搜索（ai-web-search）：5.x 模型也包 temperature=1
  const wseen = [];
  const wfake = async (url, init = {}) => {
    wseen.push(JSON.parse(init.body || '{}'));
    return new Response(JSON.stringify({choices: [{message: {role: 'assistant', content: ''}}], web_search: [{title: '店', link: 'https://shop.example.com/', content: '好', media: 'm'}]}), {status: 200, headers: {'content-type': 'application/json'}});
  };
  const web = createWebSearch({fetchImpl: wfake, now: clock, provider: () => ({base: 'https://open.bigmodel.cn/api/paas/v4', key: 'k', model: 'glm-5.3-flash'})});
  const r = await web.search('济南 小吃');
  assert.equal(r.results.length, 1);
  assert.equal(wseen[0].temperature, 1, JSON.stringify(wseen[0]));
});

// ---------- R2-6：自动广告方向 ----------
test('R2-6：mode=auto + 空 query 走自动方向（标注 source:auto）；手动 query 优先', async () => {
  let SEARCH = [];
  const R = (n) => ({title: '济南小吃店' + n, link: `https://shop${n}.example.com/`, content: '老字号', media: '大众点评'});
  const llm = async (url, init) => {
    const body = JSON.parse(init.body);
    const ok = (o) => new Response(JSON.stringify(o), {status: 200, headers: {'content-type': 'application/json'}});
    if (body.tools && body.tools[0] && body.tools[0].type === 'web_search') return ok({choices: [{message: {role: 'assistant', content: ''}}], web_search: SEARCH});
    if (body.response_format) {
      const req = JSON.parse(body.messages[1].content);
      return ok({choices: [{message: {role: 'assistant', content: JSON.stringify({suitable: true, reason: 'ok', advertiser: req.title.slice(0, 8), title: req.title.slice(0, 20) + ' 开业啦', text: '欢迎到店', cta: '去看看'})}}]});
    }
    return ok({choices: [{message: {role: 'assistant', content: '好的'}}]});
  };
  const b = await listen(boot({llm}));
  try {
    SEARCH = [R(1), R(2), R(3)];
    await b.call('POST', '/api/admin/ai/auto-ads/settings', {enabled: true}, b.adminTok);
    const s = await b.call('POST', '/api/admin/ai/auto-ads/settings', {mode: 'auto', query: ''}, b.adminTok);
    assert.equal(s.s, 200, JSON.stringify(s.j));
    assert.equal(s.j.settings.mode, 'auto');
    assert.equal(s.j.settings.query, '');
    const run = await b.call('POST', '/api/admin/ai/auto-ads/run', null, b.adminTok);
    assert.equal(run.s, 200, JSON.stringify(run.j));
    assert.equal(run.j.result.directionSource, 'auto');
    assert.ok(run.j.result.directions.length > 0);
    assert.ok(run.j.result.directions.every(d => d.source === 'auto'), JSON.stringify(run.j.result.directions));
    assert.ok(AUTO_DIRECTION_POOL.includes(run.j.result.directions[0].query), '自动方向来自内置清单');
    assert.ok(run.j.result.published.length >= 1, JSON.stringify(run.j.result));
    // 手动 query 优先于自动方向
    b.db.exec("DELETE FROM marketing_ads WHERE source='ai'");
    await b.call('POST', '/api/admin/ai/auto-ads/settings', {query: '手动方向A\n手动方向B'}, b.adminTok);
    const run2 = await b.call('POST', '/api/admin/ai/auto-ads/run', null, b.adminTok);
    assert.equal(run2.j.result.directionSource, 'manual');
    assert.ok(run2.j.result.directions.every(d => d.source === 'manual'), JSON.stringify(run2.j.result.directions));
    // mode 非法拒绝
    assert.equal((await b.call('POST', '/api/admin/ai/auto-ads/settings', {mode: 'weird'}, b.adminTok)).s, 400);
  } finally { await b.close(); }
});

// ---------- R2-3：热门刷新 + 7 天过期 ----------
test('R2-3：auto-fill 满员也刷新（replaced[]），列表按分数降序；超 7 天自动下榜', async () => {
  const b = await listen(boot());
  try {
    const a = await b.acc('h3a'), c = await b.acc('h3c');
    const fillers = [];
    for (let i = 0; i < 20; i++) {
      const id = await postAs(b, a, '填充帖 ' + i);
      fillers.push(id);
      b.db.prepare('INSERT INTO hot_posts(post_id, position, added_at, added_by_admin_id) VALUES(?,?,?,?)').run(id, i + 1, T, 1);
    }
    const hot = await postAs(b, a, '最热帖', {category: 'news'});
    engage(b.db, hot, {likes: [a.id, c.id], comments: [a.id], saves: [c.id]}); // 2+2+2=6
    const res = await b.call('POST', '/api/admin/hot-posts/auto-fill', {}, b.adminTok);
    assert.equal(res.s, 200, JSON.stringify(res.j));
    assert.deepEqual(res.j.added, [hot]);
    assert.equal(res.j.addedCount, 1);
    assert.equal(res.j.replaced.length, 1, JSON.stringify(res.j.replaced));
    assert.ok(fillers.includes(res.j.replaced[0]));
    assert.equal(res.j.items.length, 20);
    assert.equal(res.j.items[0].postId, hot, '分数最高的排第一');
    assert.ok(res.j.items.every((x, i, arr) => i === 0 || x.score <= arr[i - 1].score), '按分数降序');
    // 8 天后：全部超期，自动下榜；再跑 auto-fill 也补不出（窗口内无帖）
    T += 8 * 24 * 3600e3;
    const list = (await b.call('GET', '/api/admin/hot-posts', null, b.adminTok)).j;
    assert.deepEqual(list.items, []);
    const user = (await b.call('GET', '/api/hot-posts', null, a.tok)).j;
    assert.deepEqual(user.posts, []);
    const res2 = await b.call('POST', '/api/admin/hot-posts/auto-fill', {}, b.adminTok);
    assert.equal(res2.j.addedCount, 0);
    assert.equal(res2.j.replacedCount, 20);
  } finally { await b.close(); }
});

// ---------- R2-7：为你推荐不再是时间序 ----------
test('R2-7：无信号时按热度排（不是时间序）；关注的作者优先；最新仍是时间序', async () => {
  const b = await listen(boot());
  try {
    const author = await b.acc('r7a'), viewer = await b.acc('r7v'), other = await b.acc('r7o'), third = await b.acc('r7t');
    const old = await postAs(b, author, '旧帖但很火', {category: 'tech'});
    T += 60e3; // 固定时钟下两帖 created_at 相同会退化为随机 ID 排序：推进时钟让“新/旧”真实可分
    const fresh = await postAs(b, author, '新帖没人理', {category: 'tech'});
    // 注意：点赞来自别人（不是 viewer），viewer 本人没有任何信号/偏好/关注，走热度兜底。
    engage(b.db, old, {likes: [other.id, author.id, third.id], comments: [other.id], saves: [third.id]});
    const rec = await b.call('GET', '/api/posts?feed=rec&limit=20', null, viewer.tok);
    const texts = rec.j.posts.map(p => p.text);
    assert.ok(texts.indexOf('旧帖但很火') < texts.indexOf('新帖没人理'), '热度高的旧帖应排在前面: ' + texts.join(' | '));
    const time = await b.call('GET', '/api/posts?feed=time&limit=20', null, viewer.tok);
    const tTexts = time.j.posts.map(p => p.text);
    assert.ok(tTexts.indexOf('新帖没人理') < tTexts.indexOf('旧帖但很火'), '最新仍是纯时间倒序: ' + tTexts.join(' | '));
    // 关注作者：关注者的新帖排到前面
    await b.call('POST', '/api/follows', {userId: other.id}, viewer.tok);
    T += 60e3;
    const p3 = await postAs(b, other, '关注的人发的新帖', {category: 'life'});
    T += 60e3;
    const p4 = await postAs(b, author, '路人的新帖', {category: 'life'});
    const rec2 = await b.call('GET', '/api/posts?feed=rec&limit=20', null, viewer.tok);
    const texts2 = rec2.j.posts.map(p => p.text);
    assert.ok(texts2.indexOf('关注的人发的新帖') < texts2.indexOf('路人的新帖'), '关注作者的帖应优先: ' + texts2.join(' | '));
    void p3; void p4;
  } finally { await b.close(); }
});

// ---------- R2-9：转帖节流与快速通道 ----------
test('R2-9：默认值与超范围 400；status 回显 repostsToday', async () => {
  const b = await listen(boot());
  try {
    const g = (await b.call('GET', '/api/admin/ai/personas', null, b.adminTok)).j;
    assert.equal(g.settings.defaults.repostRate, 0.02);
    assert.equal(g.settings.defaults.repostIntervalMinutes, 60);
    assert.equal(g.settings.limits.maxRepostsPerDay, 3);
    assert.equal(g.status.pipelines.fast.repostsToday, 0);
    const bad = async (body, want) => {
      const r = await b.call('POST', '/api/admin/ai/personas/settings', body, b.adminTok);
      assert.equal(r.s, 400, JSON.stringify(body) + ' -> ' + JSON.stringify(r.j));
      assert.equal(r.j.error.code, 'BAD_SETTING');
      assert.ok(String(r.j.error.message).includes(want), JSON.stringify(r.j));
    };
    await bad({fastIntervalSeconds: 0}, '快速通道间隔请填 1 到 300 之间');
    await bad({fastIntervalSeconds: 301}, '快速通道间隔请填 1 到 300 之间');
    await bad({fastBatch: 0}, '快速通道每轮账号请填 1 到 1000 之间');
    await bad({fastBatch: 1001}, '快速通道每轮账号请填 1 到 1000 之间');
    await bad({defaults: {repostIntervalMinutes: 4}}, '转帖间隔请填 5 到 1440 之间');
    await bad({defaults: {repostIntervalMinutes: 1441}}, '转帖间隔请填 5 到 1440 之间');
    await bad({limits: {maxRepostsPerDay: 101}}, '每天转帖上限请填 0 到 100 之间');
    const ok = await b.call('POST', '/api/admin/ai/personas/settings', {defaults: {repostIntervalMinutes: 30}, limits: {maxRepostsPerDay: 5}}, b.adminTok);
    assert.equal(ok.s, 200, JSON.stringify(ok.j));
    assert.equal(ok.j.settings.defaults.repostIntervalMinutes, 30);
    assert.equal(ok.j.settings.limits.maxRepostsPerDay, 5);
  } finally { await b.close(); }
});

// ---------- R2-9：转帖上限/间隔（真跑 actFast） ----------
const RSS9 = `<?xml version="1.0"?><rss><channel><title>中新网</title>
<item><title>某地举办科技博览会 展出多款新产品</title><link>https://www.chinanews.com.cn/a/1.shtml</link><guid>g1</guid><description>博览会为期三天</description><pubDate>${new Date(T - 3600e3).toUTCString()}</pubDate></item>
</channel></rss>`;
const feedFetch9 = async () => new Response(RSS9, {status: 200, headers: {'content-type': 'application/rss+xml'}});
const llmFake9 = async () => ({role: 'assistant', content: JSON.stringify({text: '这条新闻挺有意思，大家怎么看？'})});

test('R2-9：转帖每天上限与间隔真的拦住 actFast；间隔过了又能转；改间隔不用重启', async () => {
  const b = await listen(boot());
  let P = null;
  try {
    // 确定性随机：掷骰子一律命中（转帖率 1 时必转），但每次取值不同，免得两个 AI 账号撞用户名。
    const rndSeq = [0.13, 0.47, 0.81, 0.29, 0.64, 0.92, 0.05, 0.38, 0.71, 0.56];
    let ri = 0;
    P = createAiPersonas(b.db, {now: clock, env: {AI_PERSONAS: '1'}, posts: b.srv.posts, comments: b.srv.comments, saved: b.srv.saved, postStats: b.srv.postStats,
      communities: b.srv.communities, notifications: b.srv.notifications, profile: b.srv.profile, media: b.srv.media, blockwords: b.srv.blockwords,
      hashtags: b.srv.hashtags, adminAi: b.srv.adminAi, llm: llmFake9, feedFetch: feedFetch9, random: () => rndSeq[(ri++) % rndSeq.length]});
    P.saveSettings({id: 1}, {enabled: true, targetCount: 2,
      defaults: {groupJoinPerDay: 0, groupPostPerDay: 0, repostRate: 1, likeRate: 0, favoriteRate: 0, commentRate: 0, actionIntervalMinutes: 15},
      limits: {maxRepostsPerDay: 3}});
    const r = await P.ensureCount();
    assert.equal(r.created, 2);
    const rows = () => b.db.prepare('SELECT * FROM ai_personas WHERE status=? ORDER BY user_id').all('active');
    const okReposts = (uid) => b.db.prepare("SELECT COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND kind='repost' AND ok=1").get(uid).n;
    const repostPosts = (uid) => b.db.prepare('SELECT COUNT(*) n FROM posts WHERE author_id=? AND repost_of IS NOT NULL AND deleted_at IS NULL').get(uid).n;
    const human = await b.acc('r9h');
    const [row1, row2] = rows();
    // actCand 是随机挑帖（SQL RANDOM()），已处理过的帖会被去重逻辑跳过而返回 []，所以用重试循环断言：
    // runUntilRepost 直到出现一次成功转帖；runNoRepost 多次都出现不了成功转帖。
    async function runUntilRepost(row, maxTries = 10) {
      for (let i = 0; i < maxTries; i++) {
        const a = await P.actFast(row, P.settings());
        if (a.some(x => x.kind === 'repost' && x.ok)) return a;
      }
      return null;
    }
    async function runNoRepost(row, tries = 5) {
      for (let i = 0; i < tries; i++) {
        const a = await P.actFast(row, P.settings());
        if (a.some(x => x.kind === 'repost' && x.ok)) return a;
      }
      return null;
    }
    // 对照：没转过 → 转帖成功
    await postAs(b, human, '真人帖 1');
    assert.ok(await runUntilRepost(row1), '首次应能转帖');
    assert.equal(okReposts(row1.user_id), 1);
    assert.equal(repostPosts(row1.user_id), 1);
    // 间隔：同一时刻再跑 → 拦住（repost_interval），不再产生新转帖
    await postAs(b, human, '真人帖 2');
    assert.equal(await runNoRepost(row1), null, '间隔内不应转帖');
    assert.equal(okReposts(row1.user_id), 1);
    // 间隔过了（61 分钟）→ 又能转
    T += 61 * 60e3;
    await postAs(b, human, '真人帖 3');
    assert.ok(await runUntilRepost(row1), '间隔过后应能转帖');
    assert.equal(okReposts(row1.user_id), 2);
    // 每天上限：给 2 号账号先记 3 条成功转帖 → 再跑拦住（daily_cap）
    for (let i = 0; i < 3; i++) b.db.prepare("INSERT INTO ai_persona_actions(user_id,kind,target,ref_id,ok,error,model,tokens,at) VALUES(?,'repost',?,?,1,NULL,NULL,NULL,?)").run(row2.user_id, 'post:seed' + i, null, T);
    await postAs(b, human, '真人帖 4');
    assert.equal(await runNoRepost(row2), null, '达到每天上限不应转帖');
    assert.equal(okReposts(row2.user_id), 3);
    assert.equal(repostPosts(row2.user_id), 0);
    // status 回显今日转帖量（1 号 2 条 + 2 号 3 条）
    assert.equal(P.status().pipelines.fast.repostsToday, 5, JSON.stringify(P.status().pipelines.fast));
    // 改快速间隔立即生效：start 后改设置，status 里的 intervalSeconds 马上变，定时器还在跑
    assert.equal(P.start(), true);
    P.saveSettings({id: 1}, {fastIntervalSeconds: 30});
    assert.equal(P.status().pipelines.fast.intervalSeconds, 30);
    assert.equal(P.status().pipelines.fast.running, true);
    P.stop();
  } finally {
    try { P && P.stop(); } catch {}
    await b.close();
  }
});
