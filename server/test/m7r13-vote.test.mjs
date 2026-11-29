// AI 投票 + 参加活动（fix11）服务端测试：不调大模型，走快速通道；
// 投票和报名共用每天上限（maxVotesPerDay），投票本身不发通知，报名静默不通知作者。
// 追加：手动强制跑评论时，找目标的 view 不记成浏览（fix11-10/11/12）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {createAiPersonas, DEFAULT_SETTINGS} from '../ai-personas.mjs';

const T0 = Date.UTC(2026, 10, 21, 4, 0, 0);   // 北京时间 12:00，不在安静时段
const RSS = `<?xml version="1.0"?><rss><channel><title>中新网</title>
<item><title>某地举办科技博览会 展出多款新产品</title><link>https://www.chinanews.com.cn/a/1.shtml?utm_source=x</link><guid>g1</guid><description>&lt;p&gt;博览会为期三天，吸引大量观众。&lt;/p&gt;</description><pubDate>${new Date(T0 - 3600e3).toUTCString()}</pubDate></item>
</channel></rss>`;
const feedFetch = async () => new Response(RSS, {status: 200, headers: {'content-type': 'application/rss+xml'}});

let seq = 0;
async function boot() {
  let cur = T0;
  const clock = () => cur;
  const llmCalls = [];
  const llm = async (messages, opts) => {
    llmCalls.push(opts);
    // 35 字、和新闻条目 / 帖子正文都没有 8 字连续重合：发帖和评论都能过照抄检查
    return {role: 'assistant', content: JSON.stringify({text: '周末去爬山了，山顶的云海特别漂亮，空气也很清新，下次还想再去一次看看日出。'})};
  };
  const srv = createApp({clock, adminUsername: 'fix11_ops', adminPassword: 'Fix11Pass1',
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
  // random 固定 0.5：fast 通道里 doFollow 的 25% 概率不触发，voteRate=1 时必投；每轮只建 1 个账号，不会撞用户名。
  const P = createAiPersonas(srv.db, {now: clock, env: {}, random: () => 0.5, posts: srv.posts, comments: srv.comments, saved: srv.saved,
    postStats: srv.postStats, communities: srv.communities, polls: srv.polls, activities: srv.activities,
    notifications: srv.notifications, profile: srv.profile, media: srv.media, blockwords: srv.blockwords,
    hashtags: srv.hashtags, adminAi: srv.adminAi, llm, feedFetch});
  const human = async (badge = true) => {
    const u = 'real' + (++seq);
    const r = await call('POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
    assert.equal(r.s, 200, JSON.stringify(r.j));
    if (badge) srv.db.prepare("UPDATE users SET badge='authorized' WHERE id=?").run(r.j.user.id);
    return {id: r.j.user.id, tok: r.j.token};
  };
  const postAs = async (h, text) => {
    const r = await call('POST', '/api/posts', {text}, h.tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    return r.j.post.id;
  };
  const postWithPoll = async (h, poll) => {
    const r = await call('POST', '/api/posts', {text: '今天天气真不错，适合出门走走，顺便问大家一个问题。', poll}, h.tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.ok(r.j.post.poll, JSON.stringify(r.j));
    return {postId: r.j.post.id, poll: r.j.post.poll};
  };
  const postWithActivity = async (h, activity) => {
    const r = await call('POST', '/api/posts', {text: '周末有个活动，欢迎大家一起来参加，名额有限先到先得。', activity}, h.tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.ok(r.j.post.activity, JSON.stringify(r.j));
    return {postId: r.j.post.id, activity: r.j.post.activity};
  };
  const mkAccounts = async (n, defaults = {}) => {
    P.saveSettings({id: 1}, {enabled: true, targetCount: n, model: '',
      defaults: {postIntervalMinutes: 120, actionIntervalMinutes: 60, likeRate: 0, favoriteRate: 0, repostRate: 0,
        commentRate: 0, voteRate: 1, maxVotesPerDay: 5, groupJoinPerDay: 0, groupPostPerDay: 0, commentIntervalMinutes: 5, ...defaults},
      limits: {aiConcurrency: 1, commentConcurrency: 3, maxCommentsPerTick: 20}});
    const r = await P.ensureCount();
    assert.equal(r.created, n, JSON.stringify(r));
    return P.listAccounts({}).accounts.map(a => a.userId);
  };
  const votesOf = (pollId) => srv.db.prepare('SELECT COUNT(*) n FROM poll_votes WHERE poll_id=?').get(pollId).n;
  const voteLogs = (ok = 1) => srv.db.prepare('SELECT * FROM ai_persona_actions WHERE kind=? AND ok=?').all('vote', ok);
  const joinLogs = (ok = 1) => srv.db.prepare('SELECT * FROM ai_persona_actions WHERE kind=? AND ok=?').all('join_activity', ok);
  const close = () => new Promise(r => { srv.close(r); srv.closeAllConnections?.(); });
  return {srv, P, call, human, postAs, postWithPoll, postWithActivity, mkAccounts, votesOf, voteLogs, joinLogs, llmCalls,
    setTime: v => { cur = v; }, advance: ms => { cur += ms; }, now: () => cur, close, db: srv.db};
}

test('fix11-0：默认值 voteRate=0.3、maxVotesPerDay=5；today() 里有 vote / join_activity 两项', async () => {
  const b = await boot();
  try {
    assert.equal(DEFAULT_SETTINGS.defaults.voteRate, 0.3);
    assert.equal(DEFAULT_SETTINGS.defaults.maxVotesPerDay, 5);
    const s = b.P.settings();
    assert.equal(s.defaults.voteRate, 0.3);
    assert.equal(s.defaults.maxVotesPerDay, 5);
    const t = b.P.today();
    assert.ok('vote' in t && 'join_activity' in t, JSON.stringify(t));
    assert.equal(t.vote, 0);
    assert.equal(t.join_activity, 0);
  } finally { await b.close(); }
});

test('fix11-1：fast 通道对任何人的公开投票投票成功，不调 LLM', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const {poll} = await b.postWithPoll(h, {question: 'Do you like VEXO?', options: ['喜欢', '不喜欢'], closesAt: b.now() + 3600e3});
    const [a] = await b.mkAccounts(1);
    const r = await b.P.tickFast({force: true});
    assert.ok(r.actions.some(x => x.kind === 'vote' && x.ok), JSON.stringify(r.actions));
    assert.equal(b.votesOf(poll.id), 1, 'poll_votes 有 1 行');
    const row = b.db.prepare('SELECT * FROM poll_votes WHERE poll_id=?').get(poll.id);
    assert.equal(row.user_id, a);
    assert.equal(b.voteLogs(1).length, 1, '动作日志 kind=vote ok=1');
    assert.equal(b.llmCalls.length, 0, '投票全程零 LLM 调用');
  } finally { await b.close(); }
});

test('fix11-2：已截止的投票不投', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const {poll} = await b.postWithPoll(h, {question: 'Do you like VEXO?', options: ['喜欢', '不喜欢'], closesAt: b.now() + 60e3});
    await b.mkAccounts(1);
    b.advance(120e3);   // 截止时间已过
    const r = await b.P.tickFast({force: true});
    assert.equal(r.actions.filter(x => x.kind === 'vote' && x.ok).length, 0, JSON.stringify(r.actions));
    assert.equal(b.votesOf(poll.id), 0);
    assert.equal(b.voteLogs(1).length, 0);
  } finally { await b.close(); }
});

test('fix11-3：已投过不重复——手动跑两轮，poll_votes 仍只有 1 行', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const {poll} = await b.postWithPoll(h, {question: 'Do you like VEXO?', options: ['喜欢', '不喜欢'], closesAt: b.now() + 3600e3});
    await b.mkAccounts(1);
    await b.P.tick({force: true, kind: 'vote', skipFeeds: true});
    assert.equal(b.votesOf(poll.id), 1);
    await b.P.tick({force: true, kind: 'vote', skipFeeds: true});
    assert.equal(b.votesOf(poll.id), 1, '第二轮没有重复投票');
    assert.equal(b.voteLogs(1).length, 1, '成功日志仍只有 1 条');
  } finally { await b.close(); }
});

test('fix11-4：maxVotesPerDay=1 时，第二个投票不投', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const p1 = await b.postWithPoll(h, {question: '喜欢猫还是狗？', options: ['猫', '狗'], closesAt: b.now() + 3600e3});
    const p2 = await b.postWithPoll(h, {question: '喜欢茶还是咖啡？', options: ['茶', '咖啡'], closesAt: b.now() + 3600e3});
    await b.mkAccounts(1, {maxVotesPerDay: 1});
    await b.P.tick({force: true, kind: 'vote', skipFeeds: true});
    await b.P.tick({force: true, kind: 'vote', skipFeeds: true});
    assert.equal(b.votesOf(p1.poll.id) + b.votesOf(p2.poll.id), 1, '两天上限 1，全天只投了 1 票');
    assert.equal(b.voteLogs(1).length, 1);
  } finally { await b.close(); }
});

test('fix11-5：voteRate=0 时 fast 通道不投票', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const {poll} = await b.postWithPoll(h, {question: 'Do you like VEXO?', options: ['喜欢', '不喜欢'], closesAt: b.now() + 3600e3});
    await b.mkAccounts(1, {voteRate: 0});
    await b.P.tickFast({force: true});
    assert.equal(b.votesOf(poll.id), 0);
    assert.equal(b.voteLogs(1).length, 0);
  } finally { await b.close(); }
});

test('fix11-6：followers 权限且未关注作者时不投、不崩', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const {poll} = await b.postWithPoll(h, {question: '只有粉丝能投的票', options: ['支持', '反对'], votePerm: 'followers', closesAt: b.now() + 3600e3});
    await b.mkAccounts(1);
    const r = await b.P.tick({force: true, kind: 'vote', skipFeeds: true});
    assert.ok(r, '手动跑一轮正常返回，没有抛错');
    assert.equal(b.votesOf(poll.id), 0, '没关注作者，投不上就跳过');
    assert.equal(b.voteLogs(1).length, 0);
  } finally { await b.close(); }
});

test('fix11-7：活动报名成功，且不给作者发通知，不调 LLM', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const {activity} = await b.postWithActivity(h, {title: '周末线下聚会', startsAt: b.now() + 3600e3, endsAt: b.now() + 7200e3, online: true, place: '线上', description: '聊聊 VEXO 的新功能'});
    const [a] = await b.mkAccounts(1);
    const r = await b.P.tickFast({force: true});
    assert.ok(r.actions.some(x => x.kind === 'join_activity' && x.ok), JSON.stringify(r.actions));
    const row = b.db.prepare('SELECT * FROM activity_signups WHERE activity_id=? AND user_id=?').get(activity.id, a);
    assert.ok(row, '报名行已写入');
    assert.equal(row.cancelled_at, null);
    assert.equal(b.joinLogs(1).length, 1, '动作日志 kind=join_activity ok=1');
    const notifs = b.db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=?').get(h.id).n;
    assert.equal(notifs, 0, '静默报名不给作者发通知');
    assert.equal(b.llmCalls.length, 0, '报名全程零 LLM 调用');
  } finally { await b.close(); }
});

test('fix11-8：活动满员不报名', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const other = await b.human(false);
    const {activity} = await b.postWithActivity(h, {title: '只有 1 个名额的活动', cap: 1, startsAt: b.now() + 3600e3, endsAt: b.now() + 7200e3, online: true, place: '线上', description: '先到先得'});
    const signup = await b.call('POST', '/api/activities/' + activity.id + '/signup', null, other.tok);
    assert.equal(signup.s, 200, JSON.stringify(signup.j));
    const [a] = await b.mkAccounts(1);
    await b.P.tickFast({force: true});
    const row = b.db.prepare('SELECT * FROM activity_signups WHERE activity_id=? AND user_id=?').get(activity.id, a);
    assert.equal(row, undefined, '满员了，AI 没报名');
    assert.equal(b.joinLogs(1).length, 0);
    assert.equal(b.db.prepare('SELECT COUNT(*) n FROM activity_signups WHERE activity_id=? AND cancelled_at IS NULL').get(activity.id).n, 1, '只有先报名的那 1 个人');
  } finally { await b.close(); }
});

test('fix11-9：设置校验——voteRate 超范围、maxVotesPerDay 超范围保存时 400 + 中文原因', async () => {
  const b = await boot();
  try {
    assert.throws(() => b.P.saveSettings({id: 1}, {defaults: {voteRate: 1.5}}),
      e => e.code === 'BAD_SETTING' && /请填/.test(e.message), 'voteRate=1.5 应报 400 中文');
    assert.throws(() => b.P.saveSettings({id: 1}, {defaults: {voteRate: -0.1}}),
      e => e.code === 'BAD_SETTING' && /请填/.test(e.message));
    assert.throws(() => b.P.saveSettings({id: 1}, {defaults: {maxVotesPerDay: 51}}),
      e => e.code === 'BAD_SETTING' && /请填/.test(e.message), 'maxVotesPerDay=51 应报 400 中文');
    assert.throws(() => b.P.saveSettings({id: 1}, {defaults: {maxVotesPerDay: -1}}),
      e => e.code === 'BAD_SETTING' && /请填/.test(e.message));
    const o = b.P.saveSettings({id: 1}, {defaults: {voteRate: 0.3, maxVotesPerDay: 5}});
    assert.equal(o.settings.defaults.voteRate, 0.3);
    assert.equal(o.settings.defaults.maxVotesPerDay, 5);
    // 账号单独频率也能改这两个值，同样校验
    const [a] = await b.mkAccounts(1);
    const upd = await b.P.updateAccount({id: 1}, a, {overrides: {voteRate: 0.5, maxVotesPerDay: 10}});
    assert.equal(upd.account.overrides.voteRate, 0.5);
    assert.equal(upd.account.overrides.maxVotesPerDay, 10);
    await assert.rejects(() => b.P.updateAccount({id: 1}, a, {overrides: {maxVotesPerDay: 51}}),
      e => e.code === 'BAD_SETTING');
  } finally { await b.close(); }
});

test('fix11-10：手动跑评论的结果里零条 browse，只有评论', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    const postId = await b.postAs(h, '今天去看了科技博览会，展出了好多新产品，现场特别热闹。');
    const [a] = await b.mkAccounts(1);
    const r = await b.P.tick({force: true, kind: 'comment', skipFeeds: true});
    assert.ok(r.actions.some(x => x.kind === 'comment' && x.ok), JSON.stringify(r.actions));
    assert.equal(r.actions.filter(x => x.kind === 'browse').length, 0, '手动跑评论的结果里不能有浏览：' + JSON.stringify(r.actions));
    // 找目标的阅读不记成浏览动作：动作日志里没有 browse，今日浏览统计也是 0
    assert.equal(b.db.prepare("SELECT COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND kind='browse'").get(a).n, 0);
    assert.equal(b.P.today().browse, 0);
    // 评论是真的写进去了
    const wrote = b.db.prepare('SELECT * FROM post_comments WHERE post_id=? AND author_id=? AND deleted_at IS NULL').get(postId, a);
    assert.ok(wrote, 'AI 评论已写入');
    // 但阅读本身还是记了（post_views），AI 确实看过这条帖子才评论
    assert.equal(b.db.prepare('SELECT COUNT(*) n FROM post_views WHERE post_id=? AND user_id=?').get(postId, a).n, 1);
  } finally { await b.close(); }
});

test('fix11-11：手动跑发帖的结果不变——只有发帖，没有浏览', async () => {
  const b = await boot();
  try {
    await b.mkAccounts(1);
    await b.P.feeds.refreshAll();
    const r = await b.P.tick({force: true, kind: 'post', skipFeeds: true});
    const post = r.actions.find(x => x.kind === 'post');
    assert.ok(post && post.ok, JSON.stringify(r.actions));
    assert.equal(r.actions.filter(x => x.kind === 'browse').length, 0, JSON.stringify(r.actions));
    assert.equal(r.actions.length, 1, '手动跑发帖只跑发帖：' + JSON.stringify(r.actions));
  } finally { await b.close(); }
});

test('fix11-12：手动跑浏览的结果不变——浏览照样记一条', async () => {
  const b = await boot();
  try {
    const h = await b.human();
    await b.postAs(h, '今天去看了科技博览会，展出了好多新产品，现场特别热闹。');
    const [a] = await b.mkAccounts(1);
    const r = await b.P.tick({force: true, kind: 'browse', skipFeeds: true});
    assert.ok(r.actions.some(x => x.kind === 'browse' && x.ok), JSON.stringify(r.actions));
    assert.equal(b.db.prepare("SELECT COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND kind='browse' AND ok=1").get(a).n, 1);
    assert.equal(b.P.today().browse, 1);
  } finally { await b.close(); }
});
