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
// - autoFill（2.1.4 R2-3 刷新模式）：按 7 天窗口重算分数取前 20 名，替换整个列表；
//   手动挑的只有仍在前 20 才保留；满员不再静默返回。list / forUser 一律按衰减后分数降序，
//   超过 7 天的帖子自动下榜（不展示）；HOT_FULL 409 只保留给手动添加路径。
import {ApiError} from './errors.mjs';

export const HOT_MAX = 20;
/** 热度分权重：转帖最能说明传播，收藏其次（特意存下来），评论其次，点赞最弱。 */
export const HOT_SCORE_WEIGHTS = Object.freeze({reposts: 3, likes: 1, favorites: 2, comments: 2});
/** 热度分半衰期：48 小时前的互动只算一半，7 天前的只剩约 1/8。 */
export const HOT_SCORE_HALF_LIFE_MS = 48 * 3600_000;
/** 自动补齐只看最近 7 天的帖子。 */
export const HOT_AUTOFILL_WINDOW_MS = 7 * 24 * 3600_000;
/** 2.1.4（R2-3c）：topScored 按 7 天窗口全量取候选再算分，不再只扫最近 200 条。
 *  HOT_AUTOFILL_SCAN 保留导出（兼容旧调用），不再用作扫描上限。 */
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
    insManual: hasSource ? db.prepare("INSERT INTO hot_posts(post_id, position, added_at, added_by_admin_id, source) VALUES(?,?,?,?, 'manual')") : null,
    del: db.prepare('DELETE FROM hot_posts WHERE post_id=?'),
    delAll: db.prepare('DELETE FROM hot_posts'),
    pos: db.prepare('UPDATE hot_posts SET position=? WHERE post_id=?'),
    post: db.prepare('SELECT * FROM posts WHERE id=?'),
    recent: db.prepare('SELECT * FROM posts WHERE deleted_at IS NULL AND created_at>=? ORDER BY created_at DESC, id DESC'),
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
  // 2.1.4（R2-3b）：按衰减后分数降序，超过 7 天的帖子自动下榜，不再按管理员手动顺序。
  function forUser(user, query = {}) {
    const limit = Math.min(Math.max(Number(query.limit) || HOT_MAX, 1), HOT_MAX);
    const scored = [];
    for (const h of q.all.all()) {
      const row = posts.byId.get(h.post_id);
      if (!row || row.deleted_at || row.admin_hidden || !posts.canSee(row, user)) continue;
      if (nowFn() - row.created_at > HOT_AUTOFILL_WINDOW_MS) continue;
      const p = posts.pub(row, user);
      if (!p) continue;
      scored.push({p, score: hotScore(countsOf(row), nowFn() - row.created_at), createdAt: row.created_at});
    }
    scored.sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);
    const out = scored.slice(0, limit).map((x, i) => { x.p.hotPosition = i + 1; return x.p; });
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
  // 2.1.4（R2-3b）：管理端列表同样按衰减后分数降序，超过 7 天的帖子自动下榜（不展示）；
  // 分数相同时按管理员手动顺序（position）排，再按新优先。HOT_FULL 只在手动添加时按有效条数判断。
  function list() {
    const items = q.all.all().map(item).filter(x => x.post && (nowFn() - x.post.createdAt) <= HOT_AUTOFILL_WINDOW_MS);
    items.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.position - b.position || b.addedAt - a.addedAt);
    return {items, max: HOT_MAX};
  }

  /** 7 天窗口内的公开帖子，按热度分从高到低排（分数相同按新优先）。
   *  2.1.4（R2-3c）：窗口内全量取候选再算分，不再只扫最近 200 条；已在榜的帖子也参与重算（刷新模式要它们）。 */
  function topScored({limit = HOT_MAX, windowMs = HOT_AUTOFILL_WINDOW_MS} = {}) {
    const lim = Math.min(Math.max(Number(limit) || 1, 1), HOT_MAX);
    const win = Number(windowMs) > 0 ? Number(windowMs) : HOT_AUTOFILL_WINDOW_MS;
    const since = nowFn() - win;
    let rows = [];
    try { rows = q.recent.all(since); } catch { rows = []; }
    const out = [];
    for (const r of rows) {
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
    // 2.1.4（R2-3b）：满员按有效条数（7 天内）算，超期自动下榜的不占位；HOT_FULL 409 只保留给手动添加。
    if (list().items.length >= HOT_MAX) throw new ApiError(409, 'HOT_FULL', '热门最多 ' + HOT_MAX + ' 条，请先移出一些', {max: HOT_MAX});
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
  // AI 自动补齐（2.1.4 R2-3a 刷新模式）：按 7 天窗口重算分数取前 20 名，替换整个列表。
  // 手动挑的只有仍在前 20 才保留（保留原 source 与 added_at）；被换掉的进 replaced[]。
  // 满员不再静默返回：满员也刷新。分数全是 0 时也补（按新优先），否则新站一条都补不出来。
  const autoFill = tx((admin, body = {}, ip = null) => {
    const cur = q.all.all();
    const top = topScored({limit: HOT_MAX});
    const topIds = new Set(top.map(c => c.postId));
    const added = top.map(c => c.postId).filter(id => !cur.some(h => h.post_id === id));
    const replaced = cur.map(h => h.post_id).filter(id => !topIds.has(id));
    const kept = new Map(cur.map(h => [h.post_id, h]));
    q.delAll.run();
    let pos = 0;
    for (const c of top) {
      const old = kept.get(c.postId);
      pos += 1;
      if (old && (old.source === 'manual' || !hasSource)) {
        // 手动挑的留下来：保留手动来源与原加入时间，只重排位置。
        if (q.insManual) q.insManual.run(c.postId, pos, old.added_at, old.added_by_admin_id);
        else q.ins.run(c.postId, pos, old.added_at, old.added_by_admin_id);
      } else if (q.insAuto) q.insAuto.run(c.postId, pos, nowFn(), admin.id);
      else q.ins.run(c.postId, pos, nowFn(), admin.id);
    }
    if (audit) audit(admin.id, 'admin.hot.autofill', 'hot_posts', ip, {adminUsername: admin.username, added, replaced});
    return {...list(), added, addedCount: added.length, replaced, replacedCount: replaced.length};
  });
  // 管理端搜索结果标注“已在热门”用
  function marks() { const m = new Map(); for (const h of q.all.all()) m.set(h.post_id, h.position); return m; }

  return {forUser, list, add, remove, order, autoFill, topScored, marks, HOT_MAX};
}
