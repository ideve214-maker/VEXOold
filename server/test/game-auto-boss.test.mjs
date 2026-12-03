// 年卡自动打 Boss（2026-12-03 用户定：年卡自动闯关，月卡不动）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-auto-boss.test.mjs（:memory: 库，不碰线上）
// 覆盖：①年卡到门自动打（1 秒 1 次，复用 bossAttack 奸商对决 V2 口径，Boss 血掉、打赢升关、自动续按）；
// ②月卡到门照旧停住（paused_reason boss_gate）；③攻击力未达门槛停住（boss_threshold）；
// ④玩家血归零停住（boss_stuck），手动进 Boss 战回血后自动续打；⑤state() 主界面读也带自动打 Boss 态。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。L1 Boss 血 100，种子人才林小满能力 2010 → 攻击 10.05，10 次打赢。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;
const advance = ms => { nowMs += ms; };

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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'ab_user' + n, email: 'ab' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const setProfile = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_profiles SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const levels = tok => call('GET', '/api/game/levels', null, tok);
const state = tok => call('GET', '/api/game/state', null, tok);
const attack = tok => call('POST', '/api/game/boss/attack', {idem_key: idem()}, tok);
const enter = tok => call('POST', '/api/game/boss/enter', {idem_key: idem()}, tok);
const giveMonthly = uid => setProfile(uid, {monthly_expires_at: nowMs + 30 * DAY});
const giveYearly = uid => setProfile(uid, {yearly_expires_at: nowMs + 365 * DAY});
const giveCash = (uid, n) => setProfile(uid, {cash: n});
// 林小满砍能力：dispatch 0 + talent 0 → 能力 (0+1)×1000 = 1000 → 攻击 5 < L1 门槛 10
const nerfLinXiaoman = uid => db().prepare("UPDATE game_staff SET dispatch_level=0, talent_level=0 WHERE user_id=? AND staff_key='linxiaoman'").run(uid);
// Boss 行置残血待死：玩家血 1，计时拨回 20 秒前（下次结算 3 个技能刻 ×2 伤必归零）
const crippleBossRow = uid => db().prepare('UPDATE game_boss_fights SET player_hp=1, last_boss_tick_at=? WHERE user_id=? AND level=1').run(nowMs - 20000, uid);
const toGate = async (tok, uid) => {
  await levels(tok); // 锚定
  advance(120 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].presses, 120, '120 次到 Boss 门');
  assert.equal(l.j.factories[0].boss.status, 'fighting');
  assert.equal(l.j.factories[0].boss.boss_hp, 100);
  return l;
};

test('年卡到门自动打：5 秒打 5 次（Boss 47.3，正在自动打）；不拨时间再读不动；再 5 秒打赢升关，自动续按', async () => {
  const {tok, uid} = await regUser(1);
  giveCash(uid, 100000);
  giveYearly(uid);
  await toGate(tok, uid);
  advance(5 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].presses, 120, '打 Boss 不耗按压');
  assert.equal(l.j.factories[0].boss.boss_hp, 47.3, '5 次 × 攻击 10.55，100 → 47.25（2.3 羁绊）');
  assert.equal(l.j.factories[0].boss.player_hp, 101, '5 秒未满 10 秒技能刻，不掉血');
  assert.equal(l.j.auto_rd.auto_fighting_boss, true, '本次读口打了 Boss');
  assert.equal(l.j.auto_rd.paused_reason, null, '能打就不停');
  assert.equal(l.j.auto_rd.boss.boss_hp, 47.3, 'auto_rd 也带 Boss 态');
  const l2 = await levels(tok); // 不拨时间：无应到 tick，不重复打
  assert.equal(l2.j.factories[0].boss.boss_hp, 47.3);
  assert.equal(l2.j.auto_rd.auto_fighting_boss, false, '本轮没打就不标正在打');
  advance(5 * 1000);
  const l3 = await levels(tok);
  assert.equal(l3.j.factories[0].level, 2, '10 次打赢升 1 关');
  assert.equal(l3.j.factories[0].presses, 0, '按压清零');
  assert.equal(l3.j.factories[0].boss, null, 'L2 未到门，无 Boss 行');
  assert.equal(l3.j.auto_rd.boss, null);
  assert.equal(l3.j.auto_rd.auto_fighting_boss, false, '打赢后不在打 Boss');
  advance(60 * 1000);
  const l4 = await levels(tok);
  assert.equal(l4.j.factories[0].level, 2);
  assert.equal(l4.j.factories[0].presses, 60, '打赢后自动续按');
  assert.equal(l4.j.auto_rd.paused_reason, null);
});

test('月卡到门照旧停住：paused_reason boss_gate，Boss 血不动', async () => {
  const {tok, uid} = await regUser(2);
  giveCash(uid, 100000);
  giveMonthly(uid);
  await toGate(tok, uid);
  advance(60 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].presses, 120);
  assert.equal(l.j.factories[0].boss.boss_hp, 100, '月卡一滴血都不打');
  assert.equal(l.j.auto_rd.auto_fighting_boss, false);
  assert.equal(l.j.auto_rd.paused_reason, 'boss_gate');
});

test('年卡攻击力未达门槛：停住 boss_threshold，Boss 血不动；手动打 400 DUEL_THRESHOLD', async () => {
  const {tok, uid} = await regUser(3);
  giveCash(uid, 100000);
  giveYearly(uid);
  await toGate(tok, uid);
  nerfLinXiaoman(uid);
  advance(10 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].presses, 120);
  assert.equal(l.j.factories[0].boss.boss_hp, 100, '门槛未达不扣 Boss 血');
  assert.equal(l.j.auto_rd.auto_fighting_boss, false);
  assert.equal(l.j.auto_rd.paused_reason, 'boss_threshold');
  const a = await attack(tok);
  assert.equal(a.s, 400, JSON.stringify(a.j));
  assert.equal(a.j.error.code, 'DUEL_THRESHOLD');
});

test('年卡玩家血归零：停住 boss_stuck；手动进 Boss 战回血后自动续打赢', async () => {
  const {tok, uid} = await regUser(4);
  giveCash(uid, 100000);
  giveYearly(uid);
  await toGate(tok, uid);
  crippleBossRow(uid);
  advance(10 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].presses, 120);
  assert.equal(l.j.factories[0].boss.status, 'stuck', '技能结算把玩家血打到 0');
  assert.equal(l.j.factories[0].boss.boss_hp, 100, '卡住不打 Boss');
  assert.equal(l.j.auto_rd.auto_fighting_boss, false);
  assert.equal(l.j.auto_rd.paused_reason, 'boss_stuck');
  const e = await enter(tok);
  assert.equal(e.s, 200, JSON.stringify(e.j));
  assert.equal(e.j.reentered, true, '手动进 Boss 战回满玩家血');
  assert.equal(e.j.player_hp, 101);
  advance(10 * 1000);
  const l2 = await levels(tok);
  assert.equal(l2.j.factories[0].level, 2, '回血后自动续打赢，升 1 关');
  assert.equal(l2.j.factories[0].presses, 0);
});

test('state() 主界面读也带自动打 Boss 态（年卡任意界面都按）', async () => {
  const {tok, uid} = await regUser(5);
  giveCash(uid, 100000);
  giveYearly(uid);
  await toGate(tok, uid);
  advance(3 * 1000);
  const st = await state(tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.equal(st.j.auto_rd.auto_fighting_boss, true, '主界面读也自动打了 3 次');
  assert.equal(st.j.auto_rd.boss.boss_hp, 68.4, '3 次 × 10.55，100 → 68.35（2.3 羁绊）');
  assert.equal(st.j.auto_rd.paused_reason, null);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].boss.boss_hp, 68.4, 'state() 的自动打已落库');
});
