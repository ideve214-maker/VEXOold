// 自动研发 V1（auto-rd-v1.md，主聊 2026-12-02 23:10 派单，全按建议值）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-auto-rd.test.mjs（:memory: 库，不碰线上）
// 覆盖：①无卡不可用（available=false，拨时间也不按压）；②月卡 5 分钟/次、年卡 3 分钟/次（懒结算补算）；
// ③开关关掉不按压、重开不补算关着期间；④钞票不够停、不透支；⑤每日上限 120（手动+自动共享硬上限，
//    到上限手动返 PRESS_DAILY_CAP、自动 0 次）；⑥自动按压满 120 升关；⑦手动 100 + 自动补到 120。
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
const press = (tok, key) => call('POST', '/api/game/levels/press', {idem_key: key || idem()}, tok);
const switchRd = (tok, on) => call('POST', '/api/game/levels/auto-rd', {on, idem_key: idem()}, tok);
const giveMonthly = uid => setProfile(uid, {monthly_expires_at: nowMs + 30 * DAY});
const giveYearly = uid => setProfile(uid, {yearly_expires_at: nowMs + 365 * DAY});
const giveCash = (uid, n) => setProfile(uid, {cash: n});

test('无卡：auto_rd.available=false，拨时间也不按压', async () => {
  const {tok, uid} = await regUser(1);
  giveCash(uid, 100000);
  const l1 = await levels(tok);
  assert.equal(l1.s, 200, JSON.stringify(l1.j));
  assert.equal(l1.j.auto_rd.available, false);
  assert.equal(l1.j.auto_rd.enabled, true, '开关默认开');
  assert.equal(l1.j.auto_rd.interval_sec, 0);
  assert.equal(l1.j.auto_rd.presses_limit, 120);
  advance(60 * 60 * 1000);
  const l2 = await levels(tok);
  assert.equal(l2.j.factories[0].presses, 0, '无卡不自动按压');
  assert.equal(prof(uid).cash, 100000);
});

test('月卡 5 分钟/次：首次锚定不补算，5 分钟 1 次，不到间隔不按', async () => {
  const {tok, uid} = await regUser(2);
  giveCash(uid, 100000);
  giveMonthly(uid);
  const l1 = await levels(tok);
  assert.equal(l1.j.auto_rd.available, true);
  assert.equal(l1.j.auto_rd.interval_sec, 300);
  assert.equal(l1.j.factories[0].presses, 0, '首次 tick 只锚定');
  advance(4 * 60 * 1000);
  assert.equal((await levels(tok)).j.factories[0].presses, 0, '4 分钟不到间隔');
  advance(60 * 1000);
  const l2 = await levels(tok);
  assert.equal(l2.j.factories[0].presses, 1, '满 5 分钟按 1 次');
  assert.equal(l2.j.auto_rd.presses_today, 1);
  assert.equal(matCount(uid, 'partner_exp'), 1, '第 1 次费用 1，伙伴经验 max(1,min(30,0))=1');
  assert.ok(prof(uid).cash < 100000, '扣了按压费');
  advance(10 * 60 * 1000);
  const l3 = await levels(tok);
  assert.equal(l3.j.factories[0].presses, 3, '再 10 分钟补 2 次');
  assert.equal(l3.j.auto_rd.presses_today, 3);
});

test('年卡 3 分钟/次：比月卡快，双卡取年卡间隔', async () => {
  const {tok, uid} = await regUser(3);
  giveCash(uid, 100000);
  giveYearly(uid);
  giveMonthly(uid);
  const l1 = await levels(tok);
  assert.equal(l1.j.auto_rd.interval_sec, 180, '双卡取年卡 3 分钟');
  advance(3 * 60 * 1000);
  assert.equal((await levels(tok)).j.factories[0].presses, 1);
  advance(3 * 60 * 1000);
  assert.equal((await levels(tok)).j.factories[0].presses, 2);
});

test('开关：关掉不按压，重开不补算关着期间', async () => {
  const {tok, uid} = await regUser(4);
  giveCash(uid, 100000);
  giveMonthly(uid);
  await levels(tok); // 锚定
  advance(5 * 60 * 1000);
  assert.equal((await levels(tok)).j.factories[0].presses, 1);
  const off = await switchRd(tok, false);
  assert.equal(off.s, 200, JSON.stringify(off.j));
  assert.equal(off.j.auto_rd.enabled, false);
  advance(30 * 60 * 1000);
  assert.equal((await levels(tok)).j.factories[0].presses, 1, '关着 30 分钟 0 次');
  const on = await switchRd(tok, true);
  assert.equal(on.j.auto_rd.enabled, true);
  advance(5 * 60 * 1000);
  assert.equal((await levels(tok)).j.factories[0].presses, 2, '重开只按 1 次，不补算关着的 6 次');
});

test('钞票不够：自动停，不透支；有钱后恢复', async () => {
  const {tok, uid} = await regUser(5);
  giveMonthly(uid);
  giveCash(uid, 0);
  await levels(tok); // 锚定
  advance(15 * 60 * 1000);
  const l1 = await levels(tok);
  assert.equal(l1.j.factories[0].presses, 0, '0 钞票 0 次');
  assert.equal(prof(uid).cash, 0, '不透支');
  giveCash(uid, 100000);
  advance(5 * 60 * 1000);
  assert.equal((await levels(tok)).j.factories[0].presses, 1, '有钱后恢复按压');
});

test('每日上限 120：手动到 120 后手动返 PRESS_DAILY_CAP、自动 0 次', async () => {
  const {tok, uid} = await regUser(6);
  giveCash(uid, 1000000);
  giveMonthly(uid);
  await levels(tok); // 锚定（不按压）
  for (let i = 1; i <= 120; i++) {
    const r = await press(tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  const over = await press(tok);
  assert.equal(over.s, 400, JSON.stringify(over.j));
  assert.equal(over.j.error.code, 'PRESS_DAILY_CAP');
  advance(60 * 60 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].level, 2, '120 次升 1 级');
  assert.equal(l.j.factories[0].presses, 0);
  assert.equal(l.j.auto_rd.presses_today, 120, '当日流水 120，自动 0 次');
});

test('自动按压满 120 升关（10 小时一次补算）', async () => {
  const {tok, uid} = await regUser(7);
  giveCash(uid, 100000);
  giveMonthly(uid);
  await levels(tok); // 锚定
  advance(10 * 60 * 60 * 1000);
  const l = await levels(tok);
  assert.equal(l.j.factories[0].level, 2, '120 次自动按压升 1 级');
  assert.equal(l.j.factories[0].presses, 0);
  assert.equal(l.j.auto_rd.presses_today, 120);
  assert.equal(matCount(uid, 'partner_exp'), 120, 'L1 每次费用 <1000，伙伴经验每次 1');
});

test('手动 100 + 自动补到 120：共享上限', async () => {
  const {tok, uid} = await regUser(8);
  giveCash(uid, 1000000);
  giveMonthly(uid);
  await levels(tok); // 锚定
  for (let i = 1; i <= 100; i++) {
    const r = await press(tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  advance(150 * 60 * 1000); // 应到 30 次，只剩 20 个名额；第 120 次升关、按压清零
  const l = await levels(tok);
  assert.equal(l.j.factories[0].level, 2, '手动 100 + 自动 20 = 120，升 1 级');
  assert.equal(l.j.factories[0].presses, 0, '满 120 次升关清零');
  assert.equal(l.j.auto_rd.presses_today, 120);
  assert.equal((await press(tok)).j.error.code, 'PRESS_DAILY_CAP', '到上限后手动也按不动');
});
