// 派驻等级清零修复（迁移 102，主聊 2026-12-03 15:06 派单“是 bug 就修掉”）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-dispatch-level.test.mjs（:memory: 库，不碰线上）
// 覆盖：①取消派驻再派回同一家店保留等级 + 恢复 assigned_at；②直接改派他店清零 + 重计 assigned_at；
// ③取消后改派他店清零；④在岗时重派同店不动；⑤last_shop 随每次取消刷新（派回他店后取消再派回，恢复他店时间）。
// 口径：契约 V1.4 §C/§H④——换店清零，派回同店保留。林小满 餐饮域，快餐店/甜品店同域（甜品店用 SQL 直接插店行，绕过 20 级开店门）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起，冻结。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;

let srv, base, seq = 0;
const idem = () => 'idem-' + (++seq) + '-' + nowMs;
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1', clock});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const regUser = async (n) => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'disp_user' + n, email: 'disp' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const staffRow = (uid, key) => db().prepare('SELECT * FROM game_staff WHERE user_id=? AND staff_key=?').get(uid, key);
const setDispatch = (uid, key, level, at) => db().prepare('UPDATE game_staff SET dispatch_level=?, assigned_at=? WHERE user_id=? AND staff_key=?').run(level, at, uid, key);
const openShop = (uid, key) => db().prepare('INSERT INTO game_shops(user_id,shop_key,level,unlocked_at,accrued_cash,accrued_updated_at) VALUES(?,?,?,?,?,?)').run(uid, key, 1, nowMs, 0, nowMs);
const assign = (tok, key, shop) => call('POST', '/api/game/staff/assign', {staff_key: key, shop_key: shop, idem_key: idem()}, tok);

test('① 取消派驻再派回同一家店：等级保留 + assigned_at 恢复 + last_* 清掉', async () => {
  const {tok, uid} = await regUser(1);
  const t0 = nowMs - 5 * DAY; // 5 天前派驻（assigned_at 过去值，冻结时钟下才能分辨“恢复”与“重计”）
  setDispatch(uid, 'linxiaoman', 5, t0);
  const off = await assign(tok, 'linxiaoman', null);
  assert.equal(off.s, 200, JSON.stringify(off.j));
  assert.equal(off.j.assigned_shop_key, null);
  assert.equal(off.j.dispatch_level, 5, '取消派驻本身不碰等级');
  let row = staffRow(uid, 'linxiaoman');
  assert.equal(row.last_shop_key, 'fastfood', '取消时记原店');
  assert.equal(row.last_assigned_at, t0, '取消时记原派驻时间');
  const back = await assign(tok, 'linxiaoman', 'fastfood');
  assert.equal(back.s, 200, JSON.stringify(back.j));
  assert.equal(back.j.dispatch_level, 5, '派回同店保留 5 级（旧 bug 会清 0）');
  row = staffRow(uid, 'linxiaoman');
  assert.equal(row.assigned_shop_key, 'fastfood');
  assert.equal(row.assigned_at, t0, '派回恢复原 assigned_at，不是 now');
  assert.equal(row.last_shop_key, null, '派驻成功清掉 last_*');
  assert.equal(row.last_assigned_at, null);
});

test('② 直接改派他店（同域甜品店）：等级清 0 + assigned_at 重计为 now + last_* 为空', async () => {
  const {tok, uid} = await regUser(2);
  openShop(uid, 'dessert');
  const t0 = nowMs - 5 * DAY;
  setDispatch(uid, 'linxiaoman', 5, t0);
  const mv = await assign(tok, 'linxiaoman', 'dessert');
  assert.equal(mv.s, 200, JSON.stringify(mv.j));
  assert.equal(mv.j.dispatch_level, 0, '改派他店清零（设计如此）');
  const row = staffRow(uid, 'linxiaoman');
  assert.equal(row.assigned_shop_key, 'dessert');
  assert.equal(row.assigned_at, nowMs, '改派重计 assigned_at 为 now');
  assert.equal(row.last_shop_key, null);
});

test('③ 取消后改派他店：等级清 0（last_shop 是快餐，目标是甜品，不算同店）', async () => {
  const {tok, uid} = await regUser(3);
  openShop(uid, 'dessert');
  setDispatch(uid, 'linxiaoman', 5, nowMs - 5 * DAY);
  const off = await assign(tok, 'linxiaoman', null);
  assert.equal(off.s, 200, JSON.stringify(off.j));
  assert.equal(staffRow(uid, 'linxiaoman').last_shop_key, 'fastfood');
  const mv = await assign(tok, 'linxiaoman', 'dessert');
  assert.equal(mv.s, 200, JSON.stringify(mv.j));
  assert.equal(mv.j.dispatch_level, 0, '取消后去他店仍清零');
  const row = staffRow(uid, 'linxiaoman');
  assert.equal(row.assigned_at, nowMs);
  assert.equal(row.last_shop_key, null, '换店后旧 last_* 清掉');
});

test('④ 在岗重派同店不动；⑤ last_shop 随每次取消刷新（去甜品店后取消再派回，恢复甜品店时间）', async () => {
  const {tok, uid} = await regUser(4);
  openShop(uid, 'dessert');
  const t0 = nowMs - 5 * DAY;
  setDispatch(uid, 'linxiaoman', 5, t0);
  // ④ 在岗重派同店：等级与时间都不动
  const same = await assign(tok, 'linxiaoman', 'fastfood');
  assert.equal(same.s, 200, JSON.stringify(same.j));
  assert.equal(same.j.dispatch_level, 5);
  assert.equal(staffRow(uid, 'linxiaoman').assigned_at, t0);
  // 改派甜品店（清零），再把甜品店时间 SQL 改成另一个过去值，取消，派回甜品店应恢复该值
  const mv = await assign(tok, 'linxiaoman', 'dessert');
  assert.equal(mv.j.dispatch_level, 0);
  const t1 = nowMs - 2 * DAY;
  setDispatch(uid, 'linxiaoman', 0, t1);
  const off = await assign(tok, 'linxiaoman', null);
  assert.equal(off.s, 200, JSON.stringify(off.j));
  let row = staffRow(uid, 'linxiaoman');
  assert.equal(row.last_shop_key, 'dessert', 'last_shop 已刷新成甜品店（不是快餐）');
  assert.equal(row.last_assigned_at, t1);
  const back = await assign(tok, 'linxiaoman', 'dessert');
  assert.equal(back.s, 200, JSON.stringify(back.j));
  assert.equal(back.j.dispatch_level, 0, '甜品店本就是 0 级，恢复后仍 0');
  row = staffRow(uid, 'linxiaoman');
  assert.equal(row.assigned_at, t1, '派回甜品店恢复甜品店时间 t1');
  assert.equal(row.last_shop_key, null);
});
