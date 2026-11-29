// Bug 7：热门话题的热度分、分类、来源与 AI 自动补齐；Bug 8：AI 频率设置超范围直接拒绝。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {hotScore} from '../featured.mjs';

let srv, base, seq = 0, adminTok;
let t0 = Date.now();
test.before(async () => {
  srv = createApp({clock: () => t0, adminUsername: 'r7_ops', adminPassword: 'R7OpsPass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  adminTok = (await call('POST', '/api/admin/auth/login', {username: 'r7_ops', password: 'R7OpsPass1'})).j.token;
});
test.after(() => srv.close());
const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
async function acc(n) {
  const u = n + (++seq);
  const r = await call('POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
  return {tok: r.j.token, id: r.j.user.id, u};
}
async function post(a, text, extra = {}) {
  const r = await call('POST', '/api/posts', {text, ...extra}, a.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r.j.post.id;
}
// 直接写互动表（ deterministic，不依赖点赞/收藏接口的请求体格式）。
function engage(postId, {likes = [], comments = [], saves = [], reposts = []} = {}) {
  const db = srv.db;
  for (const uid of likes) db.prepare('INSERT INTO post_reactions(post_id,user_id,emoji_idx,created_at) VALUES(?,?,0,?)').run(postId, uid, t0);
  comments.forEach((uid, i) => db.prepare('INSERT INTO post_comments(id,post_id,author_id,parent_id,text,created_at,deleted_at) VALUES(?,?,?,?,?,?,NULL)').run('cm_' + postId + '_' + i, postId, uid, null, '评', t0));
  for (const uid of saves) db.prepare("INSERT INTO saved_items(user_id,kind,target,created_at) VALUES(?,'post',?,?)").run(uid, postId, t0);
  reposts.forEach((uid, i) => db.prepare('INSERT INTO posts(id,author_id,text,created_at,updated_at,repost_of) VALUES(?,?,?,?,?,?)').run('po_rt_' + postId + '_' + i, uid, '', t0, t0, postId));
}

test('热度分：转帖×3 + 点赞×1 + 收藏×2 + 评论×2，48 小时半衰期', () => {
  assert.equal(hotScore({reposts: 1, likes: 1, favorites: 1, comments: 1}, 0), 8);
  assert.equal(hotScore({reposts: 1, likes: 1, favorites: 1, comments: 1}, 48 * 3600_000), 4);
  assert.equal(hotScore({reposts: 0, likes: 0, favorites: 0, comments: 0}, 0), 0);
  assert.equal(hotScore({likes: 2}, 0), 2);
  assert.equal(hotScore({likes: 1}, 7 * 24 * 3600_000), 0.1); // 7 天 ≈ 1/8，保留 1 位小数
});

test('热门列表带分数、分类、来源；分数随时间衰减', async () => {
  const a = await acc('hsa'), b = await acc('hsb'), c = await acc('hsc');
  const hot = await post(a, '热门帖', {category: 'tech'});
  const cold = await post(a, '冷门帖', {category: 'life'});
  // hot：2 赞 + 1 评 + 1 藏 + 1 转 = 2×1 + 1×2 + 1×2 + 1×3 = 9；cold：0。
  engage(hot, {likes: [b.id, c.id], comments: [b.id], saves: [c.id], reposts: [b.id]});
  await call('POST', '/api/admin/hot-posts', {postId: hot}, adminTok);
  await call('POST', '/api/admin/hot-posts', {postId: cold}, adminTok);
  let list = (await call('GET', '/api/admin/hot-posts', null, adminTok)).j;
  const hi = list.items.find(x => x.postId === hot);
  assert.equal(hi.score, 9, JSON.stringify(hi));
  assert.deepEqual(hi.counts, {reposts: 1, likes: 2, favorites: 1, comments: 1});
  assert.equal(hi.category, 'tech');
  assert.equal(hi.source, 'manual');
  assert.equal(list.items.find(x => x.postId === cold).score, 0);
  assert.equal(list.items.find(x => x.postId === cold).category, 'life');

  t0 += 48 * 3600_000; // 48 小时后分数减半
  list = (await call('GET', '/api/admin/hot-posts', null, adminTok)).j;
  assert.equal(list.items.find(x => x.postId === hot).score, 4.5);
  t0 -= 48 * 3600_000;
});

test('AI 自动补齐（2.1.4 刷新模式）：重算前 20 替换整个列表，手动挑的在前 20 才保留；不补非公开的', async () => {
  const a = await acc('hfa'), b = await acc('hfb'), c = await acc('hfc');
  const manual = await post(a, '手动挑的');
  const top = await post(b, '最热的', {category: 'news'});
  const mid = await post(b, '中等的', {category: 'game'});
  const priv = await post(a, '只给自己', {audience: 'self'});
  engage(top, {likes: [a.id, b.id, c.id], comments: [a.id, b.id], saves: [c.id]}); // 3 + 4 + 2 = 9
  engage(mid, {likes: [a.id]}); // 1
  engage(priv, {likes: [a.id, b.id, c.id], comments: [a.id, b.id, c.id]}); // 分数高但是非公开，不能补

  await call('POST', '/api/admin/hot-posts', {postId: manual}, adminTok);
  const before = (await call('GET', '/api/admin/hot-posts', null, adminTok)).j;
  const manualPos = before.items.find(x => x.postId === manual).position;

  const res = await call('POST', '/api/admin/hot-posts/auto-fill', {}, adminTok);
  assert.equal(res.s, 200, JSON.stringify(res.j));
  assert.equal(res.j.addedCount, 2, JSON.stringify(res.j));
  assert.deepEqual(res.j.added, [top, mid]);
  assert.deepEqual(res.j.replaced, []);
  const after = res.j.items;
  // 刷新模式：手动挑的还在前 20 所以保留（source 仍是 manual），但位置按分数重排，不再是原来的手动顺序。
  assert.equal(after.find(x => x.postId === manual).source, 'manual');
  assert.notEqual(after.find(x => x.postId === manual).position, manualPos, '刷新后位置按分数重排');
  assert.equal(after.find(x => x.postId === top).source, 'auto');
  assert.equal(after.find(x => x.postId === mid).source, 'auto');
  assert.ok(after.findIndex(x => x.postId === top) < after.findIndex(x => x.postId === mid), '分数高的排前面');
  assert.equal(after.some(x => x.postId === priv), false, '非公开的不补');
  assert.equal(after.find(x => x.postId === top).category, 'news');

  // 再补一次：没有变化，补 0 条，换 0 条，列表不变。
  const again = await call('POST', '/api/admin/hot-posts/auto-fill', {}, adminTok);
  assert.equal(again.j.addedCount, 0);
  assert.deepEqual(again.j.replaced, []);
  assert.deepEqual(again.j.items.map(x => x.postId), after.map(x => x.postId));

  // 普通用户不能调自动补齐。
  assert.equal((await call('POST', '/api/admin/hot-posts/auto-fill', {}, a.tok)).s, 403);
});

test('热门标签 trending 也带分数和分类', async () => {
  const a = await acc('hta2'), b = await acc('htb2');
  const p1 = await post(a, '今天去了 #上海 看展', {category: 'life'});
  await post(a, '还是 #上海 好', {category: 'life'});
  engage(p1, {likes: [b.id], comments: [b.id]}); // 1 + 2 = 3
  const tr = await call('GET', '/api/hashtags/trending', null, a.tok);
  assert.equal(tr.s, 200, JSON.stringify(tr.j));
  const sh = tr.j.tags.find(t => t.name === '上海');
  assert.ok(sh, JSON.stringify(tr.j));
  assert.equal(sh.uses, 2);
  assert.equal(sh.score, 3);
  assert.equal(sh.category, 'life');
});

test('Bug 8：AI 频率设置超范围直接 400 + 中文原因；在范围内的能保存', async () => {
  const bad = async (body, want) => {
    const r = await call('POST', '/api/admin/ai/personas/settings', body, adminTok);
    assert.equal(r.s, 400, JSON.stringify(body) + ' -> ' + JSON.stringify(r.j));
    assert.equal(r.j.error.code, 'BAD_SETTING');
    assert.ok(String(r.j.error.message).includes(want), JSON.stringify(r.j));
  };
  await bad({defaults: {postIntervalMinutes: 999999999}}, '发帖间隔请填 5 到 120 之间');
  await bad({defaults: {postIntervalMinutes: 480}}, '发帖间隔请填 5 到 120 之间');
  await bad({defaults: {postIntervalMinutes: 4}}, '发帖间隔请填 5 到 120 之间');
  await bad({defaults: {actionIntervalMinutes: 0}}, '动作间隔请填 1 到 60 之间');
  await bad({defaults: {actionIntervalMinutes: 61}}, '动作间隔请填 1 到 60 之间');
  await bad({defaults: {likeRate: 1.5}}, '点赞概率请填 0% 到 100% 之间');
  await bad({limits: {maxActionsPerTick: 51}}, '每轮动作请填 1 到 50 之间');
  await bad({limits: {maxActionsPerTick: 100000}}, '每轮动作请填 1 到 50 之间');
  await bad({limits: {aiConcurrency: 5}}, 'AI 并发请填 1 到 2 之间');
  await bad({limits: {maxAiCommentsPerPost: 6}}, '每帖 AI 评论请填 0 到 5 之间');
  await bad({activeHours: {quietStart: 25}}, '安静开始时间请填 0 到 23 之间');

  const ok = await call('POST', '/api/admin/ai/personas/settings', {
    defaults: {postIntervalMinutes: 60, actionIntervalMinutes: 20, likeRate: 0.35},
    limits: {maxActionsPerTick: 30, aiConcurrency: 1, maxAiCommentsPerPost: 3},
  }, adminTok);
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  assert.equal(ok.j.settings.defaults.postIntervalMinutes, 60);
  assert.equal(ok.j.settings.defaults.actionIntervalMinutes, 20);
  assert.equal(ok.j.settings.limits.maxActionsPerTick, 30);
  // 没改的项保持原值。
  assert.equal(ok.j.settings.defaults.favoriteRate, 0.08);
});
