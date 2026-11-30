// fix12：连接不稳定——事件循环被重查询堵住。
// 1）browseCand / actCand 先随机抽 CAND_SAMPLE 个候选 id 再查重：300 条候选帖、
//    其中 290 条已看过 / 已点赞时，仍能找到剩下 10 条里的一条（旧写法要对全部候选
//    逐条查重，冷缓存时单次约 0.6s）。
// 2）today() 覆盖索引 idx_aipa_today：查询计划走新索引，统计结果正确。
// 3）overview() 只算一次 today()，和单独调 today() 结果一致。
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
  const srv = createApp({clock, adminUsername: 'fix12_ops', adminPassword: 'Fix12Pass1',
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
  // random 固定 0.5：fast 通道里 doFollow 的 25% 概率不触发。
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
  const close = () => new Promise(r => { srv.close(r); srv.closeAllConnections?.(); });
  return {srv, P, call, human, mkAccount, close, db: srv.db, now: () => cur};
}

test('fix12：抽样候选——290/300 已看过，仍能找到剩下未看过的帖', async () => {
  const {P, human, mkAccount, close, db, now} = await boot();
  try {
    const h = await human();
    const aiId = await mkAccount();
    const insPost = db.prepare('INSERT INTO posts(id,author_id,text,created_at,updated_at) VALUES(?,?,?,?,?)');
    const ids = [];
    for (let i = 0; i < 300; i++) {
      const id = 'po_fix12_' + i;
      insPost.run(id, h.id, '候选帖第 ' + i + ' 条，内容足够长可以正常展示在列表里。', now() - 3600e3, now() - 3600e3);
      ids.push(id);
    }
    const insView = db.prepare('INSERT OR IGNORE INTO post_views(post_id,user_id,at) VALUES(?,?,?)');
    for (let i = 0; i < 290; i++) insView.run(ids[i], aiId, now());
    const unviewed = new Set(ids.slice(290).map(id => 'post:' + id));
    // 发帖排期推后，让 actOnce(kind=null) 走默认浏览分支（only=null 才用 browseCand；
    // fast 通道用 actCand + kind='fast'，不走这条查询）。
    db.prepare('UPDATE ai_personas SET next_post_at=? WHERE user_id=?').run(now() + 3600e3, aiId);
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    let found = null;
    for (let attempt = 0; attempt < 5 && !found; attempt++) {
      const acts = await P.actOnce(row, P.settings(), null);
      const b = acts.find(a => a.kind === 'browse' && a.ok);
      if (b && unviewed.has(b.target)) found = b;
    }
    assert.ok(found, '抽样应找到 10 条未看帖之一，5 次尝试都没找到');
  } finally { await close(); }
});

test('fix12：抽样候选——actCand：290/300 已点赞，手动点赞仍能找到剩下的一条', async () => {
  const {P, human, mkAccount, close, db, now} = await boot();
  try {
    const h = await human();
    const aiId = await mkAccount();
    const insPost = db.prepare('INSERT INTO posts(id,author_id,text,created_at,updated_at) VALUES(?,?,?,?,?)');
    const ids = [];
    for (let i = 0; i < 300; i++) {
      const id = 'po_fix12b_' + i;
      insPost.run(id, h.id, '候选帖第 ' + i + ' 条，内容足够长可以正常展示在列表里。', now() - 3600e3, now() - 3600e3);
      ids.push(id);
    }
    const insAct = db.prepare("INSERT OR IGNORE INTO ai_persona_actions(user_id,kind,target,ref_id,ok,error,model,tokens,at) VALUES(?,?,?,'',1,NULL,NULL,NULL,?)");
    for (let i = 0; i < 290; i++) insAct.run(aiId, 'like', 'post:' + ids[i], now());
    const unliked = new Set(ids.slice(290).map(id => 'post:' + id));
    const row = db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(aiId);
    let found = null;
    for (let attempt = 0; attempt < 5 && !found; attempt++) {
      const acts = await P.actOnce(row, P.settings(), 'like');
      const l = acts.find(a => a.kind === 'like' && a.ok);
      if (l && unliked.has(l.target)) found = l;
    }
    assert.ok(found, '抽样应找到 10 条未点赞帖之一，5 次尝试都没找到');
  } finally { await close(); }
});

test('fix12：today() 覆盖索引存在、查询计划走新索引、统计正确', async () => {
  const {P, close, db, now} = await boot();
  try {
    const idx = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_aipa_today'").get();
    assert.ok(idx, '迁移 074 应建好 idx_aipa_today');
    const dayStart = (() => { const t = now() + 8 * 3600e3; return t - (t % 86400e3) - 8 * 3600e3; })();
    const insAct = db.prepare('INSERT INTO ai_persona_actions(user_id,kind,target,ref_id,ok,error,model,tokens,at) VALUES(?,?,?,?,?,?,?,?,?)');
    insAct.run(101, 'browse', 'post:x1', '', 1, null, null, null, dayStart + 1000);
    insAct.run(101, 'browse', 'post:x2', '', 1, null, null, null, dayStart + 2000);
    insAct.run(102, 'like', 'post:x1', '', 1, null, 'glm-4-flash', 120, dayStart + 3000);
    insAct.run(102, 'comment', 'post:x1', '', 0, 'ai: busy', 'glm-4-flash', 50, dayStart + 4000);
    insAct.run(103, 'browse', 'post:old', '', 1, null, null, null, dayStart - 1000); // 昨天，不计入今天
    const plan = db.prepare('EXPLAIN QUERY PLAN SELECT kind, ok, COUNT(*) n, SUM(CASE WHEN model IS NOT NULL THEN 1 ELSE 0 END) ai, COALESCE(SUM(tokens),0) tk FROM ai_persona_actions WHERE at>=? GROUP BY kind, ok').all(dayStart);
    assert.ok(plan.some(r => String(r.detail).includes('idx_aipa_today')), 'today() 查询应走 idx_aipa_today 覆盖索引，实际计划：' + JSON.stringify(plan));
    const t = P.today();
    assert.equal(t.browse, 2);
    assert.equal(t.like, 1);
    assert.equal(t.aiCalls, 2);   // like + comment（失败也计 ai 调用）
    assert.equal(t.aiTokens, 170);
    assert.equal(t.aiFailures, 1);
  } finally { await close(); }
});

test('fix12：overview() 只算一次 today()，和单独调 today() 结果一致', async () => {
  const {P, close, db, now} = await boot();
  try {
    const dayStart = (() => { const t = now() + 8 * 3600e3; return t - (t % 86400e3) - 8 * 3600e3; })();
    db.prepare('INSERT INTO ai_persona_actions(user_id,kind,target,ref_id,ok,error,model,tokens,at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(101, 'repost', 'post:x1', '', 1, null, null, null, dayStart + 1000);
    const ov = P.overview();
    const t = P.today();
    assert.deepEqual(ov.today, t);
    assert.equal(ov.status.pipelines.fast.repostsToday, t.repost);
    assert.equal(ov.status.pipelines.fast.repostsToday, 1);
  } finally { await close(); }
});

test('fix12：CAND_SAMPLE 导出来，抽样上限是 200', async () => {
  assert.equal(CAND_SAMPLE, 200);
});
