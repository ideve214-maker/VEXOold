// 评论/回复单独排期（2.1.4 R2-11）服务端测试：评论走自己的间隔/并发/专用接口，发帖继续按发帖间隔限速。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {createAiPersonas, DEFAULT_SETTINGS} from '../ai-personas.mjs';

let T = Date.UTC(2026, 10, 21, 4, 0, 0);   // 北京时间 12:00，不在安静时段
const clock = () => T;
const RSS = `<?xml version="1.0"?><rss><channel><title>中新网</title>
<item><title>某地举办科技博览会 展出多款新产品</title><link>https://www.chinanews.com.cn/a/1.shtml?utm_source=x</link><guid>g1</guid><description>&lt;p&gt;博览会为期三天，吸引大量观众。&lt;/p&gt;</description><pubDate>${new Date(T - 3600e3).toUTCString()}</pubDate></item>
<item><title>第二条新闻标题</title><link>https://www.chinanews.com.cn/a/2.shtml</link><guid>g2</guid><description>第二条摘要内容</description><pubDate>${new Date(T - 7200e3).toUTCString()}</pubDate></item>
</channel></rss>`;
const feedFetch = async () => new Response(RSS, {status: 200, headers: {'content-type': 'application/rss+xml'}});

const llmCalls = [];
const providerCalls = [];
let commentAssigned = true;
const COMMENT_TEXT = '逛了一圈下来，最打动我的是那些不起眼的小摊位，老板讲起自己的产品眼睛都在发光。';
const llm = async (messages, opts) => {
  llmCalls.push({messages, opts});
  return {role: 'assistant', content: JSON.stringify({text: COMMENT_TEXT})};
};
const fakeProviders = {
  resolveProvider: (purpose) => {
    providerCalls.push(purpose);
    if (purpose === 'bot_comment' && commentAssigned) return {id: 'prov-comment', model: 'glm-4-flash-250414'};
    if (purpose === 'posting') return {id: 'prov-posting', model: 'glm-4.7-flash'};
    return {id: 'env', model: 'glm-4.7-flash'};
  },
};

let seq = 0;
async function boot() {
  llmCalls.length = 0;
  providerCalls.length = 0;
  const srv = createApp({clock, adminUsername: 'fix6_ops', adminPassword: 'Fix6Pass1',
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
  const P = createAiPersonas(srv.db, {now: clock, env: {}, posts: srv.posts, comments: srv.comments, saved: srv.saved, postStats: srv.postStats,
    communities: srv.communities, notifications: srv.notifications, profile: srv.profile, media: srv.media, blockwords: srv.blockwords,
    hashtags: srv.hashtags, adminAi: srv.adminAi, providers: fakeProviders, llm, feedFetch});
  const human = async () => {
    const u = 'real' + (++seq);
    const r = await call('POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
    assert.equal(r.s, 200, JSON.stringify(r.j));
    return {id: r.j.user.id, tok: r.j.token};
  };
  const postAs = async (h, text) => {
    const r = await call('POST', '/api/posts', {text}, h.tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    return r.j.post.id;
  };
  const row = (uid) => srv.db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(uid);
  const setTimes = (uid, {nextAt, nextPostAt, nextCommentAt}) => {
    srv.db.prepare('UPDATE ai_personas SET next_at=?, next_post_at=?, next_comment_at=? WHERE user_id=?')
      .run(nextAt, nextPostAt, nextCommentAt, uid);
  };
  const mkAccounts = async (n) => {
    P.saveSettings({id: 1}, {enabled: true, targetCount: n, model: '',
      defaults: {postIntervalMinutes: 120, actionIntervalMinutes: 60, commentIntervalMinutes: 5},
      limits: {aiConcurrency: 1, commentConcurrency: 3, maxCommentsPerTick: 20}});
    const r = await P.ensureCount();
    assert.equal(r.created, n, JSON.stringify(r));
    return P.listAccounts({}).accounts.map(a => a.userId);
  };
  const close = () => new Promise(r => { srv.close(r); srv.closeAllConnections?.(); });
  return {srv, P, call, human, postAs, row, setTimes, mkAccounts, close, db: srv.db};
}

test('R2-11a：迁移 070 建了 next_comment_at 列；默认评论间隔 5 分钟、评论并发 3、每轮 20 条', async () => {
  const b = await boot();
  try {
    assert.ok(b.db.prepare("SELECT name FROM schema_migrations WHERE name='070_comment_cadence.sql'").get(), '迁移已登记');
    const sql = b.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_personas'").get().sql;
    assert.match(sql, /next_comment_at/);
    assert.equal(DEFAULT_SETTINGS.defaults.commentIntervalMinutes, 5);
    assert.equal(DEFAULT_SETTINGS.limits.commentConcurrency, 3);
    assert.equal(DEFAULT_SETTINGS.limits.maxCommentsPerTick, 20);
    const s = b.P.settings();
    assert.equal(s.defaults.commentIntervalMinutes, 5);
    assert.equal(s.limits.commentConcurrency, 3);
    assert.equal(s.limits.maxCommentsPerTick, 20);
  } finally { await b.close(); }
});

test('R2-11b：评论走自己的间隔——动作间隔 60 分钟还没到，评论照样跑；发帖不动；两个时钟互不影响', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const postId = await b.postAs(h, '今天去看了科技博览会，展出了好多新产品，现场特别热闹。');
    const [a, c] = await b.mkAccounts(2);
    // A：主时钟（动作间隔）和发帖时钟都没到，只有评论时钟到了；B：三个时钟都没到（对照）
    b.setTimes(a, {nextAt: T + 60 * 60e3, nextPostAt: T + 120 * 60e3, nextCommentAt: 0});
    b.setTimes(c, {nextAt: T + 60 * 60e3, nextPostAt: T + 120 * 60e3, nextCommentAt: T + 60 * 60e3});
    const r = await b.P.tick({skipFeeds: true});
    const comments = r.actions.filter(x => x.kind === 'comment' && x.ok);
    assert.equal(comments.length, 1, JSON.stringify(r.actions));
    assert.equal(comments[0].userId, a);
    assert.equal(r.actions.filter(x => x.kind === 'post').length, 0, '评论轮不触发发帖');
    assert.equal(r.commentRan, 1);
    // 评论是真的写进去了
    const wrote = b.db.prepare('SELECT * FROM post_comments WHERE post_id=? AND author_id=? AND deleted_at IS NULL').get(postId, a);
    assert.ok(wrote, 'AI 评论已写入');
    assert.equal(wrote.text, COMMENT_TEXT);
    // 时钟：评论时钟往后推了一个评论间隔（5 分钟 ±50%）；主时钟和发帖时钟原地不动
    const ra = b.row(a);
    assert.ok(ra.next_comment_at >= T + 150e3 && ra.next_comment_at <= T + 450e3, 'next_comment_at=' + ra.next_comment_at);
    assert.equal(ra.next_at, T + 60 * 60e3, '评论不推迟主时钟');
    assert.equal(ra.next_post_at, T + 120 * 60e3, '评论不推迟发帖时钟');
    const rc = b.row(c);
    assert.equal(rc.next_comment_at, T + 60 * 60e3, '没到时间的账号不动');
    // 这次评论调了 LLM，且 purpose 是 bot_comment
    assert.ok(llmCalls.some(x => x.opts && x.opts.purpose === 'bot_comment'), JSON.stringify(llmCalls.map(x => x.opts)));
  } finally { await b.close(); }
});

test('R2-11c：评论走 bot_comment 专用接口的模型；没人管时回落到通用接口，但 purpose 还是 bot_comment', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const p1 = await b.postAs(h, '今天去看了科技博览会，展出了好多新产品，现场特别热闹。');
    const h2 = await b.human();   // 另一位真人：24 小时内不给同一作者连评两条，第二条评论要换作者
    const p2 = await b.postAs(h2, '周末去爬山了，山顶的云海特别漂亮，下次还想再去一次。');
    const [a] = await b.mkAccounts(1);
    commentAssigned = true;
    b.setTimes(a, {nextAt: T + 60 * 60e3, nextPostAt: T + 120 * 60e3, nextCommentAt: 0});
    llmCalls.length = 0; providerCalls.length = 0;
    await b.P.tick({skipFeeds: true});
    assert.ok(providerCalls.includes('bot_comment'), '先找 bot_comment 接口');
    const call1 = llmCalls.find(x => x.opts && x.opts.purpose === 'bot_comment');
    assert.ok(call1, '评论调了 LLM');
    assert.equal(call1.opts.model, 'glm-4-flash-250414', '用评论专用接口的模型');
    // 换一篇帖子再跑一次：这次没人管 bot_comment，回落到通用接口
    commentAssigned = false;
    b.setTimes(a, {nextAt: T + 60 * 60e3, nextPostAt: T + 120 * 60e3, nextCommentAt: 0});
    llmCalls.length = 0; providerCalls.length = 0;
    await b.P.tick({skipFeeds: true});
    const call2 = llmCalls.find(x => x.opts && x.opts.purpose === 'bot_comment');
    assert.ok(call2, '没人管时评论照样跑');
    assert.equal(call2.opts.model, 'glm-4.7-flash', '回落到通用接口的模型');
    assert.ok(b.db.prepare('SELECT * FROM post_comments WHERE post_id=? AND author_id=? AND deleted_at IS NULL').get(p2, a), '第二条评论写在另一篇帖子上');
    assert.ok(b.db.prepare('SELECT * FROM post_comments WHERE post_id=? AND author_id=? AND deleted_at IS NULL').get(p1, a), '第一条评论还在');
    commentAssigned = true;
  } finally { await b.close(); }
});

test('R2-11d：发帖仍按发帖间隔走主时钟——发帖到了就发帖，评论没到就不评论', async () => {
  const b = await boot();
  try {
    const [a] = await b.mkAccounts(1);
    // 发帖到了（但没有可用的来源条目，发帖会报 no_items），评论没到
    b.setTimes(a, {nextAt: 0, nextPostAt: 0, nextCommentAt: T + 60 * 60e3});
    const r = await b.P.tick({skipFeeds: true});
    assert.ok(r.actions.some(x => x.kind === 'post'), '发帖按自己的时钟触发：' + JSON.stringify(r.actions));
    assert.equal(r.actions.filter(x => x.kind === 'comment' || x.kind === 'reply').length, 0, '评论没到就不评论');
    assert.equal(r.commentRan, 0);
    assert.equal(b.row(a).next_comment_at, T + 60 * 60e3, '评论时钟不动');
  } finally { await b.close(); }
});

test('R2-11e：每轮评论上限——3 个账号都到了，每轮最多 1 条，剩下的下次再跑', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    await b.postAs(h, '今天去看了科技博览会，展出了好多新产品，现场特别热闹。');
    await b.postAs(h, '周末去爬山了，山顶的云海特别漂亮，下次还想再去一次。');
    await b.postAs(h, '新开了一家面馆，牛肉面特别香，推荐大家去试试。');
    const ids = await b.mkAccounts(3);
    b.P.saveSettings({id: 1}, {limits: {maxCommentsPerTick: 1}});
    for (const id of ids) b.setTimes(id, {nextAt: T + 60 * 60e3, nextPostAt: T + 120 * 60e3, nextCommentAt: 0});
    const r = await b.P.tick({skipFeeds: true});
    assert.equal(r.actions.filter(x => (x.kind === 'comment' || x.kind === 'reply') && x.ok).length, 1, JSON.stringify(r.actions));
    assert.equal(r.commentRan, 1);
    const advanced = ids.filter(id => b.row(id).next_comment_at > 0);
    assert.equal(advanced.length, 1, '只有跑到的那个账号推了评论时钟');
    const waiting = ids.filter(id => b.row(id).next_comment_at === 0);
    assert.equal(waiting.length, 2, '没跑到的下次还排在前面');
  } finally { await b.close(); }
});

test('R2-11f：回复真人优先——有人在我帖子下评论，评论轮先回他，而不是去评别人的帖子', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const otherPost = await b.postAs(h, '今天去看了科技博览会，展出了好多新产品，现场特别热闹。');
    const [a] = await b.mkAccounts(1);
    // AI 账号自己的一条帖子 + 真人在下面的评论（直接写库，和旧测试的 engage 一个写法）
    b.db.prepare('INSERT INTO posts(id,author_id,text,created_at,updated_at,repost_of) VALUES(?,?,?,?,?,NULL)')
      .run('po_ai1', a, '我今天试了一下新买的耳机，音质比想象中好很多。', T, T);
    b.db.prepare('INSERT INTO post_comments(id,post_id,author_id,parent_id,text,created_at,deleted_at) VALUES(?,?,?,?,?,?,NULL)')
      .run('cm_h1', 'po_ai1', h.id, null, '什么牌子的耳机？求推荐！', T);
    b.setTimes(a, {nextAt: T + 60 * 60e3, nextPostAt: T + 120 * 60e3, nextCommentAt: 0});
    const r = await b.P.tick({skipFeeds: true});
    const replies = r.actions.filter(x => x.kind === 'reply' && x.ok);
    assert.equal(replies.length, 1, JSON.stringify(r.actions));
    assert.equal(replies[0].userId, a);
    const wrote = b.db.prepare('SELECT * FROM post_comments WHERE parent_id=? AND author_id=? AND deleted_at IS NULL').get('cm_h1', a);
    assert.ok(wrote, '回复写在真人评论下面');
    assert.equal(b.db.prepare('SELECT * FROM post_comments WHERE post_id=? AND author_id=? AND deleted_at IS NULL').get(otherPost, a), undefined, '先回真人，不去评别人的帖子');
    assert.equal(b.row(a).replied_until, T, '回完推进 replied_until，下次回更新的');
  } finally { await b.close(); }
});

test('R2-11g：设置校验——评论间隔/并发/每轮上限超出范围直接 400；账号单独频率也能改评论间隔', async () => {
  const b = await boot();
  try {
    assert.throws(() => b.P.saveSettings({id: 1}, {defaults: {commentIntervalMinutes: 0}}), e => e.code === 'BAD_SETTING');
    assert.throws(() => b.P.saveSettings({id: 1}, {defaults: {commentIntervalMinutes: 61}}), e => e.code === 'BAD_SETTING');
    assert.throws(() => b.P.saveSettings({id: 1}, {limits: {commentConcurrency: 0}}), e => e.code === 'BAD_SETTING');
    assert.throws(() => b.P.saveSettings({id: 1}, {limits: {commentConcurrency: 11}}), e => e.code === 'BAD_SETTING');
    assert.throws(() => b.P.saveSettings({id: 1}, {limits: {maxCommentsPerTick: 0}}), e => e.code === 'BAD_SETTING');
    assert.throws(() => b.P.saveSettings({id: 1}, {limits: {maxCommentsPerTick: 101}}), e => e.code === 'BAD_SETTING');
    const o = b.P.saveSettings({id: 1}, {defaults: {commentIntervalMinutes: 10}, limits: {commentConcurrency: 5, maxCommentsPerTick: 50}});
    assert.equal(o.settings.defaults.commentIntervalMinutes, 10);
    assert.equal(o.settings.limits.commentConcurrency, 5);
    assert.equal(o.settings.limits.maxCommentsPerTick, 50);
    // 账号单独频率（updateAccount 是异步的）
    const [a] = await b.mkAccounts(1);
    const upd = await b.P.updateAccount({id: 1}, a, {overrides: {commentIntervalMinutes: 3}});
    assert.equal(upd.account.overrides.commentIntervalMinutes, 3);
    await assert.rejects(() => b.P.updateAccount({id: 1}, a, {overrides: {commentIntervalMinutes: 0}}), e => e.code === 'BAD_SETTING');
  } finally { await b.close(); }
});
