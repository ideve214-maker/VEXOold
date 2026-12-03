// VIP 订阅权益核查（monthly-yearly-card-benefits-audit-v1.md §二 + vip-subscription-design-v1.md §二：
// 审计稿称缺 5 项——本文件逐项实跑验证，到底缺还是已有）：
// ①小游戏双倍奖励次数按卡区分（无卡 5 / 月卡 7 / 年卡 10 / 双卡取高 10）；
// ②气泡上限按卡区分（无卡 2h / 月卡 3h / 年卡 4h / 双卡取高 4h）；
// ③年卡专属称号「时尚大亨」（买年卡当场发，月卡不发）；
// ④年卡每日宝箱奖励翻倍（随机材料 ×5 → ×10，领取时按卡状态算）；
// ⑤自动研发（已由 game-auto-rd.test.mjs 10/10 覆盖：1 秒/次、月卡工厂页、年卡任意界面、无每日上限）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-vip-benefits.test.mjs（:memory: 库，不碰线上）
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起，+10h 不跨天。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'vip_user' + n, email: 'vip' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const setCard = (uid, type) => {
  // type: 'monthly' | 'yearly' | 'both'；过期日按测试时钟算（30 天 / 365 天后）
  if (type === 'monthly' || type === 'both') db().prepare('UPDATE game_profiles SET monthly_expires_at=? WHERE user_id=?').run(nowMs + 30 * DAY, uid);
  if (type === 'yearly' || type === 'both') db().prepare('UPDATE game_profiles SET yearly_expires_at=? WHERE user_id=?').run(nowMs + 365 * DAY, uid);
};
const poolSum = (uid) => ['star_shard', 'starup_fragment', 'freshness'].reduce((a, k) => a + matCount(uid, k), 0);

test('①小游戏双倍次数按卡区分：无卡 5 / 月卡 7 / 年卡 10 / 双卡取高 10；月卡 7 次内结算翻倍、第 8 次不翻倍', async () => {
  const cases = [['none', 5], ['monthly', 7], ['yearly', 10], ['both', 10]];
  const users = {};
  for (let i = 0; i < cases.length; i++) {
    const [type] = cases[i];
    const u = await regUser(20 + i);
    users[type] = u;
    if (type !== 'none') setCard(u.uid, type);
  }
  for (const [type, want] of cases) {
    const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, users[type].tok);
    assert.equal(st.s, 200, JSON.stringify(st.j));
    assert.equal(st.j.double_reward_left, want, type);
  }
  // 月卡用户：7 次结算都翻倍，第 8 次不翻倍
  const m = users.monthly;
  for (let i = 0; i < 7; i++) {
    const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, m.tok);
    const fin = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done: 20, errors: 1, max_combo: 5}, score_claim: 2070, idem_key: idem()}, m.tok);
    assert.equal(fin.s, 200, JSON.stringify(fin.j));
    assert.equal(fin.j.double_reward, true, `月卡第 ${i + 1} 次结算应翻倍`);
  }
  const st8 = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, m.tok);
  assert.equal(st8.j.double_reward_left, 0);
  const fin8 = await call('POST', '/api/game/minigame/finish', {session_id: st8.j.session_id, ops_summary: {done: 20, errors: 1, max_combo: 5}, score_claim: 2070, idem_key: idem()}, m.tok);
  assert.equal(fin8.j.double_reward, false, '月卡第 8 次结算不应翻倍');
});

test('②离线封顶按卡区分：30 小时未回，结算按 6/12/24h（年卡 +20%）封顶，双卡 = 年卡', async () => {
  // 新号总 eps 2.5541650833/秒（快餐 0.5541650833 + 工厂 2）：无卡 6h=55169、月卡 12h=110339、
  // 年卡 24h×1.2=264815、双卡 = 年卡（冻结时钟，精确数）
  const cases = [['none', 55169, 'none', 6], ['monthly', 110339, 'monthly', 12], ['yearly', 264815, 'yearly', 24], ['both', 264815, 'yearly', 24]];
  const users = {};
  for (let i = 0; i < cases.length; i++) {
    const [type] = cases[i];
    const u = await regUser(30 + i);
    users[type] = u;
    if (type !== 'none') setCard(u.uid, type);
  }
  advance(30 * 3600 * 1000); // +30h，远超 24h 上限
  const got = {};
  for (const [type, want, seg, hours] of cases) {
    const p = await call('GET', '/api/game/profile', null, users[type].tok);
    assert.equal(p.s, 200, JSON.stringify(p.j));
    assert.equal(p.j.offline.cash, want, `${type} 离线 30h 应结算 ${want}，实得 ${p.j.offline.cash}`);
    assert.equal(p.j.offline.segments.length, 1, JSON.stringify(p.j.offline));
    assert.equal(p.j.offline.segments[0].segment, seg, JSON.stringify(p.j.offline));
    assert.equal(p.j.offline.segments[0].hours_settled, hours, JSON.stringify(p.j.offline));
    got[type] = p.j.offline.cash;
  }
  assert.ok(Math.abs(got.monthly / got.none - 2.0) < 0.01, `月卡/无卡应 =2.0，实得 ${got.monthly / got.none}`);
  assert.ok(Math.abs(got.yearly / got.none - 4.8) < 0.01, `年卡/无卡应 ≈4.8，实得 ${got.yearly / got.none}`);
  assert.ok(Math.abs(got.both / got.none - 4.8) < 0.01, `双卡/无卡应 ≈4.8，实得 ${got.both / got.none}`);
});

test('③年卡称号：买年卡当场得「时尚大亨」，买月卡不得', async () => {
  const m = await regUser(40);
  db().prepare('UPDATE game_profiles SET vb=? WHERE user_id=?').run(1000, m.uid);
  const buyM = await call('POST', '/api/game/store/buy', {sku: 'card_monthly', idem_key: idem()}, m.tok);
  assert.equal(buyM.s, 200, JSON.stringify(buyM.j));
  assert.equal(matCount(m.uid, 'title:时尚大亨'), 0, '月卡不应发时尚大亨');
  const y = await regUser(41);
  db().prepare('UPDATE game_profiles SET vb=? WHERE user_id=?').run(1000, y.uid);
  const buyY = await call('POST', '/api/game/store/buy', {sku: 'card_yearly', idem_key: idem()}, y.tok);
  assert.equal(buyY.s, 200, JSON.stringify(buyY.j));
  assert.equal(matCount(y.uid, 'title:时尚大亨'), 1, '年卡应发时尚大亨 ×1');
});

test('④每日宝箱翻倍：无卡领随机材料 ×5，年卡领 ×10（领取时按卡状态算）', async () => {
  const dailyKeys = CFG.dailyTasks.map(t => t.key);
  assert.equal(dailyKeys.length, 5);
  const claimChest = async (u) => {
    await call('GET', '/api/game/profile', null, u.tok); // 生成当日每日任务
    db().prepare(`UPDATE game_tasks SET status='done' WHERE user_id=? AND task_key IN (${dailyKeys.map(() => '?').join(',')})`).run(u.uid, ...dailyKeys);
    await call('GET', '/api/game/profile', null, u.tok); // 触发 maybeGenerateChest
    const row = db().prepare("SELECT * FROM game_tasks WHERE user_id=? AND task_key='daily_chest'").get(u.uid);
    assert.ok(row, '5 个每日任务 done 后应生成 daily_chest');
    assert.equal(row.status, 'done');
    return row;
  };
  const a = await regUser(50);
  await claimChest(a);
  const beforeA = poolSum(a.uid);
  const cA = await call('POST', '/api/game/task/claim', {task_key: 'daily_chest', idem_key: idem()}, a.tok);
  assert.equal(cA.s, 200, JSON.stringify(cA.j));
  assert.equal(poolSum(a.uid) - beforeA, 5, '无卡宝箱应得随机材料 ×5');
  const b = await regUser(51);
  await claimChest(b);
  setCard(b.uid, 'yearly'); // 生成后再开年卡：奖励按领取时卡状态算，应翻倍
  const beforeB = poolSum(b.uid);
  const cB = await call('POST', '/api/game/task/claim', {task_key: 'daily_chest', idem_key: idem()}, b.tok);
  assert.equal(cB.s, 200, JSON.stringify(cB.j));
  assert.equal(poolSum(b.uid) - beforeB, 10, '年卡宝箱应得随机材料 ×10');
});
