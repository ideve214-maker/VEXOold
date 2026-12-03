// 系列活动管理端列表口（主聊 2026-12-03 15:11 派单：GET /api/admin/game/series/events）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-series-events-list.test.mjs（:memory: 库，不碰线上）
// 覆盖：①空表返回 events []、total 0；②保存两条后按 created_at 倒序、7 个字段齐全；
// ③未登录 401、普通用户 403；④只返回已配置的行（未配置的系列不出行）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;
const advance = ms => { nowMs += ms; };

let srv, base, seq = 0, adminTok, tok;
const idem = () => 'idem-' + (++seq) + '-' + nowMs;
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1', clock});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  const login = await call('POST', '/api/admin/auth/login', {username: 'ops_usr', password: 'OpsUsrPass1'});
  assert.equal(login.s, 200, JSON.stringify(login.j));
  adminTok = login.j.token;
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'sev_user1', email: 'sev1@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  tok = reg.j.token;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const list = t => call('GET', '/api/admin/game/series/events', null, t);
const save = (seriesId, status, cap) => call('POST', '/api/admin/game/series/event', {series_id: seriesId, status, daily_cap: cap, idem_key: idem()}, adminTok);

test('① 空表：events []、total 0；未登录 401、普通用户 403', async () => {
  const r = await list(adminTok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.events, []);
  assert.equal(r.j.total, 0);
  assert.equal((await list(null)).s, 401, '未登录 401');
  assert.equal((await list(tok)).s, 403, '普通用户 403');
});

test('② 保存两条：按 created_at 倒序、7 字段齐全、只返回已配置的行', async () => {
  const a = await save('shangwujingying', 'upcoming', 10);
  assert.equal(a.s, 200, JSON.stringify(a.j));
  advance(1000); // 第二条晚 1 秒建，倒序应在前
  const b = await save('zhiyeliren', 'active', 5);
  assert.equal(b.s, 200, JSON.stringify(b.j));
  const r = await list(adminTok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.total, 2);
  assert.equal(r.j.events.length, 2);
  assert.equal(r.j.events[0].series_id, 'zhiyeliren', '后建的在前（created_at 倒序）');
  assert.equal(r.j.events[1].series_id, 'shangwujingying');
  assert.deepEqual(Object.keys(r.j.events[0]).sort(), ['created_at', 'daily_cap', 'ends_at', 'series_id', 'starts_at', 'status', 'updated_at'].sort(), '7 个字段齐全不多不少');
  assert.equal(r.j.events[0].status, 'active');
  assert.equal(r.j.events[0].daily_cap, 5);
  assert.equal(r.j.events[1].status, 'upcoming');
  assert.equal(r.j.events[1].daily_cap, 10);
  assert.ok(r.j.events[0].created_at > r.j.events[1].created_at, 'created_at 倒序');
  assert.ok(r.j.events[0].starts_at != null && r.j.events[0].ends_at > r.j.events[0].starts_at, '默认 7 天窗口');
  // 未配置的系列不出行：14 系只配了 2 个
  assert.ok(!r.j.events.some(e => e.series_id === 'guofeng'), '未配置的系列无行');
});

test('③ 更新同一系列不新增行（upsert 同 series_id，total 不变）', async () => {
  const before = await list(adminTok);
  const u = await save('shangwujingying', 'active', 3);
  assert.equal(u.s, 200, JSON.stringify(u.j));
  const after = await list(adminTok);
  assert.equal(after.j.total, before.j.total, '更新不新增行');
  const row = after.j.events.find(e => e.series_id === 'shangwujingying');
  assert.equal(row.status, 'active');
  assert.equal(row.daily_cap, 3);
});
