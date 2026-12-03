// 小游戏结算 V1（minigame-settlement-design-v1.md，用户 2026-12-03 06:30 定⑦）：
// 奖励基数 = 该店小时收入（eps/秒 ×3600），三星 20% / 二星 10% / 一星 5%（向上取整），失败 0；
// 阅历 10/15/20，失败 0；三星另给口碑 +10、随机材料 ×1，生鲜/美妆三星另给新鲜度 ×2；
// 每日双倍次数按店算（无卡 5/月卡 7/年卡 10，双卡取高，只翻钞票），0 点刷新；
// 进货小游戏星级定箱数（3★=4、2★=3、1★=2、0★=1，1 箱=3 小时货）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-minigame-settlement.test.mjs（:memory: 库，不碰线上）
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'mgs_user' + n, email: 'mgs' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const poolSum = (uid) => CFG.randomMaterialPool.reduce((a, k) => a + matCount(uid, k), 0);
const setCard = (uid, type) => {
  if (type === 'monthly' || type === 'both') db().prepare('UPDATE game_profiles SET monthly_expires_at=? WHERE user_id=?').run(nowMs + 30 * DAY, uid);
  if (type === 'yearly' || type === 'both') db().prepare('UPDATE game_profiles SET yearly_expires_at=? WHERE user_id=?').run(nowMs + 365 * DAY, uid);
};
const fund = (uid, level, cash) => db().prepare('UPDATE game_profiles SET level=?, cash=? WHERE user_id=?').run(level, cash, uid);
const unlock = async (tok, shopKey) => {
  const r = await call('POST', '/api/game/shop/unlock', {shop_key: shopKey, idem_key: idem()}, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r;
};
// ops: done×100 + combo×20 − errors×30；starAt 3★ 3000 / 2★ 1800 / 1★ 600
const play = async (tok, gameKey, shopKey, ops, quit) => {
  const st = await call('POST', '/api/game/minigame/start', {game_key: gameKey, shop_key: shopKey, idem_key: idem()}, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  const score = Math.max(0, ops.done * 100 + (ops.max_combo || 0) * 20 + (ops.errors || 0) * -30);
  const body = {session_id: st.j.session_id, ops_summary: {done: ops.done, errors: ops.errors || 0, max_combo: ops.max_combo || 0}, score_claim: score, idem_key: idem()};
  if (quit !== undefined) body.quit = quit;
  const fin = await call('POST', '/api/game/minigame/finish', body, tok);
  assert.equal(fin.s, 200, JSON.stringify(fin.j));
  return fin.j;
};
const recordsToday = (uid, shopKey) => db().prepare('SELECT COUNT(*) n FROM game_minigame_records WHERE user_id=? AND shop_key=? AND played_at>=?').get(uid, shopKey, Date.UTC(2026, 11, 2)).n;
const shopEps = async (tok, shopKey) => {
  const st = await call('GET', '/api/game/state', null, tok);
  return st.j.shops.find(s => s.shop_key === shopKey).eps_per_sec;
};

test('三星/二星/一星/失败：钞票 = 小时收入×星率（向上取整）双倍 ×2，阅历 10/15/20/0，口碑与随机材料仅三星', async () => {
  const u = await regUser(1);
  const eps = await shopEps(u.tok, 'fastfood');
  assert.ok(Math.abs(eps - 0.5541650833333334) < 1e-9, `新号快餐店 eps ${eps}`); // 2.3 羁绊：林小满 2010→2110，eps (30+2.11)/60×1.0355
  const hourly = eps * 3600; // 1994.9943
  // 三星（第 1 局，双倍）：398×2 = 796；口碑 +10；随机材料 ×1；阅历 20
  const pool0 = poolSum(u.uid);
  const f3 = await play(u.tok, 'cook', 'fastfood', {done: 30});
  assert.equal(f3.stars, 3);
  assert.equal(f3.cash_earned, Math.ceil(hourly * 0.2) * 2, JSON.stringify(f3));
  assert.equal(f3.exp_gained, 20);
  assert.equal(f3.reputation_gained, 10);
  assert.equal(f3.random_material_gained, 1);
  assert.equal(poolSum(u.uid) - pool0, 1, '随机材料池 +1');
  assert.equal(f3.freshness_gained, 0, '快餐店无新鲜度');
  assert.equal(f3.double_reward, true);
  // 二星（第 2 局，双倍）：199×2 = 398；口碑 0；随机材料 0；阅历 15
  const f2 = await play(u.tok, 'cook', 'fastfood', {done: 20, errors: 1, max_combo: 5});
  assert.equal(f2.stars, 2);
  assert.equal(f2.cash_earned, Math.ceil(hourly * 0.1) * 2, JSON.stringify(f2));
  assert.equal(f2.exp_gained, 15);
  assert.equal(f2.reputation_gained, 0);
  assert.equal(f2.random_material_gained, 0);
  // 一星（第 3 局，双倍）：100×2 = 200；阅历 10
  const f1 = await play(u.tok, 'cook', 'fastfood', {done: 6});
  assert.equal(f1.stars, 1);
  assert.equal(f1.cash_earned, Math.ceil(hourly * 0.05) * 2, JSON.stringify(f1));
  assert.equal(f1.exp_gained, 10);
  // 失败（第 4 局，双倍也不给：分数 100 但 0★）：钞票 0、阅历 0、口碑 0、材料 0，不扣不罚
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  const f0 = await play(u.tok, 'cook', 'fastfood', {done: 1});
  assert.equal(f0.stars, 0);
  assert.equal(f0.score, 100, '失败也有分数，但结算为 0');
  assert.equal(f0.cash_earned, 0);
  assert.equal(f0.exp_gained, 0);
  assert.equal(f0.reputation_gained, 0);
  assert.equal(f0.random_material_gained, 0);
  assert.equal(f0.freshness_gained, 0);
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash, cashBefore, '失败不扣钞票');
});

test('双倍次数按店算：同框架两家店互不占用；无卡 5 次后本店不翻、别店照翻；次日 0 点刷新', async () => {
  const u = await regUser(2);
  fund(u.uid, 20, 100000);
  await unlock(u.tok, 'dessert');
  const epsD = await shopEps(u.tok, 'dessert');
  const hourlyD = epsD * 3600;
  // 快餐店 5 局打满（无卡 5 次）
  for (let i = 0; i < 5; i++) {
    const f = await play(u.tok, 'cook', 'fastfood', {done: 30});
    assert.equal(f.double_reward, true, `快餐店第 ${i + 1} 局应翻倍`);
  }
  const st6 = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(st6.j.double_reward_left, 0, '快餐店双倍次数用完');
  const f6 = await play(u.tok, 'cook', 'fastfood', {done: 30});
  assert.equal(f6.double_reward, false, '快餐店第 6 局不翻倍');
  assert.equal(f6.cash_earned, Math.ceil((await shopEps(u.tok, 'fastfood')) * 3600 * 0.2), '第 6 局只给基础奖励');
  // 同框架甜品店（cook）第 1 局照翻倍——按店算，不共用
  const stD = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'dessert', idem_key: idem()}, u.tok);
  assert.equal(stD.j.double_reward_left, 5, '甜品店双倍次数独立');
  const fD = await play(u.tok, 'cook', 'dessert', {done: 30});
  assert.equal(fD.double_reward, true, '甜品店第 1 局应翻倍');
  assert.equal(fD.cash_earned, Math.ceil(hourlyD * 0.2) * 2, '甜品店三星双倍按自家小时收入');
  // 次日 0 点刷新：时钟 +1 天（08:00→次日 08:00，跨 0 点），快餐店余数回 5
  advance(DAY);
  const stNext = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(stNext.j.double_reward_left, 5, '次日 0 点刷新');
});

test('月卡双倍 7 次按店算：第 7 局翻、第 8 局本店不翻、别店照翻；只翻钞票不翻阅历/口碑/材料', async () => {
  const u = await regUser(3);
  setCard(u.uid, 'monthly');
  fund(u.uid, 20, 100000);
  await unlock(u.tok, 'dessert');
  for (let i = 0; i < 7; i++) {
    const f = await play(u.tok, 'cook', 'fastfood', {done: 30});
    assert.equal(f.double_reward, true, `月卡快餐店第 ${i + 1} 局应翻倍`);
    assert.equal(f.exp_gained, 20, '阅历不翻倍（三星仍 20）');
    assert.equal(f.reputation_gained, 10, '口碑不翻倍（三星仍 +10）');
    assert.equal(f.random_material_gained, 1, '随机材料不翻倍（三星仍 ×1）');
  }
  const f8 = await play(u.tok, 'cook', 'fastfood', {done: 30});
  assert.equal(f8.double_reward, false, '月卡快餐店第 8 局不翻倍');
  const fD = await play(u.tok, 'cook', 'dessert', {done: 30});
  assert.equal(fD.double_reward, true, '月卡甜品店第 1 局照翻倍（按店算）');
});

test('新鲜度：生鲜/美妆三星 ×2，二星 0，宠物店三星 0（仅两店）', async () => {
  const u = await regUser(4);
  fund(u.uid, 35, 1000000);
  await unlock(u.tok, 'supermarket');
  await unlock(u.tok, 'beauty');
  await unlock(u.tok, 'pet');
  // 生鲜超市 play 三星
  const fresh0 = matCount(u.uid, 'freshness');
  const fS3 = await play(u.tok, 'stock', 'supermarket', {done: 30});
  assert.equal(fS3.stars, 3);
  assert.equal(fS3.freshness_gained, 2, JSON.stringify(fS3));
  const freshDelta = matCount(u.uid, 'freshness') - fresh0;
  assert.ok(freshDelta === 2 || freshDelta === 3, `新鲜度 +2，随机材料若抽中新鲜度则 +3，实测 +${freshDelta}`);
  // 生鲜超市二星：新鲜度 0
  const fS2 = await play(u.tok, 'stock', 'supermarket', {done: 20, errors: 1, max_combo: 5});
  assert.equal(fS2.stars, 2);
  assert.equal(fS2.freshness_gained, 0);
  // 美妆三星 ×2
  const fB3 = await play(u.tok, 'stock', 'beauty', {done: 30});
  assert.equal(fB3.stars, 3);
  assert.equal(fB3.freshness_gained, 2);
  // 宠物店三星：不在新鲜度名单，0
  const fP3 = await play(u.tok, 'stock', 'pet', {done: 30});
  assert.equal(fP3.stars, 3);
  assert.equal(fP3.freshness_gained, 0);
});

test('进货对局：星级定箱数（3★=4、2★=3、1★=2、0★=1），1 箱=3 小时货；不发钞票；新鲜度仅生鲜/美妆三星 ×2', async () => {
  const u = await regUser(5);
  fund(u.uid, 5, 1000000);
  await unlock(u.tok, 'supermarket');
  const restock = async (ops, hours) => {
    db().prepare('UPDATE game_shop_stock SET stock_hours=? WHERE user_id=? AND shop_key=?').run(hours, u.uid, 'supermarket');
    const rs = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
    assert.equal(rs.s, 200, JSON.stringify(rs.j));
    const score = Math.max(0, ops.done * 100 + (ops.max_combo || 0) * 20 + (ops.errors || 0) * -30);
    const fin = await call('POST', '/api/game/minigame/finish', {session_id: rs.j.session_id, ops_summary: {done: ops.done, errors: ops.errors || 0, max_combo: ops.max_combo || 0}, score_claim: score, idem_key: idem()}, u.tok);
    assert.equal(fin.s, 200, JSON.stringify(fin.j));
    return fin.j;
  };
  // 三星：4 箱，2h→12h 补 10 小时；新鲜度 2（结算 V1 新口径，旧 ×4 作废）；阅历 20；不发钞票字段无 cash_earned
  const r3 = await restock({done: 30}, 2);
  assert.equal(r3.stars, 3);
  assert.equal(r3.boxes_received, 4);
  assert.equal(r3.hours_added, 10);
  assert.equal(r3.stock_hours, 12);
  assert.equal(r3.freshness_gained, 2);
  assert.equal(r3.exp_gained, 20);
  assert.equal(r3.cash_earned, undefined, '进货对局不发钞票');
  // 二星：3 箱 = 9 小时，2h→11h；新鲜度 0
  const r2 = await restock({done: 20, errors: 1, max_combo: 5}, 2);
  assert.equal(r2.stars, 2);
  assert.equal(r2.boxes_received, 3);
  assert.equal(r2.hours_added, 9);
  assert.equal(r2.stock_hours, 11);
  assert.equal(r2.freshness_gained, 0);
  // 一星：2 箱 = 6 小时，2h→8h
  const r1 = await restock({done: 6}, 2);
  assert.equal(r1.stars, 1);
  assert.equal(r1.boxes_received, 2);
  assert.equal(r1.hours_added, 6);
  assert.equal(r1.stock_hours, 8);
  // 失败：1 箱 = 3 小时，2h→5h；阅历 0
  const r0 = await restock({done: 1}, 2);
  assert.equal(r0.stars, 0);
  assert.equal(r0.boxes_received, 1);
  assert.equal(r0.hours_added, 3);
  assert.equal(r0.stock_hours, 5);
  assert.equal(r0.exp_gained, 0);
  assert.equal(r0.freshness_gained, 0);
});

test('重放幂等：同一 idem_key 再交一次不重复发奖', async () => {
  const u = await regUser(6);
  const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  const key = idem();
  const fin1 = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done: 30, errors: 0, max_combo: 0}, score_claim: 3000, idem_key: key}, u.tok);
  assert.equal(fin1.s, 200);
  const cash1 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  const fin2 = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done: 30, errors: 0, max_combo: 0}, score_claim: 3000, idem_key: key}, u.tok);
  assert.equal(fin2.s, 200);
  assert.equal(fin2.j.idempotent, true, JSON.stringify(fin2.j));
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash, cash1, '重放不重复发钞票');
});

// 中途退出（主聊 2026-12-03 07:01 定）：quit: true → 一半基础奖励，不吃双倍次数，也不翻倍；退出局不写记录、不刷新 best_score
test('退出局（play）：钞票 ceil(基础/2)、阅历 floor(按星/2)、口碑 3★ 5、材料 0、不吃双倍、不翻倍', async () => {
  const u = await regUser(7);
  const eps = await shopEps(u.tok, 'fastfood');
  const hourly = eps * 3600; // 1863.9
  const base3 = Math.ceil(hourly * 0.2); // 373
  const base2 = Math.ceil(hourly * 0.1); // 187
  // 退出三星：钞票 ceil(373/2)=187，阅历 10，口碑 5，材料 0，不翻倍，双倍余 5 不变，不写记录
  const q3 = await play(u.tok, 'cook', 'fastfood', {done: 30}, true);
  assert.equal(q3.quit, true);
  assert.equal(q3.stars, 3);
  assert.equal(q3.cash_earned, Math.ceil(base3 / 2), JSON.stringify(q3));
  assert.equal(q3.exp_gained, 10, '阅历 floor(20/2)');
  assert.equal(q3.reputation_gained, 5, '口碑 10→5');
  assert.equal(q3.random_material_gained, 0, '随机材料 1→0（拆不开）');
  assert.equal(q3.freshness_gained, 0);
  assert.equal(q3.double_reward, false, '退出局不翻倍');
  assert.equal(q3.double_reward_left, 5, '退出局不吃双倍次数');
  assert.equal(recordsToday(u.uid, 'fastfood'), 0, '退出局不写记录');
  // 随后正常三星照翻倍（746），证明退出没占次数
  const f3 = await play(u.tok, 'cook', 'fastfood', {done: 30});
  assert.equal(f3.quit, false);
  assert.equal(f3.double_reward, true);
  assert.equal(f3.cash_earned, base3 * 2);
  assert.equal(f3.double_reward_left, 4);
  assert.equal(recordsToday(u.uid, 'fastfood'), 1, '正常局写 1 条记录');
  // 退出二星：钞票 ceil(187/2)=94，阅历 floor(15/2)=7，双倍余 4 不变
  const q2 = await play(u.tok, 'cook', 'fastfood', {done: 20, errors: 1, max_combo: 5}, true);
  assert.equal(q2.stars, 2);
  assert.equal(q2.cash_earned, Math.ceil(base2 / 2), JSON.stringify(q2));
  assert.equal(q2.exp_gained, 7, '阅历 floor(15/2)');
  assert.equal(q2.double_reward, false);
  assert.equal(q2.double_reward_left, 4, '退出局不吃双倍次数');
  assert.equal(recordsToday(u.uid, 'fastfood'), 1, '退出局不写记录');
  // quit 非 true（字符串）按正常局走：翻倍，证明严格 true 判定
  const qStr = await play(u.tok, 'cook', 'fastfood', {done: 30}, 'true');
  assert.equal(qStr.quit, false);
  assert.equal(qStr.double_reward, true, 'quit 非 true 按正常局翻倍');
  assert.equal(recordsToday(u.uid, 'fastfood'), 2);
});

test('退出局（进货）：箱数 floor(箱/2)、新鲜度 3★ 1、阅历减半、成本按实际补进小时、不占双倍次数', async () => {
  const u = await regUser(8);
  fund(u.uid, 5, 1000000);
  await unlock(u.tok, 'supermarket');
  const epsS = await shopEps(u.tok, 'supermarket');
  const perMin = epsS * 60;
  const restockQuit = async (ops, hours) => {
    db().prepare('UPDATE game_shop_stock SET stock_hours=? WHERE user_id=? AND shop_key=?').run(hours, u.uid, 'supermarket');
    const rs = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
    assert.equal(rs.s, 200, JSON.stringify(rs.j));
    const score = Math.max(0, ops.done * 100 + (ops.max_combo || 0) * 20 + (ops.errors || 0) * -30);
    const fin = await call('POST', '/api/game/minigame/finish', {session_id: rs.j.session_id, ops_summary: {done: ops.done, errors: ops.errors || 0, max_combo: ops.max_combo || 0}, score_claim: score, idem_key: idem(), quit: true}, u.tok);
    assert.equal(fin.s, 200, JSON.stringify(fin.j));
    return fin.j;
  };
  // 退出三星：箱 4→2，2h→8h 补 6 小时；新鲜度 2→1；阅历 10；成本按 6 小时算
  const r3 = await restockQuit({done: 30}, 2);
  assert.equal(r3.quit, true);
  assert.equal(r3.stars, 3);
  assert.equal(r3.boxes_received, 2, '箱数 floor(4/2)');
  assert.equal(r3.hours_added, 6);
  assert.equal(r3.stock_hours, 8);
  assert.equal(r3.freshness_gained, 1, '新鲜度 2→1');
  assert.equal(r3.exp_gained, 10, '阅历 floor(20/2)');
  assert.equal(r3.restock_cost, Math.ceil(perMin * 720 * 0.6 * (6 / 12)), '成本按实际补进 6 小时');
  assert.equal(r3.cash_earned, undefined, '进货对局不发钞票');
  assert.equal(r3.double_reward_left, 5, '退出进货不占双倍次数');
  assert.equal(recordsToday(u.uid, 'supermarket'), 0, '退出局不写记录');
  // 退出二星：箱 3→1，2h→5h 补 3 小时；新鲜度 0；阅历 7
  const r2 = await restockQuit({done: 20, errors: 1, max_combo: 5}, 2);
  assert.equal(r2.stars, 2);
  assert.equal(r2.boxes_received, 1, '箱数 floor(3/2)');
  assert.equal(r2.hours_added, 3);
  assert.equal(r2.stock_hours, 5);
  assert.equal(r2.freshness_gained, 0);
  assert.equal(r2.exp_gained, 7, '阅历 floor(15/2)');
  assert.equal(recordsToday(u.uid, 'supermarket'), 0, '退出局不写记录');
});

// records() recent（主聊 2026-12-03 08:23 派单，纪录页缺的字段）：最新 10 行，按 played_at 倒序，只 6 字段；best/totals 形状不动
test('records() recent：最新 10 行倒序、只 6 字段；打满 12 局只返最新 10 行', async () => {
  const u = await regUser(11);
  fund(u.uid, 20, 100000);
  await unlock(u.tok, 'dessert');
  await unlock(u.tok, 'supermarket');
  // 3 局：快餐 cook 3600、甜品 cook 1000、生鲜 stock 2070，时钟各推 1 分钟保证 played_at 不同
  await play(u.tok, 'cook', 'fastfood', {done: 36});
  advance(60000);
  await play(u.tok, 'cook', 'dessert', {done: 10});
  advance(60000);
  await play(u.tok, 'stock', 'supermarket', {done: 20, errors: 1, max_combo: 5});
  const rec = await call('GET', '/api/game/records', null, u.tok);
  assert.equal(rec.s, 200, JSON.stringify(rec.j));
  assert.equal(rec.j.recent.length, 3, JSON.stringify(rec.j.recent));
  // 倒序：最新是生鲜 stock 2070，其次甜品 1000，最旧快餐 3600
  assert.deepEqual(rec.j.recent.map(r => [r.shop_key, r.game_key, r.score, r.stars]), [
    ['supermarket', 'stock', 2070, 2],
    ['dessert', 'cook', 1000, 1],
    ['fastfood', 'cook', 3600, 3],
  ], JSON.stringify(rec.j.recent));
  // 只 6 字段，不带 user_id；played_at 倒序递减；cash_earned 是数字
  for (const r of rec.j.recent) {
    assert.deepEqual(Object.keys(r).sort(), ['cash_earned', 'game_key', 'played_at', 'score', 'shop_key', 'stars']);
    assert.equal(typeof r.cash_earned, 'number');
    assert.equal(typeof r.played_at, 'number');
  }
  assert.ok(rec.j.recent[0].played_at > rec.j.recent[1].played_at && rec.j.recent[1].played_at > rec.j.recent[2].played_at, 'played_at 倒序');
  // best/totals 形状不动：best 仍按店列 3 行，totals 4 字段齐
  assert.equal(rec.j.best.length, 3, JSON.stringify(rec.j.best));
  assert.deepEqual(Object.keys(rec.j.totals).sort(), ['cash_earned_total', 'games_played', 'shops_maxed', 'staff_count']);
  assert.equal(rec.j.totals.games_played, 3);
  // 打满 12 局：再打 9 局（快餐 cook 各 100 分），recent 只返最新 10 行，首行是第 12 局、末行是第 3 局
  for (let i = 0; i < 9; i++) { advance(60000); await play(u.tok, 'cook', 'fastfood', {done: 1}); }
  const rec2 = await call('GET', '/api/game/records', null, u.tok);
  assert.equal(rec2.j.recent.length, 10, JSON.stringify(rec2.j.recent.map(r => r.score)));
  assert.equal(rec2.j.recent[0].score, 100, '首行是第 12 局');
  assert.equal(rec2.j.recent[9].score, 2070, '末行是第 3 局（生鲜 2070），第 1–2 局已挤出');
  assert.equal(rec2.j.totals.games_played, 12);
});

// best_score 按店算（主聊 2026-12-03 07:57 派单）：同款跨店不再共用最佳
test('best_score 按店算：快餐店 cook 3600 不进甜品店结算页；各店最佳独立；records() 按店列', async () => {
  const u = await regUser(9);
  fund(u.uid, 20, 100000);
  await unlock(u.tok, 'dessert');
  // 快餐店 cook 3600（3★）
  const f1 = await play(u.tok, 'cook', 'fastfood', {done: 36});
  assert.equal(f1.score, 3600);
  assert.equal(f1.stars, 3);
  assert.equal(f1.best_score, 3600);
  // 甜品店 cook 1000（1★）：最佳应是本店 1000，不是快餐店的 3600
  const f2 = await play(u.tok, 'cook', 'dessert', {done: 10});
  assert.equal(f2.score, 1000);
  assert.equal(f2.stars, 1);
  assert.equal(f2.best_score, 1000, '甜品店历史最佳是本店 1000，不应显示快餐店 3600');
  // 甜品店再打 2070（2★）：最佳升到 2070
  const f3 = await play(u.tok, 'cook', 'dessert', {done: 20, errors: 1, max_combo: 5});
  assert.equal(f3.score, 2070);
  assert.equal(f3.stars, 2);
  assert.equal(f3.best_score, 2070);
  // 快餐店再打 100：最佳仍是 3600
  const f4 = await play(u.tok, 'cook', 'fastfood', {done: 1});
  assert.equal(f4.score, 100);
  assert.equal(f4.best_score, 3600, '快餐店最佳仍是 3600');
  // records() 按店列：两行，甜品/cook 2070/2★、快餐/cook 3600/3★，没有未玩过的组合
  const rec = await call('GET', '/api/game/records', null, u.tok);
  assert.equal(rec.s, 200, JSON.stringify(rec.j));
  assert.deepEqual(rec.j.best, [
    {shop_key: 'dessert', game_key: 'cook', score: 2070, stars: 2},
    {shop_key: 'fastfood', game_key: 'cook', score: 3600, stars: 3},
  ], JSON.stringify(rec.j.best));
});

// 主线「小游戏拿到三星」仍按款算：任意店三星都算（任务定义只有 game_key）
test('主线 star3_cook 仍按款算：在甜品店拿三星即完成，不要求快餐店', async () => {
  const u = await regUser(10);
  fund(u.uid, 20, 100000);
  await unlock(u.tok, 'dessert');
  const before = await call('GET', '/api/game/state', null, u.tok);
  const t0 = before.j.tasks.find(t => t.task_key === 'star3_cook');
  assert.equal(t0.progress, 0);
  assert.equal(t0.status, 'active');
  await play(u.tok, 'cook', 'dessert', {done: 30}); // 甜品店 3★
  const after = await call('GET', '/api/game/state', null, u.tok);
  const t1 = after.j.tasks.find(t => t.task_key === 'star3_cook');
  assert.equal(t1.progress, 3);
  assert.equal(t1.status, 'done', '甜品店三星也算完成 star3_cook');
  const tStock = after.j.tasks.find(t => t.task_key === 'star3_stock');
  assert.equal(tStock.progress, 0, '没玩过的款不受影响');
});
