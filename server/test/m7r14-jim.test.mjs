// m7r14 JuggleIM 换聊天引擎：适配层、映射表、扇出、读切、回退开关、E2EE 往返。
// JuggleIM 服务用 stub 代替（未配置/挂掉/超时都测）；真实服务器上的 5 项
// 字节级校验见 server/JUGGLEIM-DEPLOY.md 的 stage 0 清单。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createApp} from '../index.mjs';
import {
  createJuggleimAdapter, encodeContent, decodeContent, signRequest,
  normalizeMode, recallAllowed, derivedJimMsgId, firstDataRow, REQUIRED_SERVER_SETTINGS,
} from '../juggleim.mjs';
import {runMigration} from '../scripts/migrate-chat-to-jim.mjs';

const ADMIN = {adminUsername: 'jim_admin', adminPassword: 'JimPassw0rd1'};
const SECRET = 'test-secret-1234567890abcdef';
const CT = JSON.stringify({v: 1, envelopes: [{deviceId: 'dv_ctxaaaaaaa1', type: 1, body: 'QUJDREVGR0hJSktMTU5PUA'}]});
const NASTY = '你好，世界！{"a":1}\n第二行 🎉 @所有人';

async function listen(app) {
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  return 'http://127.0.0.1:' + app.address().port;
}
const call = async (base, m, p, body, tok) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));

function withEnv(patch, fn) {
  const prev = {};
  for (const k of Object.keys(patch)) { prev[k] = process.env[k]; process.env[k] = patch[k]; }
  try { return fn(); } finally {
    for (const k of Object.keys(patch)) {
      if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k];
    }
  }
}

// stub JuggleIM：按 (from,target) 双向找私聊会话，按 target 找群聊；
// msg_time 单调递增，避免同毫秒分页丢消息。
function makeJimStub({fail = false, hang = false} = {}) {
  const calls = [];
  const sent = []; // {msg_id, sender_id, target_id, channel, msg_time, msg_content}
  let seq = 0;
  let clock = 1_700_000_000_000;
  const json = (o, status = 200) => ({ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(o)});
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({url: u, method: opts.method || 'GET', headers: opts.headers || {}, body});
    if (hang) return new Promise(() => {});
    if (fail) throw new Error('boom');
    if (u.endsWith('/')) return {ok: true, status: 200, text: async () => 'ok-ok'};
    if (u.includes('/users/register')) return json({code: 0, msg: 'success', data: {user_id: body.user_id, token: 'tok-' + body.user_id}});
    if (u.includes('/messages/private/send') || u.includes('/messages/group/send')) {
      const id = 'jim' + (++seq);
      const msg = {msg_id: id, sender_id: String(body.sender_id), target_id: String(body.target_id), channel: u.includes('/group/') ? 2 : 1, msg_time: (clock += 1000), msg_content: body.msg_content};
      sent.push(msg);
      // 真实接口的 data 是数组（每接收方一条），不是对象（2026-11-30 实测）。
      return json({code: 0, msg: 'success', data: [{target_id: String(body.target_id), msg_id: id}]});
    }
    if (u.includes('/messages/system/send')) {
      const id = 'jim' + (++seq);
      sent.push({msg_id: id, sender_id: String(body.sender_id), target_id: String(body.target_id), channel: 1, msg_time: (clock += 1000), msg_content: body.msg_content});
      return json({code: 0, msg: 'success', data: [{target_id: String(body.target_id), msg_id: id}]});
    }
    if (u.includes('/groups/add')) return json({code: 0, msg: 'success', data: {group_id: body.group_id}});
    if (u.includes('/groups/members/add')) return json({code: 0, msg: 'success', data: {}});
    if (u.includes('/messages/markread')) return json({code: 0, msg: 'success', data: {}});
    if (u.includes('/hismsgs/recall')) return json({code: 0, msg: 'success', data: {}});
    if (u.includes('/hismsgs/import')) {
      // 导入用调用方给的 msg_time（NOVA 的 created_at），对账靠它匹配。
      sent.push({msg_id: body.msg_id || ('jim' + (++seq)), sender_id: String(body.sender_id), target_id: String(body.target_id), channel: Number(body.channel_type) || 1, msg_time: Number(body.msg_time) || (clock += 1000), msg_content: body.msg_content});
      return json({code: 0, msg: 'success', data: {msg_id: body.msg_id || null}});
    }
    if (u.includes('/hismsgs/query')) {
      const q = new URL(u).searchParams;
      const from = q.get('from_id'), target = q.get('target_id'), ch = Number(q.get('channel_type')) || 1;
      const start = Number(q.get('start')) || 0, count = Number(q.get('count')) || 20;
      let rows = sent.filter((m) => m.channel === ch && (ch === 2
        ? m.target_id === target
        : (m.sender_id === from && m.target_id === target) || (m.sender_id === target && m.target_id === from)));
      rows = rows.sort((a, b) => b.msg_time - a.msg_time);
      if (start) rows = rows.filter((m) => m.msg_time < start);
      return json({code: 0, msg: 'success', data: {msgs: rows.slice(0, count), is_finished: rows.length <= count}});
    }
    return json({code: 0, msg: 'success', data: {}});
  };
  return {calls, sent, fetchImpl};
}

let seq = 0;
async function seedUser(base) {
  const u = 'jm' + (++seq);
  const r = await call(base, 'POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return {id: r.j.user.id, token: r.j.token};
}
async function adminToken(base) {
  const r = await call(base, 'POST', '/api/admin/auth/login', {account: ADMIN.adminUsername, password: ADMIN.adminPassword});
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r.j.token;
}
async function seedDm(base, srv) {
  const a = await seedUser(base), b = await seedUser(base);
  srv.friends.setAccepted(a.id, b.id);
  const cv = (await call(base, 'POST', '/api/conversations', {kind: 'dm', userId: b.id}, a.token)).j.conversation;
  assert.ok(cv && cv.id, JSON.stringify(cv));
  return {a, b, cv};
}
async function seedGroup(base, srv) {
  const a = await seedUser(base), b = await seedUser(base), c = await seedUser(base);
  const g = (await call(base, 'POST', '/api/conversations', {kind: 'group', name: '测试群', userIds: [b.id, c.id]}, a.token)).j.conversation;
  assert.ok(g && g.id, JSON.stringify(g));
  return {a, b, c, g};
}

// ---------- 纯函数 ----------
test('模式归一化：on/pilot/dual/off，别名不丢 on', () => {
  assert.equal(normalizeMode('on'), 'on');
  assert.equal(normalizeMode('pilot'), 'pilot');
  assert.equal(normalizeMode('dual'), 'pilot');
  assert.equal(normalizeMode('1'), 'pilot');
  assert.equal(normalizeMode('off'), 'off');
  assert.equal(normalizeMode(''), 'off');
  assert.equal(normalizeMode('nonsense'), 'off');
});

test('签名公式：SHA1(app_secret + nonce + timestamp)', () => {
  const got = signRequest('s3cr3t', 'abc123', '1700000000000');
  const want = createHash('sha1').update('s3cr3t' + 'abc123' + '1700000000000', 'utf8').digest('hex');
  assert.equal(got, want);
  assert.match(got, /^[0-9a-f]{40}$/);
});

test('内容编解码：明文、extra、密文原串、非 JSON 原串', () => {
  assert.deepEqual(decodeContent(encodeContent('hello')), {content: 'hello', extra: null});
  const ex = {mediaId: 'm1', sticker: {glyph: '😀'}, replyToId: 'mg_x', clientId: 'c1', atAll: true};
  assert.deepEqual(decodeContent(encodeContent('hi', ex)), {content: 'hi', extra: ex});
  // 密文：逐字节相同（校验 2）
  assert.equal(decodeContent(encodeContent(CT)).content, CT);
  // 特殊字符：emoji、换行、JSON 形文本（校验 3）
  assert.equal(decodeContent(encodeContent(NASTY)).content, NASTY);
  // 32KB 密文（上限）逐字节相同（校验 4）
  const big = 'A'.repeat(32 * 1024);
  assert.equal(decodeContent(encodeContent(big)).content, big);
  // 非 JSON 原串：整体当 content
  assert.deepEqual(decodeContent('plain text'), {content: 'plain text', extra: null});
});

test('撤回时间窗：2 分钟内可撤，之外不可', () => {
  assert.equal(recallAllowed(1000, 1000 + 120000), true);
  assert.equal(recallAllowed(1000, 1000 + 120001), false);
});

test('部署必填设置：敏感词过滤关、历史不清理、默认密码要改', () => {
  const byKey = Object.fromEntries(REQUIRED_SERVER_SETTINGS.map((s) => [s.key, s.want]));
  assert.equal(byKey.OpenSensitive, false);
  assert.equal(byKey.HisMsgSaveDay, 0);
  assert.equal(byKey.adminPassword, 'changed');
  const doc = readFileSync(new URL('../JUGGLEIM-DEPLOY.md', import.meta.url), 'utf8');
  assert.ok(doc.includes('OpenSensitive') && doc.includes('false'), '部署说明必须写明敏感词过滤保持关闭');
  assert.ok(doc.includes('HisMsgSaveDay') && doc.includes('0'), '部署说明必须写明历史保留设为 0');
  assert.ok(doc.includes('admin/123456'), '部署说明必须写明默认密码部署当天改');
});

test('派生 msg_id：18 字符、确定性、在 20 上限内', () => {
  const a = derivedJimMsgId('mg_abcdefghijklmnop');
  assert.equal(a.length, 18);
  assert.equal(a, derivedJimMsgId('mg_abcdefghijklmnop'));
  assert.notEqual(a, derivedJimMsgId('mg_abcdefghijklmnopq'));
});

// ---------- 适配器 ----------
test('未配置时 inert：不发请求、不抛错、路由返回 503', async () => {
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot'}, () => createApp({...ADMIN}));
  const base = await listen(srv);
  try {
    assert.equal(srv.juggleim.configured, false);
    assert.equal(srv.juggleim.shouldSendToJim('cv_x'), false);
    assert.equal(srv.juggleim.shouldReadFromJim('cv_x'), false);
    const r = await srv.juggleim.sendMessage({novaConvId: 'cv_x', novaMsgId: 'mg_x', kind: 'dm', senderId: '1', targetId: '2', msgContent: 'x'});
    assert.equal(r.ok, false);
    assert.equal(r.skipped, 'unconfigured');
    const a = await seedUser(base);
    const tok = await call(base, 'GET', '/api/im/token', null, a.token);
    assert.equal(tok.s, 503, JSON.stringify(tok.j));
  } finally { srv.close(); }
});

test('注册：发签名头，签名可验，返回 token；失败不抛错只记数', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const r = await srv.juggleim.registerUser({userId: '7', nickname: '七', portrait: ''});
    assert.equal(r.ok, true);
    assert.equal(r.token, 'tok-7');
    const c = stub.calls.find((x) => x.url.includes('/users/register'));
    assert.ok(c, JSON.stringify(stub.calls));
    assert.equal(c.headers.appkey, 'nova');
    assert.ok(c.headers.nonce && c.headers.timestamp, 'nonce/timestamp 必须有');
    assert.equal(c.headers.signature, signRequest(SECRET, c.headers.nonce, c.headers.timestamp));
    // 失败路径：stub 抛错也不抛到调用方
    const bad = makeJimStub({fail: true});
    const srv2 = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
      createApp({...ADMIN, juggleimFetch: bad.fetchImpl}));
    const base2 = await listen(srv2);
    try {
      const r2 = await srv2.juggleim.registerUser({userId: '7'});
      assert.equal(r2.ok, false);
      assert.ok(srv2.juggleim.status().failed >= 1);
    } finally { srv2.close(); }
  } finally { srv.close(); }
});

test('超时：stub 挂起时按 JIM_TIMEOUT_MS 返回 timeout，不抛错', async () => {
  const stub = makeJimStub({hang: true});
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET, JIM_TIMEOUT_MS: '50'}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  try {
    const r = await srv.juggleim.registerUser({userId: '7'});
    assert.equal(r.ok, false);
    assert.equal(r.error, 'timeout');
  } finally { srv.close(); }
});

test('映射表：会话/消息映射 round-trip；路由矩阵 off/pilot/on', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  try {
    const jim = srv.juggleim;
    assert.equal(jim.mapsReady, true);
    assert.equal(jim.getConvMap('cv_no'), null);
    jim.setConvMap({novaConvId: 'cv_1', jimConverId: 'dm:1:2', kind: 'dm', e2ee: 1});
    const m = jim.getConvMap('cv_1');
    assert.equal(m.jim_conver_id, 'dm:1:2');
    assert.equal(Number(m.e2ee), 1);
    assert.equal(jim.shouldSendToJim('cv_1'), true);
    assert.equal(jim.shouldReadFromJim('cv_1'), false); // pilot 只写不读
    assert.equal(jim.shouldSendToJim('cv_no'), false);
    jim.setConvEnabled('cv_1', false);
    assert.equal(jim.shouldSendToJim('cv_1'), false);
    jim.setConvEnabled('cv_1', true);
    jim.setMsgMap('mg_aaaaaaaaaaaaaaaa', 'jim1', 'cv_1');
    assert.equal(jim.getMsgMap('mg_aaaaaaaaaaaaaaaa').jim_msg_id, 'jim1');
    assert.equal(jim.getMsgMapByJim('jim1').nova_msg_id, 'mg_aaaaaaaaaaaaaaaa');
    assert.equal(jim.countMsgMaps(), 1);
    // on：发送全量，读只对已映射会话
    const srvOn = withEnv({NOVA_JUGGLEIM: 'on', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
      createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
    try {
      assert.equal(srvOn.juggleim.shouldSendToJim('cv_anything'), true);
      assert.equal(srvOn.juggleim.shouldReadFromJim('cv_anything'), false); // 没映射行不读
      srvOn.juggleim.setConvMap({novaConvId: 'cv_2', jimConverId: 'dm:3:4', kind: 'dm', e2ee: 0});
      assert.equal(srvOn.juggleim.shouldReadFromJim('cv_2'), true);
    } finally { srvOn.close(); }
  } finally { srv.close(); }
});

// ---------- 集成：扇出 / 撤回 / 已读 / 读切 ----------
test('pilot + 启用单聊：发消息扇出到 JuggleIM，SQLite 有行，pubMsg 带 jimMsgId', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {a, b, cv} = await seedDm(base, srv);
    const adm = await adminToken(base);
    // 未启用前不扇出
    await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '启用前'}, a.token);
    await tick();
    assert.equal(stub.calls.filter((c) => c.url.includes('/messages/private/send')).length, 0);
    const en = await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/enable', null, adm);
    assert.equal(en.s, 200, JSON.stringify(en.j));
    assert.equal(en.j.enabled, true);
    const s = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: NASTY}, a.token);
    assert.equal(s.s, 200, JSON.stringify(s.j));
    await tick();
    const sends = stub.calls.filter((c) => c.url.includes('/messages/private/send'));
    assert.equal(sends.length, 1, JSON.stringify(stub.calls.map((c) => c.url)));
    const body = sends[0].body;
    assert.equal(body.sender_id, String(a.id));
    assert.equal(body.target_id, String(b.id));
    assert.equal(decodeContent(body.msg_content).content, NASTY);
    // SQLite 有行；扇出是异步的，等一拍后映射表有行，读回来的消息带 jimMsgId
    const row = srv.db.prepare('SELECT * FROM messages WHERE id=?').get(s.j.message.id);
    assert.equal(row.text, NASTY);
    await tick();
    const mm = srv.juggleim.getMsgMap(s.j.message.id);
    assert.ok(mm && mm.jim_msg_id, JSON.stringify(mm));
    const back = await call(base, 'GET', '/api/conversations/' + cv.id + '/messages', null, b.token);
    assert.equal(back.s, 200, JSON.stringify(back.j));
    const mine = back.j.messages.find((m) => m.id === s.j.message.id);
    assert.ok(mine && mine.jimMsgId === mm.jim_msg_id, JSON.stringify(back.j.messages));
    assert.equal(srv.juggleim.status().sent, 1);
  } finally { srv.close(); }
});

test('派生 msg_id：发送响应立刻带 jimMsgId；JuggleIM 返回另一个 id 时映射更新', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {a, cv} = await seedDm(base, srv);
    const adm = await adminToken(base);
    await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/enable', null, adm);
    const s = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '派生 id'}, a.token);
    assert.equal(s.s, 200, JSON.stringify(s.j));
    // 响应里立刻有 jimMsgId（预记的派生 id），客户端不用等扇出完成就能去重
    assert.equal(s.j.message.jimMsgId, derivedJimMsgId(s.j.message.id));
    const sendCall = stub.calls.find((c) => c.url.includes('/messages/private/send'));
    assert.ok(sendCall, '扇出必须把派生 id 传给 JuggleIM');
    assert.equal(sendCall.body.msg_id, derivedJimMsgId(s.j.message.id));
    await tick();
    // stub 返回了自己的 id（jim1），映射以后者为准
    assert.equal(srv.juggleim.getMsgMap(s.j.message.id).jim_msg_id, 'jim1');
  } finally { srv.close(); }
});

test('扇出失败：预记的映射行被删掉，不留没发出去的 id', async () => {
  const stub = makeJimStub({fail: true});
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {a, cv} = await seedDm(base, srv);
    const adm = await adminToken(base);
    await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/enable', null, adm);
    const s = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '发不出去'}, a.token);
    assert.equal(s.s, 200, JSON.stringify(s.j));
    assert.equal(s.j.message.jimMsgId, derivedJimMsgId(s.j.message.id), '响应里仍有预记的 id');
    await tick();
    assert.equal(srv.juggleim.getMsgMap(s.j.message.id), null, '失败后预记行必须删掉');
    assert.ok(srv.juggleim.status().failed >= 1);
  } finally { srv.close(); }
});

test('JuggleIM 挂了：发消息仍 200，SQLite 有行，failed 计数涨', async () => {
  const stub = makeJimStub({fail: true});
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {a, cv} = await seedDm(base, srv);
    const adm = await adminToken(base);
    await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/enable', null, adm);
    const s = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '照常发'}, a.token);
    assert.equal(s.s, 200, JSON.stringify(s.j));
    await tick();
    assert.ok(srv.db.prepare('SELECT * FROM messages WHERE id=?').get(s.j.message.id));
    assert.ok(srv.juggleim.status().failed >= 1);
  } finally { srv.close(); }
});

test('E2EE 往返：密文逐字节相同，stub 收不到明文，SQLite 密文一致', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {a, cv} = await seedDm(base, srv);
    const adm = await adminToken(base);
    await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/enable', null, adm);
    const secretText = '绝密明文-7f3a9';
    const s = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages',
      {encrypted: true, ciphertext: CT, senderDeviceId: 'dv_ctxaaaaaaa1', clientId: 'e2ee-jim-1'}, a.token);
    assert.equal(s.s, 200, JSON.stringify(s.j));
    assert.equal(s.j.message.encrypted, true);
    await tick();
    const sends = stub.calls.filter((c) => c.url.includes('/messages/private/send'));
    assert.equal(sends.length, 1);
    const content = decodeContent(sends[0].body.msg_content).content;
    assert.equal(content, CT, '密文必须逐字节相同');
    assert.ok(!JSON.stringify(sends[0]).includes(secretText), 'stub 请求里不能出现明文');
    assert.ok(!JSON.stringify(sends[0]).includes('绝密'), 'stub 请求里不能出现明文');
    const row = srv.db.prepare('SELECT ciphertext FROM messages WHERE id=?').get(s.j.message.id);
    assert.equal(row.ciphertext, CT, 'SQLite 里的密文必须和发出去的一致');
    // 32KB+1 的密文被拒绝（校验 4 的另一半）
    const tooBig = JSON.stringify({v: 1, envelopes: [{deviceId: 'dv_ctxaaaaaaa1', type: 1, body: 'A'.repeat(32 * 1024 + 1)}]});
    const bad = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages',
      {encrypted: true, ciphertext: tooBig, senderDeviceId: 'dv_ctxaaaaaaa1'}, a.token);
    assert.equal(bad.s, 400, JSON.stringify(bad.j));
  } finally { srv.close(); }
});

test('撤回与已读扇出：用映射后的 jim msg_id', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {a, b, cv} = await seedDm(base, srv);
    const adm = await adminToken(base);
    await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/enable', null, adm);
    const s1 = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '要撤回的'}, a.token);
    const s2 = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '要已读的'}, a.token);
    await tick();
    // 扇出是异步的：jimMsgId 从映射表取，不从发送响应取
    const jimId1 = srv.juggleim.getMsgMap(s1.j.message.id).jim_msg_id;
    const jimId2 = srv.juggleim.getMsgMap(s2.j.message.id).jim_msg_id;
    assert.ok(jimId1 && jimId2);
    const rec = await call(base, 'POST', '/api/messages/' + s1.j.message.id + '/recall', null, a.token);
    assert.equal(rec.s, 200, JSON.stringify(rec.j));
    await tick();
    const recalls = stub.calls.filter((c) => c.url.includes('/hismsgs/recall'));
    assert.equal(recalls.length, 1);
    assert.equal(recalls[0].body.msg_id, jimId1);
    const rd = await call(base, 'POST', '/api/conversations/' + cv.id + '/read', {messageId: s2.j.message.id}, b.token);
    assert.equal(rd.s, 200, JSON.stringify(rd.j));
    await tick();
    const reads = stub.calls.filter((c) => c.url.includes('/messages/markread'));
    assert.equal(reads.length, 1);
    assert.deepEqual(reads[0].body.msg_ids, [jimId2]);
  } finally { srv.close(); }
});

test('停用后不再扇出；群聊启用建群并走 group/send', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {a, cv} = await seedDm(base, srv);
    const adm = await adminToken(base);
    await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/enable', null, adm);
    await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '第一条'}, a.token);
    await tick();
    const dis = await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/disable', null, adm);
    assert.equal(dis.s, 200, JSON.stringify(dis.j));
    assert.equal(dis.j.enabled, false);
    await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '停用后'}, a.token);
    await tick();
    assert.equal(stub.calls.filter((c) => c.url.includes('/messages/private/send')).length, 1, '停用后不应再扇出');
    // 群聊
    const {a: ga, g} = await seedGroup(base, srv);
    const gen = await call(base, 'POST', '/api/admin/jim/conversations/' + g.id + '/enable', null, adm);
    assert.equal(gen.s, 200, JSON.stringify(gen.j));
    const adds = stub.calls.filter((c) => c.url.includes('/groups/add'));
    assert.equal(adds.length, 1);
    assert.equal(adds[0].body.group_id, g.id, 'group_id 就是 NOVA 会话 id');
    const gs = await call(base, 'POST', '/api/conversations/' + g.id + '/messages', {text: '群消息'}, ga.token);
    assert.equal(gs.s, 200, JSON.stringify(gs.j));
    await tick();
    const gsend = stub.calls.filter((c) => c.url.includes('/messages/group/send'));
    assert.equal(gsend.length, 1);
    assert.equal(gsend[0].body.target_id, g.id);
  } finally { srv.close(); }
});

test('mode=on 读切：历史从 JuggleIM 读，分页可用；off 时不调 stub', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'on', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {a, b, cv} = await seedDm(base, srv);
    const adm = await adminToken(base);
    await call(base, 'POST', '/api/admin/jim/conversations/' + cv.id + '/enable', null, adm);
    for (let i = 1; i <= 5; i++) {
      const r = await call(base, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '第' + i + '条'}, a.token);
      assert.equal(r.s, 200, JSON.stringify(r.j));
    }
    await tick(80);
    const p1 = await call(base, 'GET', '/api/conversations/' + cv.id + '/messages?limit=3', null, b.token);
    assert.equal(p1.s, 200, JSON.stringify(p1.j));
    assert.equal(p1.j.source, 'juggleim');
    assert.equal(p1.j.messages.length, 3);
    assert.deepEqual(p1.j.messages.map((m) => m.text), ['第3条', '第4条', '第5条']);
    assert.equal(p1.j.hasMore, true);
    const p2 = await call(base, 'GET', '/api/conversations/' + cv.id + '/messages?limit=3&cursor=' + encodeURIComponent(p1.j.nextCursor), null, b.token);
    assert.equal(p2.j.messages.length, 2);
    assert.deepEqual(p2.j.messages.map((m) => m.text), ['第1条', '第2条']);
    assert.equal(p2.j.hasMore, false);
    assert.ok(p2.j.messages.every((m) => m.jimMsgId), '读切的消息也要带 jimMsgId');
  } finally { srv.close(); }
  // off：发送不调 stub
  const stub2 = makeJimStub();
  const srv2 = withEnv({NOVA_JUGGLEIM: 'off', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub2.fetchImpl}));
  const base2 = await listen(srv2);
  try {
    const {a, cv} = await seedDm(base2, srv2);
    const s = await call(base2, 'POST', '/api/conversations/' + cv.id + '/messages', {text: '老路'}, a.token);
    assert.equal(s.s, 200, JSON.stringify(s.j));
    await tick();
    assert.equal(stub2.calls.length, 0, 'off 时不应调 JuggleIM');
  } finally { srv2.close(); }
});

test('token 路由与状态路由：未配置 503；状态不含密钥', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const a = await seedUser(base);
    const tok = await call(base, 'GET', '/api/im/token', null, a.token);
    assert.equal(tok.s, 200, JSON.stringify(tok.j));
    assert.equal(tok.j.appKey, 'nova');
    assert.equal(tok.j.token, 'tok-' + a.id);
    assert.equal(tok.j.wsUrl, 'wss://47.239.0.90'); // 裸 host：SDK 自己拼 /im
    const adm = await adminToken(base);
    const st = await call(base, 'GET', '/api/admin/jim/status', null, adm);
    assert.equal(st.s, 200, JSON.stringify(st.j));
    assert.equal(st.j.configured, true);
    assert.equal(st.j.mode, 'pilot');
    assert.equal(st.j.reachable, true);
    assert.ok(Array.isArray(st.j.requiredServerSettings));
    assert.ok(st.j.requiredServerSettings.some((s) => s.key === 'OpenSensitive' && s.want === false));
    assert.ok(!JSON.stringify(st.j).includes(SECRET), '状态接口不能返回密钥');
    // 未登录不能看状态
    assert.equal((await call(base, 'GET', '/api/admin/jim/status')).s, 401);
  } finally { srv.close(); }
});

test('迁移脚本：migrate 导入 + 对账写映射；reconcile 幂等；rollback 空操作', async () => {
  const stub = makeJimStub();
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: stub.fetchImpl}));
  try {
    // 直接插库造 2 个会话：1 个单聊（3 条消息，1 条加密）+ 1 个群聊（1 条消息）
    const base = await listen(srv);
    const u1 = await seedUser(base), u2 = await seedUser(base), u3 = await seedUser(base);
    const t0 = 1_700_000_000_000;
    srv.db.prepare("INSERT INTO conversations(id,kind,name,owner_id,created_at,dm_lo,dm_hi) VALUES('cv_dm1','dm',NULL,NULL,?, ?,?)").run(t0, Math.min(u1.id, u2.id), Math.max(u1.id, u2.id));
    srv.db.prepare("INSERT INTO conversation_members(conversation_id,user_id,role,joined_at,left_at) VALUES('cv_dm1',?,'member',?,NULL),('cv_dm1',?,'member',?,NULL)").run(u1.id, t0, u2.id, t0);
    srv.db.prepare("INSERT INTO conversations(id,kind,name,owner_id,created_at,dm_lo,dm_hi) VALUES('cv_g1','group','旧群',?, ?,NULL,NULL)").run(u1.id, t0);
    srv.db.prepare("INSERT INTO conversation_members(conversation_id,user_id,role,joined_at,left_at) VALUES('cv_g1',?,'owner',?,NULL),('cv_g1',?,'member',?,NULL),('cv_g1',?,'member',?,NULL)").run(u1.id, t0, u2.id, t0, u3.id, t0);
    const insMsg = srv.db.prepare('INSERT INTO messages(id,conversation_id,author_id,kind,text,created_at,client_id,encrypted,ciphertext) VALUES(?,?,?,?,?,?,?,?,?)');
    insMsg.run('mg_mig0000000000001', 'cv_dm1', u1.id, 'text', '迁移第一条', t0 + 1000, null, 0, null);
    insMsg.run('mg_mig0000000000002', 'cv_dm1', u2.id, 'text', '迁移第二条', t0 + 2000, null, 0, null);
    insMsg.run('mg_mig0000000000003', 'cv_dm1', u1.id, 'text', '', t0 + 3000, null, 1, CT);
    insMsg.run('mg_mig0000000000004', 'cv_g1', u1.id, 'text', '群里一条', t0 + 1000, null, 0, null);
    const rep = await runMigration({db: srv.db, adapter: srv.juggleim, mode: 'migrate'});
    assert.equal(rep.errors.length, 0, JSON.stringify(rep));
    assert.equal(rep.conversations, 2);
    assert.equal(rep.messages, 4);
    assert.equal(rep.imported, 4);
    assert.equal(rep.mapped, 4, JSON.stringify(rep));
    assert.equal(rep.unmapped, 0);
    assert.equal(rep.groupsCreated, 1);
    assert.equal(srv.juggleim.getConvMap('cv_dm1').jim_conver_id, `dm:${Math.min(u1.id, u2.id)}:${Math.max(u1.id, u2.id)}`);
    assert.equal(srv.juggleim.getConvMap('cv_g1').jim_group_id, 'cv_g1');
    assert.equal(Number(srv.juggleim.getConvMap('cv_dm1').e2ee), 1, '有加密消息的会话 e2ee=1');
    assert.ok(srv.juggleim.getMsgMap('mg_mig0000000000003'), '加密消息也要有映射');
    // 导入的密文在 stub 里逐字节相同
    const imp = stub.calls.find((c) => c.url.includes('/hismsgs/import') && c.body.msg_content.includes('dv_ctxaaaaaaa1'));
    assert.ok(imp, '加密消息必须被导入');
    assert.equal(decodeContent(imp.body.msg_content).content, CT);
    // reconcile 幂等：不再重复导入，映射不变
    const rep2 = await runMigration({db: srv.db, adapter: srv.juggleim, mode: 'reconcile'});
    assert.equal(rep2.imported, 0);
    assert.equal(rep2.mapped, 4);
    assert.equal(rep2.errors.length, 0, JSON.stringify(rep2));
    // rollback：SQLite 已有全部消息，回导 0 条
    const rep3 = await runMigration({db: srv.db, adapter: srv.juggleim, mode: 'rollback'});
    assert.equal(rep3.reimported, 0);
    assert.equal(rep3.errors.length, 0, JSON.stringify(rep3));
  } finally { srv.close(); }
});

test('发消息响应：data 是数组时取第一条的 msg_id（真实接口形状，2026-11-30 实测）', () => {
  assert.equal(firstDataRow([{target_id: 'u2', msg_id: 'jim1'}]).msg_id, 'jim1');
  assert.equal(firstDataRow({msg_id: 'jim2'}).msg_id, 'jim2');
  assert.deepEqual(firstDataRow(null), {});
  assert.deepEqual(firstDataRow([]), {});
});

test('回归：迁移脚本可直接执行（node:sqlite 导入须在服务器 Node 版本上可用）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jim-migrate-'));
  try {
    const dbPath = join(dir, 't.db');
    const script = fileURLToPath(new URL('../scripts/migrate-chat-to-jim.mjs', import.meta.url));
    const out = execFileSync(process.execPath, [script, 'migrate', '--dry-run', '--db', dbPath], {
      encoding: 'utf8',
      env: {...process.env, JIM_APP_SECRET: SECRET, NOVA_JUGGLEIM: 'pilot'},
      timeout: 30000,
    });
    const rep = JSON.parse(out);
    assert.equal(rep.mode, 'migrate');
    assert.equal(rep.dryRun, true);
    assert.equal(rep.conversations, 0);
    assert.equal(rep.errors.length, 0);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('历史查询：真实 im-server 只返回 sender==target 的单向消息，单聊须双向合并', async () => {
  // 按 2026-11-30 真机实测：from=2/target=4 只回 sender=4 的消息，
  // from=4/target=2 只回 sender=2 的消息；群聊不受影响。
  const store = [
    {msg_id: 'jim-a1', sender_id: '2', target_id: '4', channel: 1, msg_time: 1000, msg_content: 'a'},
    {msg_id: 'jim-b1', sender_id: '4', target_id: '2', channel: 1, msg_time: 2000, msg_content: 'b'},
    {msg_id: 'jim-g1', sender_id: '2', target_id: 'g1', channel: 2, msg_time: 3000, msg_content: 'g'},
  ];
  const calls = [];
  const json = (o, status = 200) => ({ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(o)});
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith('/')) return {ok: true, status: 200, text: async () => 'ok-ok'};
    if (u.includes('/hismsgs/query')) {
      const q = new URL(u).searchParams;
      const from = q.get('from_id'), target = q.get('target_id'), ch = Number(q.get('channel_type')) || 1;
      // 真实行为：单聊只返回 sender_id == target_id 的消息；群聊返回该群的全部消息
      const rows = store.filter((m) => m.channel === ch && (ch === 2
        ? m.target_id === target
        : m.sender_id === target && m.target_id === from));
      return json({code: 0, msg: 'success', data: [{msgs: rows, is_finished: true}]});
    }
    return json({code: 0, msg: 'success', data: {}});
  };
  const srv = withEnv({NOVA_JUGGLEIM: 'pilot', JIM_APP_KEY: 'nova', JIM_APP_SECRET: SECRET}, () =>
    createApp({...ADMIN, juggleimFetch: fetchImpl}));
  const base = await listen(srv);
  try {
    const dm = await srv.juggleim.queryHistory({fromId: '2', targetId: '4', channelType: 1, start: 0, count: 50, order: 0});
    assert.equal(dm.ok, true, JSON.stringify(dm));
    assert.deepEqual(dm.msgs.map((m) => m.msg_id).sort(), ['jim-a1', 'jim-b1']);
    // order=0 降序：最新在前
    assert.equal(dm.msgs[0].msg_id, 'jim-b1');
    const dmAsc = await srv.juggleim.queryHistory({fromId: '2', targetId: '4', channelType: 1, start: 0, count: 50, order: 1});
    assert.equal(dmAsc.msgs[0].msg_id, 'jim-a1');
    // 群聊只查一次
    const before = calls.filter((u) => u.includes('/hismsgs/query')).length;
    const g = await srv.juggleim.queryHistory({fromId: '2', targetId: 'g1', channelType: 2, start: 0, count: 50, order: 0});
    assert.equal(g.ok, true);
    assert.deepEqual(g.msgs.map((m) => m.msg_id), ['jim-g1']);
    assert.equal(calls.filter((u) => u.includes('/hismsgs/query')).length, before + 1);
  } finally { srv.close(); }
});
