// r7 热门话题：管理员在管理端挑选帖子并排序；用户端“热门话题”栏按这个顺序显示。
// 用户端：GET /api/hot-posts
// 管理端：GET/POST /api/admin/hot-posts、POST /api/admin/hot-posts/:postId/delete、POST /api/admin/hot-posts/order
//         POST /api/admin/hot-posts/auto-fill（Bug 7：AI 自动补齐，见下）
// 接口约定见 /workspace/r7-api-contract.md（与 A 的管理端草案对齐）。
//
// Bug 7（2.1.3）：热门以前只有“管理员手动挑的顺序”——没有分数、没有分类，
// 管理端只能凭感觉挑。现每条热门帖子都带：
// - score：热度分 = 转帖×3 + 点赞×1 + 收藏×2 + 评论×2，再按 48 小时半衰期衰减
//   （counts 取自现有 post_reactions / saved_items / post_comments / 转帖数，
//    再加管理员调整量 adj_*；不另外建表、不调 AI）；
// - category：帖子自带的主题分类（tech/game/crypto/finance/news/life/other）；
// - source：'manual'（管理员手动挑）/ 'auto'（AI 自动补齐，迁移 069 的 hot_posts.source 列）。
// - autoFill：只填满空位，按分数从高到低补；手动挑的原地不动、不删除、不重排。
import {ApiError} from './errors.mjs';

export const HOT_MAX = 20;
/** 热度分权重：转帖最能说明传播，收藏其次（特意存下来），评论其次，点赞最弱。 */
export const HOT_SCORE_WEIGHTS = Object.freeze({reposts: 3, likes: 1, favorites: 2, comments: 2});
/** 热度分半衰期：48 小时前的互动只算一半，7 天前的只剩约 1/8。 */
export const HOT_SCORE_HALF_LIFE_MS = 48 * 3600_000;
/** 自动补齐只看最近 7 天的帖子。 */
export const HOT_AUTOFILL_WINDOW_MS = 7 * 24 * 3600_000;
/** 自动补齐一次最多扫多少条候选（按时间倒序取，避免全表扫）。 */
export const HOT_AUTOFILL_SCAN = 200;

/** 热度分（纯函数，可单测）：raw 按权重求和，再按帖龄衰减，保留 1 位小数。 */
export function hotScore(counts = {}, ageMs = 0) {
  const c = counts || {};
  const raw = HOT_SCORE_WEIGHTS.reposts * (c.reposts || 0)
    + HOT_SCORE_WEIGHTS.likes * (c.likes || 0)
    + HOT_SCORE_WEIGHTS.favorites * (c.favorites || 0)
    + HOT_SCORE_WEIGHTS.comments * (c.comments || 0);
  const age = Math.max(0, Number(ageMs) || 0);
  const decay = Math.pow(0.5, age / HOT_SCORE_HALF_LIFE_MS);
  return Math.round(raw * decay * 10) / 10;
}

export function createFeatured(db, {now, posts, pubPost, audit} = {}) {
  const nowFn = now || Date.now;
  const hasSource = (() => { try { db.prepare('SELECT source FROM hot_posts LIMIT 1').get(); return true; } catch { return false; } })();
  const hasRepost = (() => { try { db.prepare('SELECT repost_of FROM posts LIMIT 1').get(); return true; } catch { return false; } })();
  const q = {
    all: db.prepare('SELECT * FROM hot_posts ORDER BY position ASC, added_at ASC'),
    one: db.prepare('SELECT * FROM hot_posts WHERE post_id=?'),
    count: db.prepare('SELECT COUNT(*) n FROM hot_posts'),
    maxPos: db.prepare('SELECT COALESCE(MAX(position), 0) m FROM hot_posts'),
    ins: db.prepare('INSERT INTO hot_posts(post_id, position, added_at, added_by_admin_id) VALUES(?,?,?,?)'),
    insAuto: hasSource ? db.prepare("INSERT INTO hot_posts(post_id, position, added_at, added_by_admin_id, source) VALUES(?,?,?,?, 'auto')") : null,
    del: db.prepare('DELETE FROM hot_posts WHERE post_id=?'),
    pos: db.prepare('UPDATE hot_posts SET position=? WHERE post_id=?'),
    post: db.prepare('SELECT * FROM posts WHERE id=?'),
    recent: db.prepare('SELECT * FROM posts WHERE deleted_at IS NULL AND created_at>=? ORDER BY created_at DESC, id DESC LIMIT ?'),
  };
  // 互动计数：表缺失（旧库）时返回 0，不让热门列表整个打不开。
  const cnt = {};
  for (const [k, sql] of [
    ['likes', 'SELECT COUNT(*) n FROM post_reactions WHERE post_id=?'],
    ['favorites', "SELECT COUNT(*) n FROM saved_items WHERE kind='post' AND target=?"],
    ['comments', 'SELECT COUNT(*) n FROM post_comments WHERE post_id=? AND deleted_at IS NULL'],
    ['reposts', 'SELECT COUNT(*) n FROM posts WHERE repost_of=? AND deleted_at IS NULL'],
  ]) {
    try { cnt[k] = hasRepost || k !== 'reposts' ? db.prepare(sql) : null; } catch { cnt[k] = null; }
  }
  const n = (stmt, id) => { try { return Number((stmt && stmt.get(id) || {}).n) || 0; } catch { return 0; } };
  const tx = fn => (...a) => { db.exec('BEGIN'); try { const r = fn(...a); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const pid = v => String(v == null ? '' : v).trim();
  const writeOrder = ids => ids.forEach((id, i) => q.pos.run(i + 1, id));
  const renumber = () => writeOrder(q.all.all().map(h => h.post_id));

  /** 一条帖子的互动数：真实计数 + 管理员调整量（adj_*，没有的库按 0 算）。 */
  function countsOf(r) {
    return {
      reposts: Math.max(0, n(cnt.reposts, r.id) + (Number(r.adj_reposts) || 0)),
      likes: Math.max(0, n(cnt.likes, r.id) + (Number(r.adj_likes) || 0)),
      favorites: Math.max(0, n(cnt.favorites, r.id) + (Number(r.adj_saves) || 0)),
      comments: n(cnt.comments, r.id),
    };
  }

  // ---------- 用户端 ----------
  // 结构与 GET /api/posts 相同；已删除/被隐藏/看不到的跳过；不翻页。
  function forUser(user, query = {}) {
    const limit = Math.min(Math.max(Number(query.limit) || HOT_MAX, 1), HOT_MAX);
    const out = [];
    for (const h of q.all.all()) {
      if (out.length >= limit) break;
      const row = posts.byId.get(h.post_id);
      if (!row || row.deleted_at || row.admin_hidden || !posts.canSee(row, user)) continue;
      const p = posts.pub(row, user);
      if (!p) continue;
      p.hotPosition = out.length + 1;
      out.push(p);
    }
    return {posts: out, nextCursor: null, picked: q.count.get().n};
  }

  // ---------- 管理端 ----------
  function item(h) {
    const r = q.post.get(h.post_id);
    const counts = r ? countsOf(r) : {reposts: 0, likes: 0, favorites: 0, comments: 0};
    return {
      postId: h.post_id,
      position: h.position,
      addedAt: h.added_at,
      addedAtUtc: new Date(h.added_at).toISOString(),
      addedByAdminId: h.added_by_admin_id || null,
      // 旧库没有 source 列时一律算手动挑的（自动补齐本来就写不进去）。
      source: (h.source === 'auto' || h.source === 'ai') ? h.source : 'manual',
      category: r ? (r.category || null) : null,
      score: r ? hotScore(counts, nowFn() - r.created_at) : null,
      counts,
      available: !!(r && !r.deleted_at && !r.admin_hidden && (r.audience || 'public') === 'public'),
      post: r ? pubPost(r) : null,
    };
  }
  function list() { return {items: q.all.all().map(item), max: HOT_MAX}; }

  /** 未进热门的公开帖子，按热度分从高到低排（分数相同按新优先）。 */
  function topScored({limit = HOT_MAX, windowMs = HOT_AUTOFILL_WINDOW_MS} = {}) {
    const lim = Math.min(Math.max(Number(limit) || 1, 1), HOT_MAX);
    const win = Number(windowMs) > 0 ? Number(windowMs) : HOT_AUTOFILL_WINDOW_MS;
    const since = nowFn() - win;
    const hotIds = new Set(q.all.all().map(h => h.post_id));
    let rows = [];
    try { rows = q.recent.all(since, HOT_AUTOFILL_SCAN); } catch { rows = []; }
    const out = [];
    for (const r of rows) {
      if (hotIds.has(r.id)) continue;
      if (r.admin_hidden || (r.audience || 'public') !== 'public') continue;
      // 纯转帖（没写一句话）本身没有内容，不占热门位；带评语的引用转帖正常参选。
      if (r.repost_of && !(r.text || '').trim()) continue;
      const counts = countsOf(r);
      out.push({postId: r.id, score: hotScore(counts, nowFn() - r.created_at), counts, category: r.category || null, createdAt: r.created_at});
    }
    out.sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);
    return out.slice(0, lim);
  }

  const add = tx((admin, body = {}, ip = null) => {
    const id = pid(body.postId != null ? body.postId : body.post_id);
    if (!id) throw new ApiError(400, 'BAD_POST_ID', '请选择帖子');
    const r = q.post.get(id);
    if (!r) throw new ApiError(404, 'NOT_FOUND', '动态不存在');
    if (q.one.get(id)) return {...list(), already: true};
    if (r.deleted_at || r.admin_hidden) throw new ApiError(409, 'POST_REMOVED', '这条动态已被删除，不能设为热门');
    if ((r.audience || 'public') !== 'public') throw new ApiError(409, 'POST_NOT_PUBLIC', '只有公开的动态才能设为热门');
    if (q.count.get().n >= HOT_MAX) throw new ApiError(409, 'HOT_FULL', '热门最多 ' + HOT_MAX + ' 条，请先移出一些', {max: HOT_MAX});
    q.ins.run(id, q.maxPos.get().m + 1, nowFn(), admin.id);
    const pos = Number(body.position);
    const ids = q.all.all().map(h => h.post_id).filter(x => x !== id);
    if (Number.isInteger(pos) && pos >= 1 && pos <= ids.length) ids.splice(pos - 1, 0, id); else ids.push(id);
    writeOrder(ids);
    if (audit) audit(admin.id, 'admin.hot.add', 'post:' + id, ip, {adminUsername: admin.username});
    return {...list(), already: false};
  });
  const remove = tx((admin, id, ip = null) => {
    id = pid(id);
    if (!q.one.get(id)) return {...list(), already: true};
    q.del.run(id);
    renumber();
    if (audit) audit(admin.id, 'admin.hot.remove', 'post:' + id, ip, {adminUsername: admin.username});
    return {...list(), already: false};
  });
  const order = tx((admin, body = {}, ip = null) => {
    const raw = body.postIds;
    if (!Array.isArray(raw)) throw new ApiError(400, 'BAD_ORDER', '顺序数据不正确');
    const want = raw.map(pid);
    if (want.some(x => !x) || new Set(want).size !== want.length) throw new ApiError(400, 'BAD_ORDER', '顺序数据不正确');
    const cur = q.all.all().map(h => h.post_id);
    if (want.length !== cur.length || !want.every(x => cur.includes(x)))
      throw new ApiError(409, 'ORDER_CONFLICT', '热门列表已被其他人修改，请刷新后再排', {items: list().items});
    writeOrder(want);
    if (audit) audit(admin.id, 'admin.hot.reorder', 'hot_posts', ip, {adminUsername: admin.username, postIds: want});
    return list();
  });
  // AI 自动补齐：只填满空位。手动挑的原地不动、不删除、不重排；新补的排在最后。
  // 分数全是 0 时也补（按新优先），否则新站一条都补不出来；分数只决定顺序，不决定资格。
  const autoFill = tx((admin, body = {}, ip = null) => {
    const free = HOT_MAX - q.count.get().n;
    if (free <= 0) return {...list(), added: [], addedCount: 0};
    const cands = topScored({limit: free});
    const added = [];
    let pos = q.maxPos.get().m;
    for (const c of cands) {
      const r = q.post.get(c.postId);
      if (!r || r.deleted_at || r.admin_hidden || (r.audience || 'public') !== 'public') continue;
      if (q.one.get(c.postId)) continue;
      if (q.insAuto) q.insAuto.run(c.postId, pos + 1, nowFn(), admin.id);
      else q.ins.run(c.postId, pos + 1, nowFn(), admin.id);
      pos += 1;
      added.push(c.postId);
    }
    if (audit) audit(admin.id, 'admin.hot.autofill', 'hot_posts', ip, {adminUsername: admin.username, added});
    return {...list(), added, addedCount: added.length};
  });
  // 管理端搜索结果标注“已在热门”用
  function marks() { const m = new Map(); for (const h of q.all.all()) m.set(h.post_id, h.position); return m; }

  return {forUser, list, add, remove, order, autoFill, topScored, marks, HOT_MAX};
}
