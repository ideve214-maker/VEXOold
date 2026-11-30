// m7r14 notifkit 阶段 1：push() 先写本站收件箱，再（异步）调 notifkit 发出。
// 不可用/未配置/开关关掉时都不阻塞收件箱；配置缺失时启动不崩。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const ADMIN = {adminUsername: 'nk_admin', adminPassword: 'NkPassw0rd1'};

async function listen(app) {
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  return 'http://127.0.0.1:' + app.address().port;
}
const call = async (base, m, p, body, tok) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function makeStub({fail = false, hang = false} = {}) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({url: String(url), opts});
    if (hang) return new Promise(() => {});
    if (fail) throw new Error('boom');
    const u = String(url);
    if (u.endsWith('/v1/notify')) return {ok: true, status: 202, text: async () => JSON.stringify({messageId: '1-0', notificationId: 'n1'})};
    if (u.includes('/v1/system/health')) return {ok: true, status: 200, text: async () => JSON.stringify({status: 'ok', redis: 'ok', postgres: 'ok'})};
    if (u.includes('/v1/system/metrics')) return {ok: true, status: 200, text: async () => JSON.stringify({queues: {normal: 0}, delivered: 12})};
    if (u.includes('/v1/notifications/logs')) return {ok: true, status: 200, text: async () => JSON.stringify({logs: [{taskId: 't1', templateId: 'nova-notification', channel: 'push', status: 'delivered', timestamp: '2026-11-29T00:00:00.000Z'}]})};
    return {ok: true, status: 200, text: async () => '{}'};
  };
  return {calls, fetchImpl};
}

let seq = 0;
async function seedUser(base) {
  const u = 'nk' + (++seq);
  const r = await call(base, 'POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return {id: r.j.user.id, email: u + '@x.test'};
}
async function seedPair(base) {
  const to = await seedUser(base);
  const from = await seedUser(base);
  return {to, from};
}
async function adminToken(base) {
  const r = await call(base, 'POST', '/api/admin/auth/login', {account: ADMIN.adminUsername, password: ADMIN.adminPassword});
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r.j.token;
}

function withEnv(patch, fn) {
  const prev = {};
  for (const k of Object.keys(patch)) { prev[k] = process.env[k]; process.env[k] = patch[k]; }
  try { return fn(); } finally {
    for (const k of Object.keys(patch)) {
      if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k];
    }
  }
}

test('已配置且开关开：push() 写收件箱，同时调一次 notifkit（幂等键 = dedupeKey）', async () => {
  const stub = makeStub();
  const srv = await withEnv({NOTIFKIT_URL: 'http://127.0.0.1:3000', NOTIFKIT_API_KEY: 'nk_test_key'}, () =>
    createApp({...ADMIN, notifkitFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {to: u, from: a} = await seedPair(base);
    const r = srv.notifications.push(u.id, {kind: 'comment', title: '有人回复你', body: '你好', refType: 'post', refId: 'p1', actorId: a.id, dedupeKey: 'c1'});
    assert.ok(r.notification && r.notification.id, JSON.stringify(r));
    await tick();
    assert.equal(stub.calls.length, 1, JSON.stringify(stub.calls));
    const c = stub.calls[0];
    assert.equal(c.url, 'http://127.0.0.1:3000/v1/notify');
    assert.equal(c.opts.method, 'POST');
    assert.equal(c.opts.headers.Authorization, 'Bearer nk_test_key');
    assert.equal(c.opts.headers['x-idempotency-key'], 'c1');
    const body = JSON.parse(c.opts.body);
    assert.equal(body.template, 'nova-notification');
    assert.deepEqual(body.channels, ['push']);
    assert.equal(body.user.id, 'nova-' + u.id);
    assert.equal(body.user.email, u.email);
    assert.equal(body.data.title, '有人回复你');
    // 收件箱确实写了
    const list = srv.notifications.list({id: u.id}, {});
    assert.equal(list.notifications.length, 1);
    assert.equal(srv.notifkit.status().sent, 1);
  } finally { srv.close(); }
});

test('notifkit 抛错/超时：push() 仍写收件箱、不抛错，计数失败', async () => {
  const stub = makeStub({fail: true});
  const srv = await withEnv({NOTIFKIT_URL: 'http://127.0.0.1:3000', NOTIFKIT_API_KEY: 'nk_test_key'}, () =>
    createApp({...ADMIN, notifkitFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {to: u, from: a} = await seedPair(base);
    const r = srv.notifications.push(u.id, {kind: 'follow', title: '有人关注你', body: '', actorId: a.id});
    assert.ok(r.notification);
    await tick();
    assert.equal(stub.calls.length, 1);
    assert.equal(srv.notifkit.status().sent, 0);
    assert.equal(srv.notifkit.status().failed, 1);
    assert.equal(srv.notifkit.status().lastError, 'boom');
    const list = srv.notifications.list({id: u.id}, {});
    assert.equal(list.notifications.length, 1);
  } finally { srv.close(); }
});

test('超时也一样不阻塞（NOTIFKIT_TIMEOUT_MS=30，挂起的 stub）', async () => {
  const stub = makeStub({hang: true});
  const srv = await withEnv({NOTIFKIT_URL: 'http://127.0.0.1:3000', NOTIFKIT_API_KEY: 'nk_test_key', NOTIFKIT_TIMEOUT_MS: '30'}, () =>
    createApp({...ADMIN, notifkitFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {to: u, from: a} = await seedPair(base);
    const r = srv.notifications.push(u.id, {kind: 'like', title: '有人点赞', body: '', actorId: a.id});
    assert.ok(r.notification);
    await tick(150);
    assert.equal(srv.notifkit.status().failed, 1);
    assert.equal(srv.notifkit.status().lastError, 'timeout');
  } finally { srv.close(); }
});

test('开关关掉（app_flags.notifkit=false）：写收件箱，不调 notifkit', async () => {
  const stub = makeStub();
  const srv = await withEnv({NOTIFKIT_URL: 'http://127.0.0.1:3000', NOTIFKIT_API_KEY: 'nk_test_key'}, () =>
    createApp({...ADMIN, notifkitFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const tok = await adminToken(base);
    const off = await call(base, 'POST', '/api/admin/flags', {notifkit: false}, tok);
    assert.equal(off.s, 200, JSON.stringify(off.j));
    assert.equal(off.j.flags.notifkit, false);
    const {to: u, from: a} = await seedPair(base);
    const r = srv.notifications.push(u.id, {kind: 'comment', title: 't', body: '', actorId: a.id});
    assert.ok(r.notification);
    await tick();
    assert.equal(stub.calls.length, 0);
    assert.equal(srv.notifications.list({id: u.id}, {}).notifications.length, 1);
  } finally { srv.close(); }
});

test('配置缺失：启动不崩，push() 只写收件箱，status 显示未配置', async () => {
  const stub = makeStub();
  const srv = createApp({...ADMIN, notifkitFetch: stub.fetchImpl});
  const base = await listen(srv);
  try {
    assert.equal(srv.notifkit.configured, false);
    const {to: u, from: a} = await seedPair(base);
    const r = srv.notifications.push(u.id, {kind: 'comment', title: 't', body: '', actorId: a.id});
    assert.ok(r.notification);
    await tick();
    assert.equal(stub.calls.length, 0);
    const st = srv.notifkit.status();
    assert.equal(st.configured, false);
    assert.equal(st.enabled, false);
  } finally { srv.close(); }
});

test('重复 push（同一 dedupeKey）：第二次跳过，只调一次 notifkit', async () => {
  const stub = makeStub();
  const srv = await withEnv({NOTIFKIT_URL: 'http://127.0.0.1:3000', NOTIFKIT_API_KEY: 'nk_test_key'}, () =>
    createApp({...ADMIN, notifkitFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    const {to: u, from: a} = await seedPair(base);
    const r1 = srv.notifications.push(u.id, {kind: 'comment', title: 't', body: '', actorId: a.id, dedupeKey: 'dup1'});
    const r2 = srv.notifications.push(u.id, {kind: 'comment', title: 't', body: '', actorId: a.id, dedupeKey: 'dup1'});
    assert.ok(r1.notification);
    assert.equal(r2.skipped, true);
    assert.equal(r2.reason, 'duplicate');
    await tick();
    assert.equal(stub.calls.length, 1);
    assert.equal(srv.notifications.list({id: u.id}, {}).notifications.length, 1);
  } finally { srv.close(); }
});

test('管理端状态接口：已配置时返回计数 + health/metrics/logs；未登录 401', async () => {
  const stub = makeStub();
  const srv = await withEnv({NOTIFKIT_URL: 'http://127.0.0.1:3000/', NOTIFKIT_API_KEY: 'nk_test_key'}, () =>
    createApp({...ADMIN, notifkitFetch: stub.fetchImpl}));
  const base = await listen(srv);
  try {
    assert.equal((await call(base, 'GET', '/api/admin/notifkit/status')).s, 401);
    const tok = await adminToken(base);
    const {to: u, from: a} = await seedPair(base);
    srv.notifications.push(u.id, {kind: 'comment', title: 't', body: '', actorId: a.id});
    await tick();
    const r = await call(base, 'GET', '/api/admin/notifkit/status', null, tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.configured, true);
    assert.equal(r.j.enabled, true);
    assert.equal(r.j.sent, 1);
    assert.equal(r.j.failed, 0);
    assert.equal(r.j.url, 'http://127.0.0.1:3000'); // 末尾斜杠已去掉
    assert.ok(r.j.health && r.j.health.ok, JSON.stringify(r.j.health));
    assert.ok(r.j.metrics && r.j.metrics.ok, JSON.stringify(r.j.metrics));
    assert.ok(r.j.logs && r.j.logs.ok && r.j.logs.rows.length === 1, JSON.stringify(r.j.logs));
    assert.ok(!JSON.stringify(r.j).includes('nk_test_key'), '状态接口不能泄露密钥');
  } finally { srv.close(); }
});

test('管理端状态接口：未配置时仍 200，health/metrics/logs 为 null', async () => {
  const srv = createApp({...ADMIN});
  const base = await listen(srv);
  try {
    const tok = await adminToken(base);
    const r = await call(base, 'GET', '/api/admin/notifkit/status', null, tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.configured, false);
    assert.equal(r.j.enabled, false);
    assert.equal(r.j.health, null);
    assert.equal(r.j.metrics, null);
    assert.equal(r.j.logs, null);
  } finally { srv.close(); }
});
