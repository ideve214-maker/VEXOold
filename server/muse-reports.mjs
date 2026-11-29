// 向慕斯报问题：管理端上报 + 异步对话串。只记录，不自动修、不自动部署。
// 状态：new（新上报）/ read（已读）/ done（已处理）。
// Muse（慕斯）不走 HTTP 接口，直接连服务器数据库读写（Muse 有服务器 SSH）：
//
// 读新问题：
//   SELECT * FROM muse_reports WHERE status='new' ORDER BY created_at DESC;
// 读某条问题的全部回复（含管理员的新追问）：
//   SELECT * FROM muse_report_replies WHERE report_id='mr_...' ORDER BY created_at ASC, id ASC;
// 读全部未读的管理员追问（Muse 来查的时候看有没有新追问）：
//   SELECT r.* FROM muse_report_replies r JOIN muse_reports m ON m.id=r.report_id
//    WHERE r.author='user' ORDER BY r.created_at DESC LIMIT 50;
// 写一条慕斯的回复：
//   INSERT INTO muse_report_replies(report_id, author, content, created_at)
//   VALUES('mr_...', 'muse', '回复内容', <毫秒时间戳，JS 的 Date.now()>);
// 标记已读 / 已处理（updated_at 也一起更新）：
//   UPDATE muse_reports SET status='read', updated_at=<毫秒时间戳> WHERE id='mr_...';
//   UPDATE muse_reports SET status='done', updated_at=<毫秒时间戳> WHERE id='mr_...';
//
// 注意：这不是即时聊天。慕斯的回复是来查的时候才写进去的，管理端不要做
// “正在输入…”之类的假实时效果；管理员下次打开问题详情就能看到新回复。
import {randomBytes} from 'node:crypto';
import {ApiError} from './errors.mjs';

export const MUSE_REPORT_STATUSES = ['new', 'read', 'done'];
const STATUSES = new Set(MUSE_REPORT_STATUSES);
const TITLE_MAX = 100, DESCRIPTION_MAX = 5000, STEPS_MAX = 5000, MODULE_MAX = 40, REPLY_MAX = 5000;

// 明显像密钥 / 密码的内容：拒绝入库（管理端提交前也有同样提示）。
// 只拦高置信度的模式，避免误伤正常的问题描述：比如只写“密码登录失败”不会触发，
// 因为模式要求 key / secret / password 这类词后面跟 : 或 = 再加值。
export const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9]{16,}/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /(api[_-]?key|apikey|secret|password|passwd|pwd|private[_-]?key|access[_-]?token)\s*[:=]\s*['"]?\S{6,}/i,
];
export function looksLikeSecret(text) {
  const s = String(text || '');
  return SECRET_PATTERNS.some((re) => re.test(s));
}
function assertNoSecret(text) {
  if (looksLikeSecret(text)) throw new ApiError(400, 'SECRET_LIKE', '内容里可能有密码或密钥，请删掉再提交');
}
function checkLen(s, max, code, msg) {
  if ([...s].length > max) throw new ApiError(400, code, msg);
}

export function createMuseReports(db, {now} = {}) {
  const nowFn = now || Date.now;
  const ins = db.prepare(`INSERT INTO muse_reports(id,admin_id,admin_username,title,description,module,steps,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,'new',?,?)`);
  const insReply = db.prepare('INSERT INTO muse_report_replies(report_id,author,content,created_at) VALUES(?,?,?,?)');
  const byId = db.prepare('SELECT * FROM muse_reports WHERE id=?');
  const repliesBy = db.prepare('SELECT * FROM muse_report_replies WHERE report_id=? ORDER BY created_at ASC, id ASC');
  const countReplies = db.prepare('SELECT COUNT(*) AS n, MAX(created_at) AS lastAt FROM muse_report_replies WHERE report_id=?');
  const touch = db.prepare('UPDATE muse_reports SET updated_at=? WHERE id=?');
  const updStatus = db.prepare('UPDATE muse_reports SET status=?, updated_at=? WHERE id=?');

  function pub(row, {replies} = {}) {
    if (!row) return null;
    const c = countReplies.get(row.id);
    const out = {
      id: row.id,
      title: row.title,
      description: row.description,
      module: row.module || '',
      steps: row.steps || '',
      status: row.status,
      queueStatus: row.status === 'done' ? 'done' : 'open',
      adminId: row.admin_id,
      adminUsername: row.admin_username || '',
      replyCount: Number(c?.n || 0),
      lastReplyAt: c?.lastAt != null ? Number(c.lastAt) : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    if (replies) {
      out.replies = replies.map((r) => ({
        id: r.id,
        author: r.author,
        authorLabel: r.author === 'muse' ? '慕斯' : '管理员',
        content: r.content,
        createdAt: r.created_at,
      }));
    }
    return out;
  }

  function submit(admin, body = {}) {
    const title = String(body.title || '').trim();
    if (!title) throw new ApiError(400, 'BAD_TITLE', '请填写问题标题');
    checkLen(title, TITLE_MAX, 'BAD_TITLE', '标题过长（最多 100 字）');
    const description = String(body.description || '').trim();
    if (!description) throw new ApiError(400, 'BAD_DESCRIPTION', '请填写问题描述');
    checkLen(description, DESCRIPTION_MAX, 'BAD_DESCRIPTION', '描述过长（最多 5000 字）');
    const module = String(body.module || '').trim();
    checkLen(module, MODULE_MAX, 'BAD_MODULE', '模块名过长');
    const steps = String(body.steps || '').trim();
    checkLen(steps, STEPS_MAX, 'BAD_STEPS', '复现步骤过长（最多 5000 字）');
    assertNoSecret(title + '\n' + description + '\n' + steps);
    const id = 'mr_' + randomBytes(12).toString('base64url');
    const at = nowFn();
    ins.run(id, admin && admin.id != null ? Number(admin.id) : 0, admin && admin.username ? String(admin.username) : '', title, description, module, steps, at, at);
    return {report: pub(byId.get(id))};
  }

  function list(q = {}) {
    const status = q.status ? String(q.status) : '';
    const limit = Math.min(Math.max(Number(q.limit) || 20, 1), 50);
    const cursor = q.cursor != null && q.cursor !== '' ? Number(q.cursor) : null;
    const where = [];
    const args = [];
    if (status === 'open') where.push("status IN ('new','read')");
    else if (status === 'done') where.push("status='done'");
    else if (status && STATUSES.has(status)) { where.push('status=?'); args.push(status); }
    if (cursor != null && Number.isFinite(cursor)) { where.push('created_at<?'); args.push(cursor); }
    const sql = 'SELECT * FROM muse_reports' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY created_at DESC, id DESC LIMIT ?';
    const rows = db.prepare(sql).all(...args, limit + 1);
    const more = rows.length > limit;
    const slice = more ? rows.slice(0, limit) : rows;
    const nextCursor = more ? slice[slice.length - 1].created_at : null;
    return {reports: slice.map((r) => pub(r)), nextCursor};
  }

  function get(id) {
    const row = byId.get(String(id));
    if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到该问题');
    return {report: pub(row, {replies: repliesBy.all(row.id)})};
  }

  function reply(admin, id, body = {}) {
    const row = byId.get(String(id));
    if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到该问题');
    const content = String(body.content || '').trim();
    if (!content) throw new ApiError(400, 'BAD_REPLY', '请填写追问内容');
    checkLen(content, REPLY_MAX, 'BAD_REPLY', '追问过长（最多 5000 字）');
    assertNoSecret(content);
    const at = nowFn();
    insReply.run(row.id, 'user', content, at);
    touch.run(at, row.id);
    return get(row.id);
  }

  function setStatus(admin, id, body = {}) {
    const row = byId.get(String(id));
    if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到该问题');
    const status = String(body.status || '').trim();
    if (!STATUSES.has(status)) throw new ApiError(400, 'BAD_STATUS', '状态不正确');
    updStatus.run(status, nowFn(), row.id);
    return {report: pub(byId.get(row.id))};
  }

  return {submit, list, get, reply, setStatus, pub, looksLikeSecret};
}
