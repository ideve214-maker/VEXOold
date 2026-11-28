// Bug 5 + Bug 6 回归测试：首页转帖折叠 / 时间倒序 / 资料页作者查询。
// 用内存 SQLite + 最小表结构；posts.mjs / feed-personalize.mjs 是待提交的真实文件，
// errors / internal-account / import-feed / post-category / import-sources 在本测试里是桩
// （真实仓库里存在，因 GitHub API 429 未能拉取；桩只提供测试不触及的接口）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createPosts, repostKeyOf} from '../posts.mjs';
import {createFeedPersonalize} from '../feed-personalize.mjs';

const NOW = 5000;
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec(`
    CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT, badge TEXT, status TEXT DEFAULT 'active', vip_until INTEGER);
    CREATE TABLE posts(id TEXT PRIMARY KEY, author_id INTEGER NOT NULL, text TEXT NOT NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER, client_id TEXT,
      audience TEXT, mood TEXT, location TEXT, tagged TEXT, media TEXT, category TEXT,
      repost_of TEXT, adj_reposts INTEGER NOT NULL DEFAULT 0, adj_views INTEGER NOT NULL DEFAULT 0, adj_saves INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE post_views(post_id TEXT);
    CREATE TABLE saved_items(kind TEXT, target TEXT);
    CREATE TABLE follows(follower_id INTEGER, followee_id INTEGER);
    CREATE TABLE friendships(user_lo INTEGER, user_hi INTEGER, status TEXT);
    CREATE TABLE post_hashtags(post_id TEXT);
    CREATE TABLE user_interests(user_id INTEGER PRIMARY KEY, like_json TEXT NOT NULL DEFAULT '[]', dislike_json TEXT NOT NULL DEFAULT '[]', hidden_sources_json TEXT NOT NULL DEFAULT '[]', onboarded INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
    CREATE TABLE user_hidden_posts(user_id INTEGER NOT NULL, post_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, post_id));
    CREATE TABLE feed_signals(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, post_id TEXT NOT NULL, action TEXT NOT NULL, dwell_ms INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE user_category_scores(user_id INTEGER NOT NULL, category TEXT NOT NULL, score REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, category));
  `);
  const vip = {status: () => ({active: false}), requireTextLength() {}};
  const profile = {publicOf: u => ({displayName: u.username, bio: '', gender: '', birthday: '', avatar: {kind: 'default', image: null, color: '#3A3F46', letter: (u.username || '?')[0]}, cover: null})};
  const posts = createPosts(db, {vip, profile, now: () => NOW});
  const feed = createFeedPersonalize(db, {now: () => NOW});
  return {db, posts, feed};
}
function seed(db) {
  const u = db.prepare('INSERT INTO users(id,username) VALUES(?,?)');
  u.run(1, 'alice'); u.run(2, 'bob'); u.run(3, 'carol');
  const p = db.prepare('INSERT INTO posts(id,author_id,text,created_at,updated_at,audience,repost_of) VALUES(?,?,?,?,?,?,?)');
  // 原帖 p_orig(1000)；三个转帖：p_rt1(2000)、legacy 文本 p_rt3(2500)、p_rt2(3000)；只留最新的 p_rt2。
  p.run('p_orig', 2, '原帖内容', 1000, 1000, 'public', null);
  p.run('p_rt1', 3, '', 2000, 2000, 'public', 'p_orig');
  p.run('p_rt3', 3, '🔁 转帖 @bob：摘要\nhttps://example.com/#/post/p_orig', 2500, 2500, 'public', null);
  p.run('p_rt2', 1, '', 3000, 3000, 'public', 'p_orig');
  // 第二条原帖 + 它的一个转帖；普通新帖；旧帖。
  p.run('p_orig2', 3, '第二条原帖', 3500, 3500, 'public', null);
  p.run('p_rt4', 2, '', 3600, 3600, 'public', 'p_orig2');
  p.run('p_new', 1, '最新普通帖', 4000, 4000, 'public', null);
  p.run('p_old', 2, '旧帖', 500, 500, 'public', null);
  // 仅自己可见的帖子：作者本人能看到，别人看不到（total 也要跟着变）。
  p.run('p_self', 1, '仅自己可见', 4500, 4500, 'self', null);
  return {alice: {id: 1, username: 'alice'}, bob: {id: 2, username: 'bob'}, carol: {id: 3, username: 'carol'}};
}

test('repostKeyOf：repost_of 列与旧版 🔁 文本都能还原原帖', () => {
  assert.equal(repostKeyOf({id: 'x', repost_of: 'p_orig', text: ''}), 'p_orig');
  assert.equal(repostKeyOf({id: 'x', repost_of: null, text: '🔁 转帖 @bob：摘要\nhttps://example.com/#/post/p_orig'}), 'p_orig');
  assert.equal(repostKeyOf({id: 'x', repost_of: null, text: '普通帖子'}), null);
  assert.equal(repostKeyOf({id: 'p_orig', repost_of: null, text: '🔁 转帖 @bob：x\nhttps://example.com/#/post/p_orig'}), null); // 转自己不算
});

test('Bug 5 list()：首页时间倒序，同一原帖的多次转帖只留最新一条', () => {
  const {db, posts} = setup();
  const {alice} = seed(db);
  const r = posts.list(alice, {limit: 20});
  const ids = r.posts.map(p => p.id);
  // p_self(4500，仅自己)作者本人可见，应排第一；p_rt1/p_rt3 被折叠；p_orig 本身保留。
  assert.deepEqual(ids, ['p_self', 'p_new', 'p_rt4', 'p_orig2', 'p_rt2', 'p_orig', 'p_old']);
  assert.equal(r.nextCursor, null);
  // 转帖带回原帖 id，客户端能显示「查看原帖」。
  const rt2 = r.posts.find(p => p.id === 'p_rt2');
  assert.equal(rt2.repostOf.id, 'p_orig');
  assert.equal(rt2.repostOf.deleted, false);
  // 时间倒序严格成立。
  const ats = r.posts.map(p => p.createdAt);
  assert.deepEqual(ats, [...ats].sort((a, b) => b - a));
});

test('Bug 5 list()：分页不丢不重，折叠后游标仍正确', () => {
  const {db, posts} = setup();
  const {alice} = seed(db);
  const seen = [];
  let cursor = null;
  for (let i = 0; i < 5; i++) {
    const r = posts.list(alice, {limit: 2, ...(cursor ? {cursor} : {})});
    seen.push(...r.posts.map(p => p.id));
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  assert.deepEqual(seen, ['p_self', 'p_new', 'p_rt4', 'p_orig2', 'p_rt2', 'p_orig', 'p_old']);
  assert.equal(cursor, null);
});

test('Bug 6 list(author)：资料页直接查作者，不过滤转帖，附总数', () => {
  const {db, posts} = setup();
  const {alice, bob} = seed(db);
  const r = posts.list(alice, {author: 1, limit: 50});
  assert.deepEqual(r.posts.map(p => p.id), ['p_self', 'p_new', 'p_rt2']);
  assert.equal(r.total, 3);
  // author=me 等价于自己的 id。
  const me = posts.list(alice, {author: 'me', limit: 50});
  assert.deepEqual(me.posts.map(p => p.id), ['p_self', 'p_new', 'p_rt2']);
  assert.equal(me.total, 3);
  // 别人看 alice：仅自己可见的帖子不出现，总数也不计。
  const other = posts.list(bob, {author: 1, limit: 50});
  assert.deepEqual(other.posts.map(p => p.id), ['p_new', 'p_rt2']);
  assert.equal(other.total, 2);
  // 单条兜底：不在首页缓存里的帖子也能直接取到。
  assert.equal(posts.get(bob, 'p_orig').post.id, 'p_orig');
});

test('Bug 5 recommend()：推荐流同样折叠转帖；sort=time 走纯时间倒序', () => {
  const {db, posts, feed} = setup();
  const {alice} = seed(db);
  // 无偏好：时间倒序 + 折叠。
  let r = feed.recommend(alice, {}, posts);
  assert.deepEqual(r.posts.map(p => p.id), ['p_self', 'p_new', 'p_rt4', 'p_orig2', 'p_rt2', 'p_orig', 'p_old']);
  // 有偏好（兴趣分会打乱时间顺序）：仍不出现同一原帖的多次转帖。
  // 直接写兴趣分（不经过 putInterests 的分类校验，避免依赖真实分类表）。
  db.prepare(`UPDATE posts SET category='news' WHERE id='p_old'`).run();
  db.prepare(`INSERT INTO user_category_scores(user_id,category,score,updated_at) VALUES(?,?,?,?)`)
    .run(1, 'news', 50, NOW);
  r = feed.recommend(alice, {}, posts);
  // 转帖的原帖 id 不重复（原帖本身和它的一条转帖可以各出现一次，那是两条不同的帖子）。
  const repostKeys = r.posts.filter(p => p.repostOf && !p.repostOf.deleted).map(p => p.repostOf.id);
  assert.equal(new Set(repostKeys).size, repostKeys.length, '同一原帖的转帖不应在推荐流里出现多次：' + repostKeys.join(','));
  assert.ok(!r.posts.some(p => p.id === 'p_rt1' || p.id === 'p_rt3'), '被折叠的旧转帖不应出现');
  // sort=time：跳过兴趣分，纯时间倒序 + 折叠。
  r = feed.recommend(alice, {sort: 'time'}, posts);
  assert.deepEqual(r.posts.map(p => p.id), ['p_self', 'p_new', 'p_rt4', 'p_orig2', 'p_rt2', 'p_orig', 'p_old']);
});
