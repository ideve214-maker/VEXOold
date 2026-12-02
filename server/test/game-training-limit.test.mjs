// 特训每日上限（用户 2026-12-02 23:44 决定⑦：每人每天 5 次培训按压；mock 同口径——
// 计数在玩家身上，不按伙伴分；training-system-proposal-v1.md 里“每天最多 120 次按压给经验”
// 是旧口径，已被决定⑥作废，本批只做 5 次/天这一条）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-training-limit.test.mjs（:memory: 库，不碰线上）
// 覆盖：① 5 次特训全过（感悟各扣 1、经验翻倍、training_used_today 1..5、training_left 4..0、levels() 段同步）；
//       ② 第 6 次 400 TRAINING_DAILY_LIMIT（不扣费、不耗感悟、按压数不动；普通按压照常）；
//       ③ 换上海日后计数重置；④ 门口优先：120 次门口特训按压返 BOSS_GATE（不是 LIMIT）；
//       ⑤ 自动研发从不特训（月卡 tick 后计数仍 0）；⑥ 重放不双计。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'train_user' + n, email: 'train' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const prof = uid => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const giveCash = (uid, n) => db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(n, uid);
const giveInsight = (uid, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, 'training_insight', n);
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const levels = tok => call('GET', '/api/game/levels', null, tok);
const fac = async tok => (await levels(tok)).j.factories[0];
const press = (tok, training) => call('POST', '/api/game/levels/press', {idem_key: idem(), ...(training ? {training: true} : {})}, tok);
const giveMonthly = uid => db().prepare('UPDATE game_profiles SET monthly_expires_at=? WHERE user_id=?').run(nowMs + 30 * DAY, uid);

test('5 次特训全过：感悟各扣 1、经验翻倍、计数 1..5、levels() 段同步', async () => {
  const {tok, uid} = await regUser(1);
  giveCash(uid, 100000);
  giveInsight(uid, 5);
  for (let i = 1; i <= 5; i++) {
    const r = await press(tok, true);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.partner_exp_gained, 20, 'L1 特训翻倍 10→20');
    assert.equal(r.j.training_doubled, true);
    assert.equal(r.j.training_used_today, i, `第 ${i} 次 used=${i}`);
    assert.equal(r.j.training_left, 5 - i, `第 ${i} 次 left=${5 - i}`);
    assert.equal(matCount(uid, 'training_insight'), 5 - i, `第 ${i} 次感悟剩 ${5 - i}`);
  }
  assert.equal(matCount(uid, 'partner_exp'), 100, '5 次 ×20 = 100');
  const f = await fac(tok);
  assert.equal(f.training_today, 5);
  assert.equal(f.training_left, 0);
  assert.equal(f.training_max, 5);
  assert.equal(f.training_insight, 0);
});

test('第 6 次 400 TRAINING_DAILY_LIMIT：不扣费、不耗感悟、按压数不动；普通按压照常', async () => {
  const {tok, uid} = await regUser(2);
  giveCash(uid, 100000);
  giveInsight(uid, 10);
  for (let i = 0; i < 5; i++) { const r = await press(tok, true); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  const cashBefore = prof(uid).cash;
  const pressesBefore = (await fac(tok)).presses;
  const over = await press(tok, true);
  assert.equal(over.s, 400, JSON.stringify(over.j));
  assert.equal(over.j.error.code, 'TRAINING_DAILY_LIMIT');
  assert.equal(over.j.error.message, '今日特训次数已用完（每人每天 5 次）');
  assert.equal(matCount(uid, 'training_insight'), 5, '超限不耗感悟');
  assert.equal(prof(uid).cash, cashBefore, '超限不扣费');
  assert.equal((await fac(tok)).presses, pressesBefore, '超限不按压');
  // 普通按压不受特训上限影响
  const normal = await press(tok, false);
  assert.equal(normal.s, 200, JSON.stringify(normal.j));
  assert.equal(normal.j.partner_exp_gained, 10, '普通按压照常 +10');
  assert.equal(normal.j.training_used_today, 5, '普通按压不计特训');
  assert.equal(normal.j.training_left, 0);
  // 同 idem 重放不双计：新号 1 次成功后同 key 重发，应返缓存的 200（used 仍 1），不是第 2 次
  const {tok: tokR, uid: uidR} = await regUser(6);
  giveCash(uidR, 100000);
  giveInsight(uidR, 2);
  const k = 'idem-train-replay-' + uidR;
  const first = await call('POST', '/api/game/levels/press', {idem_key: k, training: true}, tokR);
  assert.equal(first.s, 200, JSON.stringify(first.j));
  assert.equal(first.j.training_used_today, 1);
  const again = await call('POST', '/api/game/levels/press', {idem_key: k, training: true}, tokR);
  assert.equal(again.s, 200, JSON.stringify(again.j));
  assert.equal(again.j.idempotent, true, '重放返缓存');
  assert.equal(again.j.training_used_today, 1, '重放不双计');
  assert.equal(matCount(uidR, 'training_insight'), 1, '重放不双耗感悟');
  assert.equal((await fac(tokR)).presses, 1, '重放不双按压');
});

test('换上海日后计数重置', async () => {
  const {tok, uid} = await regUser(3);
  giveCash(uid, 100000);
  giveInsight(uid, 6);
  for (let i = 0; i < 5; i++) { const r = await press(tok, true); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  const over = await press(tok, true);
  assert.equal(over.j.error.code, 'TRAINING_DAILY_LIMIT');
  advance(DAY); // 2026-12-03 08:00 上海，新的一天
  const next = await press(tok, true);
  assert.equal(next.s, 200, JSON.stringify(next.j));
  assert.equal(next.j.training_used_today, 1, '新的一天从 1 计');
  assert.equal(next.j.training_left, 4);
  assert.equal((await fac(tok)).training_today, 1);
});

test('门口优先：120 次门口特训按压返 BOSS_GATE（不是 LIMIT）', async () => {
  const {tok, uid} = await regUser(4);
  giveCash(uid, 100000);
  giveInsight(uid, 6);
  db().prepare('UPDATE game_levels SET presses=115 WHERE user_id=?').run(uid);
  for (let i = 0; i < 5; i++) { const r = await press(tok, true); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal((await fac(tok)).presses, 120, '5 次特训按到门口');
  assert.equal((await fac(tok)).boss.status, 'fighting');
  const gated = await press(tok, true);
  assert.equal(gated.s, 400, JSON.stringify(gated.j));
  assert.equal(gated.j.error.code, 'BOSS_GATE', '门先于上限（used 已是 5，若顺序反了会返 LIMIT）');
  assert.equal(matCount(uid, 'training_insight'), 1, '门口拦截不耗感悟');
});

test('自动研发从不特训：月卡 tick 后计数仍 0', async () => {
  const {tok, uid} = await regUser(5);
  giveCash(uid, 100000);
  giveMonthly(uid);
  await levels(tok); // 锚定
  advance(5000);
  const f = await fac(tok);
  assert.equal(f.presses, 5, '月卡 5 秒按 5 次');
  assert.equal(f.training_today, 0, '自动按压不计特训');
  assert.equal(f.training_left, 5);
  assert.equal(matCount(uid, 'partner_exp'), 50, '自动按压不翻倍');
});
