// 自动研发 V1（用户 2026-12-02 23:18 原话为准，auto-rd-v1.md 重写版；旧版 5 分钟/3 分钟作废）
// 月卡/年卡都是一秒按一次；年卡只要在线就按（任意界面），月卡必须待在工厂界面才按（离开停）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-auto-rd.test.mjs（:memory: 库，不碰线上）
// 覆盖：①无卡不可用（available=false，拨时间也不按压）；②月卡 1 秒/次（工厂页读才补算，state() 不补算）；
// ③年卡 1 秒/次（工厂页 + 主界面读都补算）；④开关关掉不按压、重开不补算关着期间；
// ⑤钞票不够停、不透支；⑥无每日上限（用户 2026-12-02 23:44 定：120 次是每关的按压数，
// 不是每天的上限；PRESS_DAILY_CAP 已删，每按一次都给经验）；⑦自动按压满 120 到 Boss 门停住；
// ⑧手动 100 + 自动补到门停住，打赢升关后自动续上（Boss 战 V1：满 120 次进 Boss 战，不直接升关）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起，+10h 不跨天，每日上限计数稳定。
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'ard_user' + n, email: 'ard' + n + '@x.test', password: 'Passw0rd123'});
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
const levels = tok => call('GET', '/api/game/levels', null, tok);
const state = tok => call('GET', '/api/game/state', null, tok);
const press = (tok, key) => call('POST', '/api/game/levels/press', {idem_key: key || idem()}, tok);
const switchRd = (tok, on) => call('POST', '/api/game/levels/auto-rd', {on, idem_key: idem()}, tok);
const giveMonthly = uid => setProfile(uid, {monthly_expires_at: nowMs + 30 * DAY});
const giveYearly = uid => setProfile(uid, {yearly_expires_at: nowMs + 365 * DAY});
const giveCash = (uid, n) => setProfile(uid, {cash: n});
const pressesOf = async tok => (await levels(tok)).j.factories[0].presses;
// 奸商对决 V2：打赢当前 Boss（攻击 = 最高单人才能力 / 200，从 boss 视图读）
const killBoss = async (tok, uid) => {
  const fac = (await levels(tok)).j.factories[0];
  const n = Math.ceil(fac.boss.boss_hp_max / fac.boss.player_attack);
  let last;
  for (let i = 0; i < n; i++) {
    last = await call('POST', '/api/game/boss/attack', {idem_key: idem()}, tok);
    assert.equal(last.s, 200, JSON.stringify(last.j));
  }
  assert.equal(last.j.status, 'won');
  assert.equal(last.j.leveled_up, true);
  return last;
};

test('无卡：auto_rd.available=false，拨时间也不按压', async () => {
  const {tok, uid} = await regUser(1);
  giveCash(uid, 100000);
  const l1 = await levels(tok);
  assert.equal(l1.s, 200, JSON.stringify(l1.j));
  assert.equal(l1.j.auto_rd.available, false);
  assert.equal(l1.j.auto_rd.enabled, true, '开关默认开');
  assert.equal(l1.j.auto_rd.interval_sec, 0);
  assert.equal(l1.j.auto_rd.scope, 'none');
  assert.equal(l1.j.auto_rd.presses_limit, undefined, '无每日上限，不再返 presses_limit');
  advance(60 * 60 * 1000);
  const l2 = await levels(tok);
  assert.equal(l2.j.factories[0].presses, 0, '无卡不自动按压');
  assert.equal(prof(uid).cash, 109194, '1h 自动入账 9194（店铺 1994 + 工厂 7200）');
});

test('月卡 1 秒/次：首次锚定不补算，1 秒 1 次；scope=factory', async () => {
  const {tok, uid} = await regUser(2);
  giveCash(uid, 100000);
  giveMonthly(uid);
  const l1 = await levels(tok);
  assert.equal(l1.j.auto_rd.available, true);
  assert.equal(l1.j.auto_rd.interval_sec, 1);
  assert.equal(l1.j.auto_rd.scope, 'factory');
  assert.equal(l1.j.factories[0].presses, 0, '首次 tick 只锚定');
  advance(1000);
  assert.equal(await pressesOf(tok), 1, '1 秒按 1 次');
  advance(4000);
  const l2 = await levels(tok);
  assert.equal(l2.j.factories[0].presses, 5, '再 4 秒补 4 次');
  assert.equal(l2.j.auto_rd.presses_today, 5);
  assert.equal(matCount(uid, 'partner_exp'), 50, 'L1–10 每次 +10，5 次 = 50');
  // 5 秒结算 12（1s 窗 2 + 4s 窗 10）− 按压费 6.0（1+1.1+1.2+1.3+1.4，费随次数递增）= 100006；钞票为浮点，容差
  assert.ok(Math.abs(prof(uid).cash - 100006) < 0.01, '5 秒结算 12 − 按压 6.0 = 100006，实得 ' + prof(uid).cash);
});

test('月卡只在工厂界面按：state() 读不补算，levels() 读才补算', async () => {
  const {tok, uid} = await regUser(3);
  giveCash(uid, 100000);
  giveMonthly(uid);
  await levels(tok); // 锚定
  advance(60 * 1000);
  const st = await state(tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.equal((await levels(tok)).j.factories[0].presses, 60, 'state() 60 秒没按，levels() 一次补 60 次');
});

test('年卡 1 秒/次：工厂页 + 主界面读都补算；scope=anywhere', async () => {
  const {tok, uid} = await regUser(4);
  giveCash(uid, 100000);
  giveYearly(uid);
  giveMonthly(uid);
  const l1 = await levels(tok);
  assert.equal(l1.j.auto_rd.interval_sec, 1);
  assert.equal(l1.j.auto_rd.scope, 'anywhere', '双卡取年卡 anywhere');
  advance(3000);
  assert.equal(await pressesOf(tok), 3);
  advance(3000);
  await state(tok);
  assert.equal(await pressesOf(tok), 6, 'state() 读也补算年卡 3 次');
});

test('开关：关掉不按压，重开不补算关着期间', async () => {
  const {tok, uid} = await regUser(5);
  giveCash(uid, 100000);
  giveMonthly(uid);
  await levels(tok); // 锚定
  advance(5000);
  assert.equal(await pressesOf(tok), 5);
  const off = await switchRd(tok, false);
  assert.equal(off.s, 200, JSON.stringify(off.j));
  assert.equal(off.j.auto_rd.enabled, false);
  advance(30 * 1000);
  assert.equal(await pressesOf(tok), 5, '关着 30 秒 0 次');
  const on = await switchRd(tok, true);
  assert.equal(on.j.auto_rd.enabled, true);
  advance(1000);
  assert.equal(await pressesOf(tok), 6, '重开只按 1 次，不补算关着的 30 次');
});

test('断卡后重开不补算：年卡过期清锚点，再开卡从当前起算', async () => {
  const {tok, uid} = await regUser(10);
  giveCash(uid, 100000);
  giveYearly(uid);
  await levels(tok); // 锚定
  advance(5000);
  assert.equal(await pressesOf(tok), 5);
  db().prepare('UPDATE game_profiles SET yearly_expires_at=NULL WHERE user_id=?').run(uid); // 卡过期
  await levels(tok); // 无卡 tick 清锚点
  advance(10000);
  giveYearly(uid); // 重新开卡
  const l = await levels(tok);
  assert.equal(l.j.auto_rd.presses_today, 5, '断卡期间不补算（只留之前 5 次）');
  assert.equal(matCount(uid, 'partner_exp'), 50);
  advance(3000);
  assert.equal(await pressesOf(tok), 8, '重开卡后从当前起算');
});

test('0 钞票起步：结算收入供按压，不透支；有钱后恢复', async () => {
  const {tok, uid} = await regUser(6);
  giveMonthly(uid);
  giveCash(uid, 0);
  await levels(tok); // 锚定
  advance(15000);
  const l1 = await levels(tok);
  // 自动入账：0 钞票起步，15 秒结算 38（店铺 floor(0.5542×15)=8 + 工厂 30），够按 15 次
  // （费递增 1+1.1+…+2.4=25.5），余 12.5，不透支
  assert.equal(l1.j.factories[0].presses, 15, '15 秒结算 38 够按 15 次');
  assert.ok(Math.abs(prof(uid).cash - 12.5) < 0.01, '收入 38 − 按压 25.5 = 12.5，实得 ' + prof(uid).cash);
  giveCash(uid, 100000);
  advance(1000);
  assert.equal(await pressesOf(tok), 16, '有钱后恢复按压：15 + 1');
});

test('无每日上限：手动 120 到 Boss 门（不升关）、打赢升关后自动继续补算', async () => {
  const {tok, uid} = await regUser(7);
  giveCash(uid, 1000000);
  giveMonthly(uid);
  await levels(tok); // 锚定（不按压）
  let last;
  for (let i = 1; i <= 120; i++) {
    last = await press(tok);
    assert.equal(last.s, 200, JSON.stringify(last.j));
  }
  assert.equal(last.j.boss_gate, true, '第 120 次进 Boss 战，不升关');
  assert.equal(last.j.leveled_up, false);
  const over = await press(tok);
  assert.equal(over.s, 400, '门口再按压 400 BOSS_GATE');
  assert.equal(over.j.error.code, 'BOSS_GATE');
  await killBoss(tok, uid); // 打赢 Boss 升关
  const l0 = await levels(tok);
  assert.equal(l0.j.factories[0].level, 2, '打赢 Boss 升 1 关');
  assert.equal(l0.j.factories[0].presses, 0);
  advance(60 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].level, 2);
  assert.equal(l.j.factories[0].presses, 60, '打赢后自动续上 60 次');
  assert.equal(l.j.auto_rd.presses_today, 180, '当日流水 180（手动 120 + 自动 60），无上限');
  assert.equal(matCount(uid, 'partner_exp'), 1800, 'L1–10 档 180 次 × 10');
});

test('自动按压到 Boss 门停住（120 秒一次补算，2 分钟按完 120 次）；打赢后自动续上', async () => {
  const {tok, uid} = await regUser(8);
  giveCash(uid, 100000);
  giveMonthly(uid);
  await levels(tok); // 锚定
  advance(120 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].level, 1, '120 次自动按压到 Boss 门，不升关');
  assert.equal(l.j.factories[0].presses, 120);
  assert.equal(l.j.factories[0].boss.status, 'fighting');
  assert.equal(l.j.auto_rd.presses_today, 120);
  assert.equal(matCount(uid, 'partner_exp'), 1200, 'L1–10 每次 +10，120 次 = 1200');
  await killBoss(tok, uid);
  const l2 = await levels(tok);
  assert.equal(l2.j.factories[0].level, 2, '打赢 Boss 升 1 级');
  assert.equal(l2.j.factories[0].presses, 0);
  advance(5 * 1000);
  const l3 = await levels(tok);
  assert.equal(l3.j.factories[0].presses, 5, '打赢后自动续上');
});

test('手动 100 + 自动补到 Boss 门：无上限，自动补到 120 停住；打赢升关后自动续上', async () => {
  const {tok, uid} = await regUser(9);
  giveCash(uid, 1000000);
  giveMonthly(uid);
  await levels(tok); // 锚定
  for (let i = 1; i <= 100; i++) {
    const r = await press(tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  advance(150 * 1000); // 应到 150 次：补到 120 建 Boss，剩下 30 次被门拦住
  const l = await levels(tok);
  assert.equal(l.j.factories[0].level, 1, '补到门不升关');
  assert.equal(l.j.factories[0].presses, 120);
  assert.equal(l.j.factories[0].boss.status, 'fighting');
  assert.equal(l.j.auto_rd.presses_today, 120, '手动 100 + 自动 20 = 120');
  assert.equal(matCount(uid, 'partner_exp'), 1200, 'L1–10 档 120 次 × 10');
  await killBoss(tok, uid);
  advance(60 * 1000);
  const l2 = await levels(tok);
  assert.equal(l2.j.factories[0].level, 2);
  assert.equal(l2.j.factories[0].presses, 60, '打赢后自动续上 60 次');
  assert.equal(l2.j.auto_rd.presses_today, 180);
  assert.equal(matCount(uid, 'partner_exp'), 1800);
  const after = await press(tok);
  assert.equal(after.s, 200, JSON.stringify(after.j));
  assert.equal(after.j.presses, 61, '续上后手动仍可按');
});
