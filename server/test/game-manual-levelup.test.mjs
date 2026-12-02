// 手动身份升级（用户 2026-12-02 23:44 决定⑧，Q8：资料页「可升级」按钮的口）。
// 与 mock levelUp() 同规则：单次只升 1 级，双门槛（阅历 ≥ 单级费用 且 纯店赚速 ≥ 门槛），
// 扣该级费用、余数留到下一级；30 级称号「百货传奇」+ 换装第 6 套（与 computeLevelUp 同规则）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-manual-levelup.test.mjs（:memory: 库，不碰线上）
// 覆盖：①阅历不足 EXP_SHORT；②赚速不足 EPS_SHORT；③L1→2 全过（形状与 mock 一致）；
//       ④单次只升 1 级（第二按重验门槛，不双扣）；⑤30 级称号 + 换装到账；⑥已满级 LEVEL_MAX；
//       ⑦重放不双升；⑧读档自动升现状（profile() 的 refreshIdentity 会抢先把双达标玩家升掉——
//       这是既有 §E8 行为，本批不动；按钮在 live 上何时能点到，等主聊定）。
// 注意：regUser 后不要调 GET /api/game/profile（它会触发 refreshIdentity），除非测试本身就是 ⑧。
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
  setProfile(uid, {level: 10, exp: 240}); // L11 费用 240；门槛 ≈3.54/秒，新号赚速 0.5178 不够
  const r = await levelUp(tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'EPS_SHORT');
  assert.equal(r.j.error.message, '赚速不足');
  assert.equal(prof(uid).level, 10, '不升级');
  assert.equal(prof(uid).exp, 240, '不扣阅历');
});

test('L1→2 全过：形状与 mock 一致', async () => {
  const {tok, uid} = await regUser(3);
  setProfile(uid, {exp: 120}); // L2 费用 120；门槛 0.5/秒，新号赚速 0.5178 刚好够
  const r = await levelUp(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.old_level, 1);
  assert.equal(r.j.level, 2);
  assert.equal(r.j.exp, 0, '120 全扣，余 0');
  assert.equal(r.j.cost, 120);
  assert.equal(r.j.unlocked, null, 'L2 无解锁（解锁表只有 1/5/10…级行，与 mock unlockFor(2)=null 一致）');
  assert.equal(r.j.new_title, null);
  assert.equal(prof(uid).level, 2);
  assert.equal(prof(uid).exp, 0);
});

test('单次只升 1 级：第二按重验门槛，不双扣', async () => {
  const {tok, uid} = await regUser(4);
  setProfile(uid, {exp: 240}); // 够 L2 + L3 两级费用
  const first = await levelUp(tok);
  assert.equal(first.s, 200, JSON.stringify(first.j));
  assert.equal(first.j.level, 2);
  assert.equal(first.j.exp, 120, '只扣一级费用');
  const second = await levelUp(tok);
  assert.equal(second.s, 400, JSON.stringify(second.j));
  assert.equal(second.j.error.code, 'EPS_SHORT', 'L3 门槛 0.55/秒 > 新号赚速 0.5178');
  assert.equal(prof(uid).level, 2);
  assert.equal(prof(uid).exp, 120, '第二按不扣');
});

test('30 级：称号「百货传奇」+ 换装第 6 套到账', async () => {
  const {tok, uid} = await regUser(5);
  setProfile(uid, {level: 29, exp: 360}); // L30 费用 360；门槛 ≈43.26/秒
  setShops(uid, 20); // 6 店 20 级，赚速远超门槛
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
  setProfile(uid, {exp: 120});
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

test('读档自动升现状：双达标玩家调 profile() 即升掉（既有行为，本批不动）', async () => {
  const {tok, uid} = await regUser(8);
  setProfile(uid, {exp: 120}); // L2 双达标（费用 120、门槛 0.5、新号赚速 0.5178）
  const p = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p.s, 200, JSON.stringify(p.j));
  assert.equal(p.j.identity.level, 2, '读档时 refreshIdentity 已自动升到 2 级');
  assert.equal(p.j.identity.exp, 0, '费用已扣');
  assert.equal(prof(uid).level, 2);
});
