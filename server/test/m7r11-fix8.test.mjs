// M7R11-fix8 向慕斯报问题（管理端报问题入口，异步对话）：
// 上报 + 列表筛选 + 详情回复串（管理员追问 + 慕斯 SQL 回复）+ 状态流转。
// 只记录，不自动修、不自动部署。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let srv, base, adminTok;
test.before(async () => {
  srv = createApp({adminUsername: 'ops_fix8', adminPassword: 'OpsFix8Pass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  const login = await call('POST', '/api/admin/auth/login', {username: 'ops_fix8', password: 'OpsFix8Pass1'});
  adminTok = login.j.token;
});
test.after(() => srv.close());
const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function mkReport(title, module = '管理端') {
  const r = await call('POST', '/api/admin/muse-reports', {title, description: '问题描述：' + title, module, steps: '1. 打开管理端\n2. 复现'}, adminTok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r.j.report;
}

test('迁移 071 已应用；未登录全部 401', async () => {
  const mig = srv.db.prepare("SELECT name FROM schema_migrations WHERE name='071_muse_reports.sql'").get();
  assert.ok(mig, '071_muse_reports.sql 未应用');
  assert.ok(srv.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='muse_reports'").get());
  assert.ok(srv.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='muse_report_replies'").get());
  assert.equal((await call('POST', '/api/admin/muse-reports', {title: 'x', description: 'y'})).s, 401);
  assert.equal((await call('GET', '/api/admin/muse-reports')).s, 401);
  assert.equal((await call('GET', '/api/admin/muse-reports/mr_nope')).s, 401);
  assert.equal((await call('POST', '/api/admin/muse-reports/mr_nope/replies', {content: 'x'})).s, 401);
  assert.equal((await call('POST', '/api/admin/muse-reports/mr_nope/status', {status: 'done'})).s, 401);
});

test('字段校验 400；带密钥内容 400 SECRET_LIKE；正常上报成功', async () => {
  assert.equal((await call('POST', '/api/admin/muse-reports', {description: '只有描述'}, adminTok)).s, 400);
  assert.equal((await call('POST', '/api/admin/muse-reports', {title: '只有标题'}, adminTok)).s, 400);
  const longTitle = await call('POST', '/api/admin/muse-reports', {title: '标'.repeat(101), description: '描述'}, adminTok);
  assert.equal(longTitle.s, 400);
  assert.equal(longTitle.j.error.code, 'BAD_TITLE');
  const longModule = await call('POST', '/api/admin/muse-reports', {title: 't', description: 'd', module: '模'.repeat(41)}, adminTok);
  assert.equal(longModule.s, 400);
  assert.equal(longModule.j.error.code, 'BAD_MODULE');
  // 正常描述里提“密码”不触发；带 key = 值才拦。
  const secret = await call('POST', '/api/admin/muse-reports', {title: '登录失败', description: '我的 api_key = sk-abcdefghij1234567890，帮忙看看'}, adminTok);
  assert.equal(secret.s, 400, JSON.stringify(secret.j));
  assert.equal(secret.j.error.code, 'SECRET_LIKE');
  const ok = await call('POST', '/api/admin/muse-reports', {title: '首页转帖太多', description: '密码登录失败，首页全是转帖', module: '用户端', steps: '打开首页'}, adminTok);
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  assert.ok(String(ok.j.report.id).startsWith('mr_'));
  assert.equal(ok.j.report.status, 'new');
  assert.equal(ok.j.report.queueStatus, 'open');
  assert.equal(ok.j.report.adminUsername, 'ops_fix8');
  assert.equal(ok.j.report.replyCount, 0);
});

test('列表按时间倒序；状态筛选；游标分页', async () => {
  const a = await mkReport('问题 A');
  await sleep(10);
  const b = await mkReport('问题 B');
  await sleep(10);
  const c = await mkReport('问题 C');
  const all = await call('GET', '/api/admin/muse-reports?limit=50', null, adminTok);
  assert.equal(all.s, 200);
  const ids = all.j.reports.map((r) => r.id);
  assert.ok(ids.indexOf(c.id) < ids.indexOf(b.id) && ids.indexOf(b.id) < ids.indexOf(a.id), '不是时间倒序: ' + ids.join(','));
  // 分页：limit=2 拿前两条，再用 nextCursor 拿剩下的。
  const p1 = await call('GET', '/api/admin/muse-reports?limit=2', null, adminTok);
  assert.equal(p1.j.reports.length, 2);
  assert.ok(p1.j.nextCursor != null);
  const p2 = await call('GET', '/api/admin/muse-reports?limit=2&cursor=' + p1.j.nextCursor, null, adminTok);
  assert.ok(p2.j.reports.length >= 1);
  assert.ok(!p2.j.reports.some((r) => p1.j.reports.some((x) => x.id === r.id)), '分页重复');
  // 状态筛选：把 B 标已处理。
  const done = await call('POST', '/api/admin/muse-reports/' + b.id + '/status', {status: 'done'}, adminTok);
  assert.equal(done.s, 200);
  assert.equal(done.j.report.status, 'done');
  assert.equal(done.j.report.queueStatus, 'done');
  const onlyDone = await call('GET', '/api/admin/muse-reports?status=done&limit=50', null, adminTok);
  assert.equal(onlyDone.j.reports.length, 1);
  assert.equal(onlyDone.j.reports[0].id, b.id);
  const open = await call('GET', '/api/admin/muse-reports?status=open&limit=50', null, adminTok);
  assert.ok(!open.j.reports.some((r) => r.id === b.id));
  assert.ok(open.j.reports.some((r) => r.id === a.id));
  const onlyNew = await call('GET', '/api/admin/muse-reports?status=new&limit=50', null, adminTok);
  assert.ok(onlyNew.j.reports.every((r) => r.status === 'new'));
  // 非法状态值 400；不存在 404。
  assert.equal((await call('POST', '/api/admin/muse-reports/' + a.id + '/status', {status: 'weird'}, adminTok)).s, 400);
  assert.equal((await call('POST', '/api/admin/muse-reports/mr_nope/status', {status: 'done'}, adminTok)).s, 404);
  assert.equal((await call('GET', '/api/admin/muse-reports/mr_nope', null, adminTok)).s, 404);
});

test('回复串：管理员追问 + 慕斯 SQL 回复都在详情里；追问校验', async () => {
  const r = await mkReport('五子棋开始按钮没反应');
  const id = r.id;
  const empty = await call('POST', '/api/admin/muse-reports/' + id + '/replies', {content: '   '}, adminTok);
  assert.equal(empty.s, 400);
  const secret = await call('POST', '/api/admin/muse-reports/' + id + '/replies', {content: '我的 password = hunter2abc'}, adminTok);
  assert.equal(secret.s, 400);
  assert.equal(secret.j.error.code, 'SECRET_LIKE');
  assert.equal((await call('POST', '/api/admin/muse-reports/mr_nope/replies', {content: 'x'}, adminTok)).s, 404);
  const q = await call('POST', '/api/admin/muse-reports/' + id + '/replies', {content: '补充：点开始没反应，页面没报错'}, adminTok);
  assert.equal(q.s, 200, JSON.stringify(q.j));
  assert.equal(q.j.report.replies.length, 1);
  assert.equal(q.j.report.replies[0].author, 'user');
  assert.equal(q.j.report.replies[0].authorLabel, '管理员');
  // 慕斯的回复直接写库（Muse 读问题、写回复就是这么做的，见 server/muse-reports.mjs 顶部注释）。
  srv.db.prepare('INSERT INTO muse_report_replies(report_id,author,content,created_at) VALUES(?,?,?,?)')
    .run(id, 'muse', '收到，正在看五子棋的开始按钮。', Date.now());
  const detail = await call('GET', '/api/admin/muse-reports/' + id, null, adminTok);
  assert.equal(detail.s, 200);
  assert.equal(detail.j.report.replyCount, 2);
  assert.equal(detail.j.report.replies.length, 2);
  assert.equal(detail.j.report.replies[0].author, 'user');
  assert.equal(detail.j.report.replies[1].author, 'muse');
  assert.equal(detail.j.report.replies[1].authorLabel, '慕斯');
  assert.equal(detail.j.report.replies[1].content, '收到，正在看五子棋的开始按钮。');
  // 再把状态标为处理中，详情里状态同步。
  const read = await call('POST', '/api/admin/muse-reports/' + id + '/status', {status: 'read'}, adminTok);
  assert.equal(read.j.report.status, 'read');
  assert.equal(read.j.report.queueStatus, 'open');
});
