// 手动身份升级（用户 2026-12-02 23:44 决定⑧，Q8：资料页「可升级」按钮的口）。
// 与 mock levelUp() 同规则：单次只升 1 级，双门槛（阅历 ≥ 单级费用 且 纯店赚速 ≥ 门槛），
// 扣该级费用、余数留到下一级；30 级称号「百货传奇」+ 换装第 6 套（与旧 computeLevelUp 同规则）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-manual-levelup.test.mjs（:memory: 库，不碰线上）
// 覆盖：①阅历不足 EXP_SHORT；②赚速不足 EPS_SHORT；③L1→2 全过（形状与 mock 一致）；
//       ④单次只升 1 级（第二按重验门槛，不双扣）；⑤30 级称号 + 换装到账；⑥已满级 LEVEL_MAX；
//       ⑦重放不双升；⑧(C) 双达标调 profile() 不再升、点了本口才升；⑨(C) 连点多级；
//       ⑩(C) 入账阅历不升（工厂第 20 次按压 +10 阅历，双达标仍不升，点了本口才升）。
// 注意：(C) 2026-12-03 主聊定——两条自动升全拿掉，grantExp 只加阅历、读档不再升；
//       升级只走本口。regUser 的 GET profile 现在是安全的（不再抢升）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;

let srv, base, seq = 0;
const idem = () => 'idem-lvup-' + (++seq) + '-' + nowMs;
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'lvup_user' + n, email: 'lvup' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const prof = uid => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const setProfile = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_profiles SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const levelUp = (tok, key) => call('POST', '/api/game/identity/level-up', {idem_key: key || idem()}, tok);
const press = (tok, key) => call('POST', '/api/game/levels/press', {idem_key: key || idem()}, tok);
const setPresses = (uid, n) => {
  db().prepare("UPDATE game_levels SET presses=? WHERE user_id=? AND factory_key='factory_1'").run(n, uid);
};
const setShops = (uid, level) => {
  for (const k of ['fastfood', 'supermarket', 'clothing', 'toy', 'dessert', 'beauty']) {
    db().prepare('INSERT OR REPLACE INTO game_shops(user_id,shop_key,level,unlocked_at,accrued_cash,accrued_updated_at) VALUES(?,?,?,?,0,?)').run(uid, k, level, nowMs, nowMs);
  }
};

test('阅历不足 EXP_SHORT：不扣费、不升级', async () => {
  const {tok, uid} = await regUser(1);
  const r = await levelUp(tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'EXP_SHORT');
  assert.equal(r.j.error.message, '阅历不足');
  assert.equal(prof(uid).level, 1);
  assert.equal(prof(uid).exp, 0);
});

test('赚速不足 EPS_SHORT：不扣阅历、不升级', async () => {
  const {tok, uid} = await regUser(2);
  setProfile(uid, {level: 10, exp: 780}); // L11 费用 780；门槛 ≈3.54/秒，新号赚速 0.5178 不够
  const r = await levelUp(tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'EPS_SHORT');
  assert.equal(r.j.error.message, '赚速不足');
  assert.equal(prof(uid).level, 10, '不升级');
  assert.equal(prof(uid).exp, 780, '不扣阅历');
});

test('L1→2 全过：形状与 mock 一致', async () => {
  const {tok, uid} = await regUser(3);
  setProfile(uid, {exp: 60}); // L2 费用 60；门槛 0.5/秒，新号赚速 0.5178 刚好够
  const r = await levelUp(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.old_level, 1);
  assert.equal(r.j.level, 2);
  assert.equal(r.j.exp, 0, '60 全扣，余 0');
  assert.equal(r.j.cost, 60);
  assert.equal(r.j.unlocked, null, 'L2 无解锁（解锁表只有 1/5/10…级行，与 mock unlockFor(2)=null 一致）');
  assert.equal(r.j.new_title, null);
  assert.equal(prof(uid).level, 2);
  assert.equal(prof(uid).exp, 0);
});

test('单次只升 1 级：第二按重验门槛，不双扣', async () => {
  const {tok, uid} = await regUser(4);
  setProfile(uid, {exp: 200}); // 够 L2 + L3 + L4 三级费用
  const first = await levelUp(tok);
  assert.equal(first.s, 200, JSON.stringify(first.j));
  assert.equal(first.j.level, 2);
  assert.equal(first.j.exp, 140, '只扣一级费用');
  // 人才项加入后新号赚速 0.5524 已过 L3 门 0.55，第二按也能升（旧期望 EPS_SHORT 作废）
  const second = await levelUp(tok);
  assert.equal(second.s, 200, JSON.stringify(second.j));
  assert.equal(second.j.level, 3);
  assert.equal(second.j.exp, 80, '只扣一级费用');
  const third = await levelUp(tok);
  assert.equal(third.s, 400, JSON.stringify(third.j));
  assert.equal(third.j.error.code, 'EPS_SHORT', 'L4 门槛 0.61/秒 > 新号赚速 0.5524');
  assert.equal(prof(uid).level, 3);
  assert.equal(prof(uid).exp, 80, '第三按不扣');
});

test('30 级：称号「百货传奇」+ 换装第 6 套到账', async () => {
  const {tok, uid} = await regUser(5);
  setProfile(uid, {level: 29, exp: 7620}); // L30 费用 7620；门槛 ≈43.26/秒
  setShops(uid, 20); // 6 店 20 级，赚速远超门槛
  const pre = await call('GET', '/api/game/profile', null, tok);
  assert.equal(pre.j.identity.level, 29, '(C) 29 级双达标读档不升');
  const r = await levelUp(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.level, 30);
  assert.equal(r.j.exp, 0);
  assert.equal(r.j.new_title, '百货传奇');
  assert.match(r.j.unlocked, /宴会系统/);
  assert.equal(matCount(uid, 'title:百货传奇'), 1, '称号进材料标记');
  assert.equal(matCount(uid, 'outfit:6'), 1, '换装第 6 套进材料标记');
});

test('已满级 LEVEL_MAX', async () => {
  const {tok, uid} = await regUser(6);
  setProfile(uid, {level: 100, exp: 999999});
  const r = await levelUp(tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'LEVEL_MAX');
  assert.equal(r.j.error.message, '已满级');
  assert.equal(prof(uid).level, 100);
});

test('重放不双升', async () => {
  const {tok, uid} = await regUser(7);
  setProfile(uid, {exp: 60});
  const k = 'idem-lvup-replay-' + uid;
  const first = await levelUp(tok, k);
  assert.equal(first.s, 200, JSON.stringify(first.j));
  const again = await levelUp(tok, k);
  assert.equal(again.s, 200, JSON.stringify(again.j));
  assert.equal(again.j.idempotent, true, '重放返缓存');
  assert.equal(again.j.level, 2);
  assert.equal(prof(uid).level, 2, '只升一级');
  assert.equal(prof(uid).exp, 0, '只扣一次');
});

test('(C) 双达标调 profile() 不再升、点了本口才升', async () => {
  const {tok, uid} = await regUser(8);
  setProfile(uid, {exp: 60}); // L2 双达标（费用 60、门槛 0.5、新号赚速 0.5178）
  const p = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p.s, 200, JSON.stringify(p.j));
  assert.equal(p.j.identity.level, 1, '读档不再自动升');
  assert.equal(p.j.identity.exp, 60, '阅历不扣');
  assert.equal(prof(uid).level, 1);
  const r = await levelUp(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.level, 2, '点了本口才升');
  assert.equal(r.j.exp, 0);
  assert.equal(prof(uid).level, 2);
});

test('(C) 连点多级：每次 1 级、读档不插队', async () => {
  const {tok, uid} = await regUser(9);
  setProfile(uid, {exp: 120}); // 够 L2 + L3 两级费用
  setShops(uid, 2); // 6 店 2 级，赚速远超 L3 门槛 0.55
  const first = await levelUp(tok);
  assert.equal(first.s, 200, JSON.stringify(first.j));
  assert.equal(first.j.level, 2);
  assert.equal(first.j.exp, 60, '只扣一级费用');
  const mid = await call('GET', '/api/game/profile', null, tok);
  assert.equal(mid.j.identity.level, 2, '两次点击之间读档不升');
  const second = await levelUp(tok);
  assert.equal(second.s, 200, JSON.stringify(second.j));
  assert.equal(second.j.level, 3, '第二按升到 3 级');
  assert.equal(second.j.exp, 0, '余数扣完');
  const third = await levelUp(tok);
  assert.equal(third.s, 400, JSON.stringify(third.j));
  assert.equal(third.j.error.code, 'EXP_SHORT', '阅历用完不再升');
  assert.equal(prof(uid).level, 3);
});

test('(C) 入账阅历不升：第 20 次按压 +10 阅历，双达标仍不升', async () => {
  const {tok, uid} = await regUser(10);
  setProfile(uid, {exp: 55, cash: 100000}); // 再得 10 阅历即达 L2 费用 60（55 + 10 = 65，余 5）
  await call('GET', '/api/game/levels', null, tok); // 建工厂行
  setPresses(uid, 19);
  const pr = await press(tok);
  assert.equal(pr.s, 200, JSON.stringify(pr.j));
  assert.equal(pr.j.presses, 20);
  assert.equal(pr.j.exp_gained, 10, '第 20 次按压入账 +10 阅历');
  assert.equal(prof(uid).exp, 65, '阅历已入账');
  assert.equal(prof(uid).level, 1, 'grantExp 入账不升');
  const r = await levelUp(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.level, 2, '点了本口才升');
  assert.equal(r.j.exp, 5, '65 − 60 = 5 余下');
});
