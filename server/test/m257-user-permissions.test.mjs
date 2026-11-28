// M2.1.3（bug 12/13）：用户发帖 / 评论权限可单独开关；用户、社区、频道消息列表游标分页。
// 权限只改 can_post / can_comment 两列，不踢会话、不改 status；封禁账号不能单独改权限。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let srv, base, seq = 0, adminTok;
test.before(async () => {
  srv = createApp({adminUsername: 'ops_perm', adminPassword: 'OpsPermPass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  const login = await call('POST', '/api/admin/auth/login', {username: 'ops_perm', password: 'OpsPermPass1'});
  adminTok = login.j.token;
});
test.after(() => srv.close());
const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const AH = () => adminTok;
async function acc(n) {
  const u = n + (++seq);
  const r = await call('POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return {tok: r.j.token, id: r.j.user.id, u};
}
const perms = (id, body, tok = AH()) => call('POST', '/api/admin/users/' + id + '/permissions', body, tok);

test('发帖 / 评论权限可单独开关；禁了仍能登录、会话不失效；恢复后可用', async () => {
  const a = await acc('permA');
  const b = await acc('permB');
  const seed = await call('POST', '/api/posts', {text: '权限测试原帖'}, b.tok);
  assert.equal(seed.s, 200, JSON.stringify(seed.j));
  const pid = seed.j.post.id;

  const list = await call('GET', '/api/admin/users?q=' + a.u, null, AH());
  assert.equal(list.s, 200, JSON.stringify(list.j));
  const row = list.j.users.find(x => x.id === a.id);
  assert.ok(row, '列表里应有该用户');
  assert.equal(row.canPost, true);
  assert.equal(row.canComment, true);

  const off1 = await perms(a.id, {canPost: false});
  assert.equal(off1.s, 200, JSON.stringify(off1.j));
  assert.equal(off1.j.user.canPost, false);
  assert.equal(off1.j.user.canComment, true);
  const noPost = await call('POST', '/api/posts', {text: '禁发帖后不该发出'}, a.tok);
  assert.equal(noPost.s, 403, JSON.stringify(noPost.j));
  assert.equal(noPost.j.error.code, 'POST_FORBIDDEN');
  assert.match(noPost.j.error.message, /禁止发帖/);
  const okComment = await call('POST', '/api/posts/' + pid + '/comments', {text: '评论还允许'}, a.tok);
  assert.equal(okComment.s, 200, JSON.stringify(okComment.j));

  const off2 = await perms(a.id, {canComment: false});
  assert.equal(off2.s, 200, JSON.stringify(off2.j));
  assert.equal(off2.j.user.canPost, false);
  assert.equal(off2.j.user.canComment, false);
  const noComment = await call('POST', '/api/posts/' + pid + '/comments', {text: '禁评论后不该发出'}, a.tok);
  assert.equal(noComment.s, 403, JSON.stringify(noComment.j));
  assert.equal(noComment.j.error.code, 'COMMENT_FORBIDDEN');
  assert.match(noComment.j.error.message, /禁止评论/);

  // 只改权限不踢会话：旧令牌照常用，会话还在。
  const me = await call('GET', '/api/me', null, a.tok);
  assert.equal(me.s, 200, JSON.stringify(me.j));

  const on = await perms(a.id, {canPost: true, canComment: true});
  assert.equal(on.s, 200, JSON.stringify(on.j));
  assert.equal(on.j.user.canPost, true);
  assert.equal(on.j.user.canComment, true);
  const post2 = await call('POST', '/api/posts', {text: '恢复后可以发'}, a.tok);
  assert.equal(post2.s, 200, JSON.stringify(post2.j));
  const comment2 = await call('POST', '/api/posts/' + pid + '/comments', {text: '恢复后可以评'}, a.tok);
  assert.equal(comment2.s, 200, JSON.stringify(comment2.j));

  const audit = await call('GET', '/api/admin/audit?action=admin.user.permissions', null, AH());
  assert.ok(audit.j.audits.some(x => x.action === 'admin.user.permissions'), JSON.stringify(audit.j.audits.map(x => x.action)));
});

test('权限接口校验：空 body 400、非法值 400、普通用户 403、封禁账号 409', async () => {
  const a = await acc('permV');
  assert.equal((await perms(a.id, {})).s, 400);
  assert.equal((await perms(a.id, {canPost: 'yes'})).s, 400);
  assert.equal((await perms(a.id, {canPost: false}, a.tok)).s, 403);
  assert.equal((await perms(999999, {canPost: false})).s, 404);
  await call('POST', '/api/admin/users/' + a.id + '/ban', {reason: '先封禁'}, AH());
  const banned = await perms(a.id, {canPost: false});
  assert.equal(banned.s, 409, JSON.stringify(banned.j));
  assert.equal(banned.j.error.code, 'BANNED');
  const un = await call('POST', '/api/admin/users/' + a.id + '/unban', {reason: '解禁'}, AH());
  assert.equal(un.s, 200);
  const ok = await perms(a.id, {canPost: false});
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
});

test('用户列表游标分页：limit=2 逐页走完无重复、无遗漏；服务端 q 搜索只返回匹配项', async () => {
  const made = [];
  for (let i = 0; i < 3; i++) made.push(await acc('pgU'));
  // 逐页走完（每页 2 条）
  const seen = [];
  let cursor = null, pages = 0;
  do {
    const p = '/api/admin/users?limit=2' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const r = await call('GET', p, null, AH());
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.ok(r.j.users.length <= 2);
    seen.push(...r.j.users.map(x => x.id));
    cursor = r.j.nextCursor;
    pages++;
    assert.ok(pages < 50, '游标不应死循环');
  } while (cursor);
  assert.equal(new Set(seen).size, seen.length, '分页不应重复');
  for (const m of made) assert.ok(seen.includes(m.id), '分页应走完所有用户，缺 ' + m.u);

  const q = await call('GET', '/api/admin/users?q=' + made[1].u + '&limit=50', null, AH());
  assert.equal(q.s, 200, JSON.stringify(q.j));
  assert.equal(q.j.users.length, 1, JSON.stringify(q.j.users.map(x => x.username)));
  assert.equal(q.j.users[0].id, made[1].id);
});

test('社区列表游标分页：逐页走完无重复、无遗漏', async () => {
  const owner = await acc('pgC');
  const names = ['分页甲社区', '分页乙社区', '分页丙社区'];
  const ids = [];
  for (const name of names) {
    const r = await call('POST', '/api/communities', {name, description: '分页测试'}, owner.tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    ids.push(r.j.community.id);
  }
  const seen = [];
  let cursor = null, pages = 0;
  do {
    const p = '/api/admin/communities?limit=2' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const r = await call('GET', p, null, AH());
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.ok(r.j.communities.length <= 2);
    seen.push(...r.j.communities.map(x => x.id));
    cursor = r.j.nextCursor;
    pages++;
    assert.ok(pages < 50, '游标不应死循环');
  } while (cursor);
  assert.equal(new Set(seen).size, seen.length, '分页不应重复');
  for (const id of ids) assert.ok(seen.includes(id), '分页应走完所有社区，缺 ' + id);
});

test('频道消息游标分页：先取最新 2 条，再取更早的 1 条，无重复、无遗漏', async () => {
  const owner = await acc('pgM');
  const c = await call('POST', '/api/communities', {name: '频道分页社区', description: '分页测试'}, owner.tok);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  const detail = await call('GET', '/api/communities/' + c.j.community.id, null, owner.tok);
  assert.equal(detail.s, 200, JSON.stringify(detail.j));
  const ch = detail.j.community.channels.find(x => x.name === '大厅') || detail.j.community.channels[0];
  assert.ok(ch, '建社区应自带频道');
  const texts = ['频道消息一', '频道消息二', '频道消息三'];
  for (const text of texts) {
    const r = await call('POST', '/api/channels/' + ch.id + '/messages', {text}, owner.tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  const p1 = await call('GET', '/api/admin/channels/' + ch.id + '/messages?limit=2', null, AH());
  assert.equal(p1.s, 200, JSON.stringify(p1.j));
  assert.equal(p1.j.messages.length, 2);
  assert.ok(p1.j.nextCursor, '还有更早的消息时应返回 nextCursor');
  const p2 = await call('GET', '/api/admin/channels/' + ch.id + '/messages?limit=2&cursor=' + encodeURIComponent(p1.j.nextCursor), null, AH());
  assert.equal(p2.s, 200, JSON.stringify(p2.j));
  assert.equal(p2.j.messages.length, 1);
  assert.equal(p2.j.nextCursor, null);
  // 两页合起来正好是 3 条，不重复、不遗漏（同一毫秒建的消息也一样）。
  const all = [...p1.j.messages, ...p2.j.messages].map(m => m.text).sort();
  assert.deepEqual(all, [...texts].sort());
  assert.equal(new Set([...p1.j.messages, ...p2.j.messages].map(m => m.id)).size, 3);
});
