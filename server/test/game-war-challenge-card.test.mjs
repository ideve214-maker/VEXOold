// 背包直接用挑战卡（主聊 2026-12-03 派单；前端 backpack.js 早已接 POST /api/game/war/challenge-card，
// 后端一直没有这个口，live 点“使用” 404）：耗 1 张挑战卡、机会空着时顶 1 次；机会已满（1/1）
// 时 400 WAR_CHANCE_FULL、不扣卡；与 challenge 的 use_card 同语义（卡不动 6 小时恢复计时）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-war-challenge-card.test.mjs（:memory: 库，不碰线上）
// 覆盖：①空机会 + 有卡 → 顶 1 次、卡 −1、计时不动；②满机会 → 400 不扣卡；③空机会 + 无卡 → 400；
// ④重放不双扣；⑤计时已到点 → 懒恢复先到 1，报满不扣卡；⑥顶满后出战耗机会、计时重设 6h。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const H = 3600 * 1000;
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'wcc_user' + n, email: 'wcc' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const giveMat = (uid, key, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, key, n);
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const grantStaff = (uid, key, dispatch = 0, talent = 0) => {
  db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?, ?,1,NULL,?,'test') ON CONFLICT(user_id,staff_key) DO NOTHING").run(uid, key, nowMs);
  db().prepare('UPDATE game_staff SET dispatch_level=?, talent_level=? WHERE user_id=? AND staff_key=?').run(dispatch, talent, uid, key);
};
const setWar = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_war SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const warRow = uid => db().prepare('SELECT * FROM game_war WHERE user_id=?').get(uid);
const rank = tok => call('GET', '/api/game/war/rank', null, tok);
const useCard = (tok, key) => call('POST', '/api/game/war/challenge-card', {idem_key: key || idem()}, tok);
const challenge = (tok, keys) => call('POST', '/api/game/war/challenge', {idem_key: idem(), staff_keys: keys}, tok);
const CATERING6 = ['linxiaoman', 'qiaoyinuo', 'hexiaoyu', 'gaoyongnian', 'chengyu', 'lutiantian'];

test('① 空机会 + 有卡 → 顶 1 次、卡 −1、恢复计时不动', async () => {
  const u = await regUser(1);
  await rank(u.tok); // 建 war 行（初始 1 次）
  setWar(u.uid, {challenges: 0, next_recover_at: nowMs + 3 * H});
  giveMat(u.uid, 'challenge_card', 2);
  const r = await useCard(u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.challenges, 1, '回包顶层 challenges 供前端 toast 拼“当前 X 次”');
  assert.equal(r.j.challenges_max, 1);
  assert.equal(r.j.challenge_card, 1, '卡 2→1');
  assert.equal(matCount(u.uid, 'challenge_card'), 1);
  assert.equal(warRow(u.uid).next_recover_at, nowMs + 3 * H, '卡不动 6 小时恢复计时');
});

test('② 满机会（1/1）+ 有卡 → 400 WAR_CHANCE_FULL、不扣卡', async () => {
  const u = await regUser(2);
  await rank(u.tok); // 初始即 1/1
  giveMat(u.uid, 'challenge_card', 1);
  const r = await useCard(u.tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'WAR_CHANCE_FULL');
  assert.equal(matCount(u.uid, 'challenge_card'), 1, '满机会不扣卡');
  assert.equal(warRow(u.uid).challenges, 1);
});

test('③ 空机会 + 无卡 → 400 WAR_CARD_SHORT', async () => {
  const u = await regUser(3);
  await rank(u.tok);
  setWar(u.uid, {challenges: 0, next_recover_at: nowMs + 3 * H});
  const r = await useCard(u.tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'WAR_CARD_SHORT');
  assert.equal(warRow(u.uid).challenges, 0);
});

test('④ 重放同一 idem_key → 不双扣卡', async () => {
  const u = await regUser(4);
  await rank(u.tok);
  setWar(u.uid, {challenges: 0, next_recover_at: nowMs + 3 * H});
  giveMat(u.uid, 'challenge_card', 2);
  const k = idem();
  const r1 = await useCard(u.tok, k);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  assert.equal(matCount(u.uid, 'challenge_card'), 1);
  const r2 = await useCard(u.tok, k);
  assert.equal(r2.j.idempotent, true, '重放应标 idempotent');
  assert.equal(matCount(u.uid, 'challenge_card'), 1, '重放不双扣卡');
  assert.equal(warRow(u.uid).challenges, 1);
});

test('⑤ 计时已到点 → 懒恢复先到 1，报满不扣卡', async () => {
  const u = await regUser(5);
  await rank(u.tok);
  setWar(u.uid, {challenges: 0, next_recover_at: nowMs - 1000}); // 计时已过
  giveMat(u.uid, 'challenge_card', 1);
  const r = await useCard(u.tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'WAR_CHANCE_FULL', '懒恢复先把机会补到 1，不应白扣卡');
  assert.equal(matCount(u.uid, 'challenge_card'), 1);
  assert.equal(warRow(u.uid).challenges, 1);
  assert.equal(warRow(u.uid).next_recover_at, null, '恢复后计时清空');
});

test('⑥ 顶满后出战 → 耗机会、计时重设 6h、卡不再扣', async () => {
  const u = await regUser(6);
  CATERING6.forEach(k => grantStaff(u.uid, k, 0, 0));
  await rank(u.tok);
  setWar(u.uid, {challenges: 0, next_recover_at: nowMs + 3 * H});
  giveMat(u.uid, 'challenge_card', 1);
  const r = await useCard(u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'challenge_card'), 0);
  const c = await challenge(u.tok, CATERING6);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  assert.equal(c.j.challenges, 0, '出战耗掉顶上来的 1 次');
  assert.equal(warRow(u.uid).next_recover_at, nowMs + 6 * H, '耗完机会重设 6 小时计时');
  assert.equal(matCount(u.uid, 'challenge_card'), 0, '出战耗的是机会不是卡');
});
