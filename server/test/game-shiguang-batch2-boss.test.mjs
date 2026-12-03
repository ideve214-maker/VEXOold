// 时光机制第二批 Boss = 奸商对决 V2（V3 §3，用户 2026-12-03 13:10 定）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-shiguang-batch2-boss.test.mjs（:memory: 库，不碰线上）
// 覆盖：①门槛拦住（攻击不够 → DUEL_THRESHOLD，Boss 血不动；能力拉上去 → 2 下打赢）；
// ②边界（能力 1,990 → 攻击 9.95 < 门槛 10 拦住；能力 2,010 → 10.05 刚好通过，10 下打赢）；
// ③新端点 GET /api/game/factory/boss 与 POST /api/game/factory/duel（与旧 Boss 端点同一套行为）；
// ④锚点血量：L2 100、L10 555、L20 1110、L50 2775、L100 3425（门槛 = 血 / 10）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'duel_user' + n, email: 'duel' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const giveCash = (uid, n) => db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(n, uid);
const press = (tok) => call('POST', '/api/game/levels/press', {idem_key: idem()}, tok);
const bossState = (tok) => call('GET', '/api/game/boss', null, tok);
const attack = (tok) => call('POST', '/api/game/boss/attack', {idem_key: idem()}, tok);
// 把林小满拉到指定能力：dispatch_level/star/talent_level/promotions 直接决定 abilityOf
const setAbility = (uid, dispatch, star, talent, promo) =>
  db().prepare('UPDATE game_staff SET dispatch_level=?, star=?, talent_level=?, promotions=? WHERE user_id=?').run(dispatch, star, talent, promo, uid);
// 跳到指定工厂关卡门口（120 次按压就绪）
const jumpToGate = async (tok, uid, level) => {
  db().prepare('UPDATE game_levels SET level=?, presses=119 WHERE user_id=?').run(level, uid);
  const r = await press(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.boss_gate, true, `L${level} 第 120 次应进对决`);
};

test('①门槛拦住：L11 新号攻击 10.55 < 门槛 61.1 → DUEL_THRESHOLD，Boss 血不动；能力拉满 → 2 下打赢', async () => {
  const {tok, uid} = await regUser(1);
  giveCash(uid, 10000000000);
  await jumpToGate(tok, uid, 11);
  const g = await bossState(tok);
  assert.equal(g.j.boss.boss_hp_max, 611, 'L11 血 = 锚点插值 12,210 / 20 → 611');
  assert.equal(g.j.boss.attack_threshold, 61.1, 'L11 门槛 = 611 / 10');
  assert.equal(g.j.boss.max_ability, 2110, '新号最高单人才能力 = 林小满 2,110（2010 + 安琪羁绊 100）');
  assert.equal(g.j.boss.threshold_met, false, '攻击 10.55 < 门槛 61.1');
  const a = await attack(tok);
  assert.equal(a.s, 400, JSON.stringify(a.j));
  assert.equal(a.j.error.code, 'DUEL_THRESHOLD');
  const g2 = await bossState(tok);
  assert.equal(g2.j.boss.boss_hp, 611, '门槛拦住不扣 Boss 血');
  assert.equal(g2.j.boss.status, 'fighting');
  // 能力拉到满级单人 68,600 → 攻击 343（68,500 + 安琪羁绊 100），611 血 2 下打赢
  setAbility(uid, 50, 5, 700, 13);
  const g3 = await bossState(tok);
  assert.equal(g3.j.boss.threshold_met, true);
  assert.equal(g3.j.boss.player_attack, 343);
  const a1 = await attack(tok);
  assert.equal(a1.s, 200, JSON.stringify(a1.j));
  assert.equal(a1.j.status, 'fighting');
  assert.equal(a1.j.boss_hp, Math.round((611 - 343) * 10) / 10);
  const a2 = await attack(tok);
  assert.equal(a2.s, 200, JSON.stringify(a2.j));
  assert.equal(a2.j.status, 'won');
  assert.equal(a2.j.leveled_up, true);
  assert.equal(a2.j.level, 12);
});

// 边界重构（2.3 羁绊）：新号林小满最低能力已是 2,110（2010 + 安琪 100），L1 的 1,990/2,010 边界
// 再也凑不出来；改在 L11 测同一条边界（门槛 61.1）：能力 12,210 → 攻击 61.05 拦住，
// 能力 12,220 → 61.1 刚好通过，611 血 10 下打赢。
test('②边界：能力 12,210 → 攻击 61.05 < 门槛 61.1 拦住；能力 12,220 → 61.1 刚好通过，10 下打赢（L11）', async () => {
  const {tok, uid} = await regUser(2);
  giveCash(uid, 100000);
  // 能力 12,210：（11 + 1）×1000 + 11×10 + 安琪羁绊 100（派驻 11 + 1 星 + 人才 11 级）
  setAbility(uid, 11, 1, 11, 0);
  await jumpToGate(tok, uid, 11);
  const g = await bossState(tok);
  assert.equal(g.j.boss.boss_hp_max, 611, 'L11 血 611');
  assert.equal(g.j.boss.max_ability, 12210);
  assert.equal(g.j.boss.threshold_met, false, '攻击 61.05 < 门槛 61.1（视图 round1 显示 61.1，但精确值不够——max_ability 为准）');
  const a = await attack(tok);
  assert.equal(a.s, 400);
  assert.equal(a.j.error.code, 'DUEL_THRESHOLD');
  // 能力 12,220（派驻 11 + 1 星 + 人才 12 级）→ 攻击 61.1 ≥ 61.1，10 下打赢
  setAbility(uid, 11, 1, 12, 0);
  const g2 = await bossState(tok);
  assert.equal(g2.j.boss.threshold_met, true);
  let last;
  for (let i = 0; i < 10; i++) {
    last = await attack(tok);
    assert.equal(last.s, 200, JSON.stringify(last.j));
  }
  assert.equal(last.j.status, 'won');
  assert.equal(last.j.leveled_up, true);
});

test('③新端点：GET /api/game/factory/boss 与旧端点一致；POST /api/game/factory/duel 能打赢', async () => {
  const {tok, uid} = await regUser(3);
  giveCash(uid, 100000);
  for (let i = 1; i <= 120; i++) {
    const r = await press(tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  const oldV = await bossState(tok);
  const newV = await call('GET', '/api/game/factory/boss', null, tok);
  assert.equal(newV.s, 200, JSON.stringify(newV.j));
  assert.deepEqual(newV.j, oldV.j, 'factory/boss 与 boss 同一视图');
  let last;
  for (let i = 0; i < 10; i++) {
    last = await call('POST', '/api/game/factory/duel', {idem_key: idem()}, tok);
    assert.equal(last.s, 200, JSON.stringify(last.j));
  }
  assert.equal(last.j.status, 'won');
  assert.equal(last.j.leveled_up, true);
  assert.equal(last.j.level, 2);
  // 打赢后 factory/boss 的 boss 为 null（新关卡未到门口）
  const after = await call('GET', '/api/game/factory/boss', null, tok);
  assert.equal(after.j.boss, null);
});

test('④锚点血量：L2 100、L10 555、L20 1110、L50 2775、L100 3425，门槛 = 血 / 10', async () => {
  const anchors = [[2, 100, 10], [10, 555, 55.5], [20, 1110, 111], [50, 2775, 277.5], [100, 3425, 342.5]];
  for (let i = 0; i < anchors.length; i++) {
    const [level, hp, threshold] = anchors[i];
    const {tok, uid} = await regUser(10 + i);
    giveCash(uid, 10000000000);
    setAbility(uid, 50, 5, 700, 13); // 攻击 342.5，过 L100 门槛（342.5）刚好
    await jumpToGate(tok, uid, level);
    const g = await bossState(tok);
    assert.equal(g.j.boss.boss_hp_max, hp, `L${level} Boss 血`);
    assert.equal(g.j.boss.attack_threshold, threshold, `L${level} 门槛`);
    assert.equal(g.j.boss.threshold_met, true, `L${level} 攻击 342.5 ≥ 门槛 ${threshold}`);
  }
});
