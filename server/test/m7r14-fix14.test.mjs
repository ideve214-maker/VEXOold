// fix14：候选帖随机抽样改成 rowid 探针（替代 ORDER BY RANDOM() 全表扫）。
// 1）有帖子时能找到帖子浏览；2）无帖子时不报错、返回 no_posts；
// 3）只有 AI 作者的帖子时找不到候选、不报错；4）真人发的帖子优先被挑中；
// 5）探针查询走 rowid 索引（EXPLAIN 无 SCAN、无临时排序），而旧写法要全量排序。
// fix14b：外层查重改懒查（逐个候选点查是否看过/做过，不在 SQL 里对 200 个候选逐个 NOT EXISTS）。
// 6）290/300 已看过，懒查仍能找到剩下的一条；7）全部看过，返回 no_posts；
// 8）外层排序查询的计划不碰 post_views / ai_persona_actions。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {createAiPersonas, CAND_SAMPLE} from '../ai-personas.mjs';

const T0 = Date.UTC(2026, 10, 21, 4, 0, 0);   // 北京时间 12:00，不在安静时段
const RSS = `<?xml version="1.0"?><rss><channel><title>中新网</title>
<item><title>某地举办科技博览会 展出多款新产品</title><link>https://www.chinanews.com.cn/a/1.shtml?utm_source=x</link><guid>g1</guid><description>&lt;p&gt;博览会为期三天，吸引大量观众。&lt;/p&gt;</description><pubDate>${new Date(T0 - 3600e3).toUTCString()}</pubDate></item>
</channel></rss>`;
const feedFetch = async () => new Response(RSS, {status: 200, headers: {'content-type': 'application/rss+xml'}});

let seq = 0;
async function boot() {
  let cur = T0;
  const clock = () => cur;
  const llm = async () => ({role: 'assistant', content: JSON.stringify({text: '周末去爬山了，山顶的云海特别漂亮，空气也很清新，下次还想再去一次看看日出。'})});
  const srv = createApp({clock, adminUsername: 'fix14_ops', adminPassword: 'Fix14Pass1',
    aiEnv: {AI_API_KEY: 'zhipu-env-key-NOT-REAL-6789'},
    aiFetch: async () => { throw new Error('offline'); },
    adminAiOpts: {fetchImpl: async () => { throw new Error('offline'); }},
    importAuto: false, scheduleAuto: false});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const call = async (m, p, body, tok) => {
    const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
    let j = null; try { j = await r.json(); } catch {}
    return {s: r.status, j};
  };
  // random 固定 0.5：抽样必须不受它影响（探针用 Math.random()，见 ai-personas.mjs 注释）。
  const P = createAiPersonas(srv.db, {now: clock, env: {}, random: () => 0.5, posts: srv.posts, comments: srv.comments, saved: srv.saved,
    postStats: srv.postStats, communities: srv.communities, polls: srv.polls, activities: srv.activities,
    notifications: srv.notifications, profile: srv.profile, media: srv.media, blockwords: srv.blockwords,
    hashtags: srv.hashtags, adminAi: srv.adminAi, llm, feedFetch});
  const human = async () => {
    const u = 'real' + (++seq);
    const r = await call('POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
    assert.equal(r.s, 200, JSON.stringify(r.j));
    return {id: r.j.user.id, tok: r.j.token};
  };
  const mkAccount = async () => {
    P.saveSettings({id: 1}, {enabled: true, targetCount: 1, model: '',
      defaults: {postIntervalMinutes: 120, actionIntervalMinutes: 60, likeRate: 0, favoriteRate: 0, repostRate: 0,
        commentRate: 0, replyToUsersRate: 0, voteRate: 0, maxVotesPerDay: 0, groupJoinPerDay: 0, groupPostPerDay: 0, commentIntervalMinutes: 5},
      limits: {aiConcurrency: 1, commentConcurrency: 3, maxCommentsPerTick: 20}});
    const r = await P.ensureCount();
    assert.equal(r.created, 1, JSON.stringify(r));
    return P.listAccounts({}).accounts[0].userId;
  };
  const mkPost = (db, authorId, id, now) => db.prepare('INSERT INTO posts(id,author_id,text,created_at,updated_at) VALUES(?,?,?,?,?)')
    .run(id, authorId, '候选帖 ' + id + '，内容足够长可以正常展示在列表里。', now - 3600e3, now - 3600e3);
  // 发帖排期推后，让 actOnce(kind=null) 走默认浏览分支。
  const deferPost = (db, aiId, now) => db.prepare('UPDATE ai_personas SET next_post_at=? WHERE user_id=?').run(now + 3600e3, aiId);
  const close = () => new Promise(r => { srv.close(r); srv.closeAllConnections?.(); });
  return {srv, P, call, human, mkAccount, mkPost, deferPost, close, db: srv.db, now: () => cur};
}

test('fix14：有帖子时探针抽样能找到帖子浏览', async () => {
  const {P, human, mkAccount, mkPost, deferPost, close, db, now} = await boot();
  try {
    const h = await human();
    const aiId = await mkAccount();
    for (let i = 0; i < 10; i++) mkPost(db, h.id, 'po_fix14_a_' + i, now());
    deferPost(db, aiId, now());
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    const acts = await P.actOnce(row, P.settings(), null);
    const b = acts.find(a => a.kind === 'browse' && a.ok);
    assert.ok(b, '10 条真人帖应能浏览到一条，实际：' + JSON.stringify(acts));
    assert.ok(b.target.startsWith('post:po_fix14_a_'), b.target);
  } finally { await close(); }
});

test('fix14：无帖子时不报错，返回 no_posts', async () => {
  const {P, mkAccount, deferPost, close, db, now} = await boot();
  try {
    const aiId = await mkAccount();
    deferPost(db, aiId, now());
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    const acts = await P.actOnce(row, P.settings(), null);
    assert.equal(acts.length, 1, JSON.stringify(acts));
    assert.equal(acts[0].kind, 'browse');
    assert.equal(acts[0].ok, false);
    assert.equal(acts[0].reason, 'no_posts');
  } finally { await close(); }
});

test('fix14：只有 AI 作者帖子时找不到候选，不报错', async () => {
  const {P, mkAccount, mkPost, deferPost, close, db, now} = await boot();
  try {
    const aiId = await mkAccount();
    for (let i = 0; i < 5; i++) mkPost(db, aiId, 'po_fix14_c_' + i, now());
    deferPost(db, aiId, now());
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    const acts = await P.actOnce(row, P.settings(), null);
    assert.equal(acts.length, 1, JSON.stringify(acts));
    assert.equal(acts[0].kind, 'browse');
    assert.equal(acts[0].ok, false);
    assert.equal(acts[0].reason, 'no_posts');
    // 指定动作（actCand 路径）同样不报错、返回空。
    const likes = await P.actOnce(row, P.settings(), 'like');
    assert.deepEqual(likes, []);
  } finally { await close(); }
});

test('fix14：真人发的帖子优先被挑中', async () => {
  const {P, human, mkAccount, mkPost, deferPost, close, db, now} = await boot();
  try {
    const h = await human();
    const aiId = await mkAccount();
    for (let i = 0; i < 3; i++) mkPost(db, h.id, 'po_fix14_human_' + i, now());
    for (let i = 0; i < 3; i++) mkPost(db, aiId, 'po_fix14_ai_' + i, now());
    deferPost(db, aiId, now());
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    // 只有 6 条帖，抽样必含全部；外层真人优先排序应挑真人那条。
    const acts = await P.actOnce(row, P.settings(), null);
    const b = acts.find(a => a.kind === 'browse' && a.ok);
    assert.ok(b, '应浏览到帖，实际：' + JSON.stringify(acts));
    assert.ok(b.target.startsWith('post:po_fix14_human_'), '应挑真人发的帖，实际：' + b.target);
  } finally { await close(); }
});

test('fix14：探针查询走 rowid 索引、不全表扫；旧写法要全量排序', async () => {
  const {close, db, now} = await boot();
  try {
    const since = now() - 48 * 3600e3;
    // 探针 SQL 与模块里的 probeWindow 一致：只有 rowid 条件，过滤在 JS 里判——
    // 带上 deleted_at / created_at 后优化器会改走 idx_posts_feed 全窗口扫描。
    const probePlan = db.prepare(`EXPLAIN QUERY PLAN SELECT rowid, id, deleted_at, admin_hidden, audience, created_at, author_id FROM posts WHERE rowid>=? ORDER BY rowid LIMIT 16`).all(1);
    const probeText = probePlan.map(r => String(r.detail)).join(' | ');
    assert.ok(probeText.includes('INTEGER PRIMARY KEY'), '探针应走 rowid 索引，实际计划：' + probeText);
    assert.ok(!probeText.includes('SCAN'), '探针不应全表扫，实际计划：' + probeText);
    assert.ok(!probeText.includes('TEMP B-TREE'), '探针不应临时排序，实际计划：' + probeText);
    const oldPlan = db.prepare(`EXPLAIN QUERY PLAN SELECT id FROM posts
      WHERE deleted_at IS NULL AND COALESCE(admin_hidden,0)=0 AND COALESCE(audience,'public')='public'
        AND created_at>=? AND author_id<>?
      ORDER BY RANDOM() LIMIT ${CAND_SAMPLE}`).all(since, 999999);
    const oldText = oldPlan.map(r => String(r.detail)).join(' | ');
    assert.ok(oldText.includes('TEMP B-TREE'), '旧写法应全量排序（对照组），实际计划：' + oldText);
  } finally { await close(); }
});

test('fix14b：290/300 已看过，懒查仍能找到剩下的一条', async () => {
  const {P, human, mkAccount, mkPost, deferPost, close, db, now} = await boot();
  try {
    const h = await human();
    const aiId = await mkAccount();
    const ids = [];
    for (let i = 0; i < 300; i++) { const id = 'po_fix14b_seen_' + i; mkPost(db, h.id, id, now()); ids.push(id); }
    // 前 290 条标记为已看过，只剩后 10 条。
    const mark = db.prepare('INSERT INTO post_views(post_id,user_id,at) VALUES(?,?,?)');
    for (let i = 0; i < 290; i++) mark.run(ids[i], aiId, now());
    deferPost(db, aiId, now());
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    // 抽样含未看过帖的概率约 99.9%/次；最多试 5 次（同 fix12 测试）。
    let found = null;
    for (let a = 0; a < 5 && !found; a++) {
      const acts = await P.actOnce(row, P.settings(), null);
      found = acts.find(x => x.kind === 'browse' && x.ok);
    }
    assert.ok(found, '290/300 已看过，5 次内应找到剩下的一条');
    assert.ok(found.target.startsWith('post:po_fix14b_seen_29'), '应挑剩下 10 条之一，实际：' + found.target);
  } finally { await close(); }
});

test('fix14b：全部看过，懒查走完抽样返回 no_posts', async () => {
  const {P, human, mkAccount, mkPost, deferPost, close, db, now} = await boot();
  try {
    const h = await human();
    const aiId = await mkAccount();
    const mark = db.prepare('INSERT INTO post_views(post_id,user_id,at) VALUES(?,?,?)');
    for (let i = 0; i < 300; i++) { const id = 'po_fix14b_all_' + i; mkPost(db, h.id, id, now()); mark.run(id, aiId, now()); }
    deferPost(db, aiId, now());
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    const acts = await P.actOnce(row, P.settings(), null);
    assert.equal(acts.length, 1, JSON.stringify(acts));
    assert.equal(acts[0].kind, 'browse');
    assert.equal(acts[0].ok, false);
    assert.equal(acts[0].reason, 'no_posts');
  } finally { await close(); }
});

test('fix14b：外层排序查询不碰 post_views / ai_persona_actions（查重改懒查）', async () => {
  const {close, db} = await boot();
  try {
    const ids = Array.from({length: 200}, (_, i) => 'po_fix14b_plan_' + i);
    const ph = ids.map(() => '?').join(',');
    const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT p.id FROM posts p
      WHERE p.id IN (${ph})
      ORDER BY (p.author_id IN (SELECT user_id FROM ai_personas)) ASC, RANDOM()`).all(...ids);
    const text = plan.map(r => String(r.detail)).join(' | ');
    assert.ok(!text.includes('post_views'), '外层不应再查 post_views，实际计划：' + text);
    assert.ok(!text.includes('ai_persona_actions'), '外层不应再查 ai_persona_actions，实际计划：' + text);
  } finally { await close(); }
});

test('fix14c：覆盖 kind 的 didOnce 走 idx_aipa_once 点查，不走 idx_aipa_target 范围扫', async () => {
  const {close, db} = await boot();
  try {
    // 补上 kind IN (...) 后优化器能证出部分索引前提，走 (user_id, kind, target) 点查。
    const covered = db.prepare(`EXPLAIN QUERY PLAN SELECT 1 FROM ai_persona_actions
      WHERE user_id=? AND kind=? AND target=? AND ok=1
      AND kind IN ('browse','like','favorite','repost','join_group')`).all(1, 'like', 'post:x');
    const coveredText = covered.map(r => String(r.detail)).join(' | ');
    assert.ok(coveredText.includes('idx_aipa_once'), '覆盖 kind 应走 idx_aipa_once 点查，实际计划：' + coveredText);
    assert.ok(coveredText.includes('user_id=? AND kind=? AND target=?'), '应是三字段点查，实际计划：' + coveredText);
    assert.ok(!coveredText.includes('idx_aipa_target'), '覆盖 kind 不应走 idx_aipa_target，实际计划：' + coveredText);
    // 非覆盖 kind（comment 不在部分索引里）仍走原来的 didOnce（idx_aipa_target），
    // 不能对它用 didOnceCovered，否则查不到已做过的动作。
    const other = db.prepare(`EXPLAIN QUERY PLAN SELECT 1 FROM ai_persona_actions
      WHERE user_id=? AND kind=? AND target=? AND ok=1`).all(1, 'comment', 'post:x');
    const otherText = other.map(r => String(r.detail)).join(' | ');
    assert.ok(otherText.includes('idx_aipa_target'), '非覆盖 kind 应仍走 idx_aipa_target，实际计划：' + otherText);
  } finally { await close(); }
});

test('fix14c：已点过赞的帖不再重复点赞（didOnceCovered 命中）', async () => {
  const {P, human, mkAccount, mkPost, deferPost, close, db, now} = await boot();
  try {
    const h = await human();
    const aiId = await mkAccount();
    mkPost(db, h.id, 'po_fix14c_like_0', now());
    deferPost(db, aiId, now());
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    const first = await P.actOnce(row, P.settings(), 'like');
    const like = first.find(a => a.kind === 'like' && a.ok);
    assert.ok(like, '第一次应点赞成功，实际：' + JSON.stringify(first));
    assert.equal(like.target, 'post:po_fix14c_like_0', JSON.stringify(like));
    const logged = db.prepare("SELECT COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND kind='like' AND target=? AND ok=1").get(aiId, 'post:po_fix14c_like_0');
    assert.equal(logged.n, 1, '点赞应记一条日志，实际：' + JSON.stringify(logged));
    // 第二次同一动作：候选已被 didOnceCovered 命中，返回空，不重复点赞。
    const second = await P.actOnce(row, P.settings(), 'like');
    assert.deepEqual(second, [], '已点过赞应返回空，实际：' + JSON.stringify(second));
    const logged2 = db.prepare("SELECT COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND kind='like' AND target=? AND ok=1").get(aiId, 'post:po_fix14c_like_0');
    assert.equal(logged2.n, 1, '不应重复记赞，实际：' + JSON.stringify(logged2));
  } finally { await close(); }
});
