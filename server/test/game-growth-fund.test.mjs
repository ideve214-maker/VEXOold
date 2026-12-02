// 成长基金 + 等级礼包（设计 level-gift-growth-fund-v1.md，G8 缺口；迁移 096）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-growth-fund.test.mjs（:memory: 库，不碰线上）
// 覆盖：①配置钉死（等级礼包 10 档字面表、基金 30 VB、9 档共 6000 钻）；
//       ②基金 GET 未买态；③未买先领 FUND_NOT_BOUGHT；④买：VB 不足 / 成功扣 30 / 重买 FUND_ALREADY_BOUGHT；
//       ⑤领：1 级无可领 / 20 级一次领完 4 档 1800 / 再领 NOTHING_TO_CLAIM / 单档已领 ALREADY_CLAIMED /
//         未达 LEVEL_LOW / 无效档 BAD_LEVEL（45 级基金无档）；⑥重放不双发；
//       ⑦等级礼包 GET（reached/claimed）；⑧领：未达 LEVEL_LOW / 20 级档（钞票+票+随机+钻 20）/
//         补领 5 级档 / 重领 ALREADY_CLAIMED / 无效档 BAD_LEVEL / 重放不双发；
//       ⑨50 级收尾：礼包 50 档（50000/6/6/40）+ 基金余下 5 档 4200，累计 6000。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'fund_user' + n, email: 'fund' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const prof = uid => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const setLevel = (uid, lv) => db().prepare('UPDATE game_profiles SET level=? WHERE user_id=?').run(lv, uid);
const setVb = (uid, n) => db().prepare('UPDATE game_profiles SET vb=? WHERE user_id=?').run(n, uid);
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const poolCount = uid => CFG.randomMaterialPool.reduce((s, k) => s + matCount(uid, k), 0);
const fundGet = tok => call('GET', '/api/game/welfare/growth-fund', null, tok);
const fundBuy = tok => call('POST', '/api/game/welfare/growth-fund/buy', {idem_key: idem()}, tok);
const fundClaim = (tok, level) => call('POST', '/api/game/welfare/growth-fund/claim', {idem_key: idem(), ...(level !== undefined ? {level} : {})}, tok);
const giftGet = tok => call('GET', '/api/game/welfare/level-gift', null, tok);
const giftClaim = (tok, level) => call('POST', '/api/game/welfare/level-gift/claim', {idem_key: idem(), level}, tok);

test('① 配置钉死：等级礼包 10 档字面表 + 基金 30 VB、9 档共 6000 钻', () => {
  assert.deepEqual(CFG.levelGifts, [
    {level: 5, cash: 5000, lottery_ticket: 1, random_material: 1, diamond: 0},
    {level: 10, cash: 10000, lottery_ticket: 2, random_material: 2, diamond: 0},
    {level: 15, cash: 15000, lottery_ticket: 2, random_material: 3, diamond: 0},
    {level: 20, cash: 20000, lottery_ticket: 3, random_material: 3, diamond: 20},
    {level: 25, cash: 25000, lottery_ticket: 3, random_material: 4, diamond: 20},
    {level: 30, cash: 30000, lottery_ticket: 4, random_material: 4, diamond: 20},
    {level: 35, cash: 35000, lottery_ticket: 4, random_material: 5, diamond: 20},
    {level: 40, cash: 40000, lottery_ticket: 5, random_material: 5, diamond: 20},
    {level: 45, cash: 45000, lottery_ticket: 5, random_material: 6, diamond: 20},
    {level: 50, cash: 50000, lottery_ticket: 6, random_material: 6, diamond: 40},
  ]);
  assert.equal(CFG.growthFund.priceVb, 30, '30 VB 是建议值（与月卡同价），改价只改配置');
  assert.deepEqual(CFG.growthFund.tranches, [
    {level: 5, diamond: 300}, {level: 10, diamond: 400}, {level: 15, diamond: 500},
    {level: 20, diamond: 600}, {level: 25, diamond: 700}, {level: 30, diamond: 800},
    {level: 35, diamond: 900}, {level: 40, diamond: 1000}, {level: 50, diamond: 800},
  ]);
  assert.equal(CFG.growthFund.tranches.reduce((s, t) => s + t.diamond, 0), 6000, '9 档共 6000 钻');
});

test('②③ 基金 GET 未买态 + 未买先领 FUND_NOT_BOUGHT', async () => {
  const {tok} = await regUser(2);
  const g = await fundGet(tok);
  assert.equal(g.s, 200, JSON.stringify(g.j));
  assert.equal(g.j.purchased, false);
  assert.equal(g.j.price_vb, 30);
  assert.equal(g.j.total_diamond, 6000);
  assert.equal(g.j.claimed_diamond, 0);
  assert.deepEqual(g.j.next, {level: 5, diamond: 300, reached: false, claimed: false});
  assert.equal(g.j.tranches.length, 9);
  assert.equal(g.j.tranches.every(t => !t.reached && !t.claimed), true);
  const c = await fundClaim(tok);
  assert.equal(c.s, 400, JSON.stringify(c.j));
  assert.equal(c.j.error.code, 'FUND_NOT_BOUGHT');
});

test('④ 买基金：VB 不足 / 成功扣 30 / 重买 FUND_ALREADY_BOUGHT', async () => {
  const {tok, uid} = await regUser(4);
  let r = await fundBuy(tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'INSUFFICIENT_VB');
  assert.equal(prof(uid).vb, 0);
  setVb(uid, 30);
  r = await fundBuy(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.purchased, true);
  assert.equal(r.j.vb, 0);
  assert.equal(prof(uid).vb, 0, 'VB 扣 30');
  r = await fundBuy(tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'FUND_ALREADY_BOUGHT');
  assert.equal(prof(uid).vb, 0, '重买不扣费');
});

test('⑤ 基金领：1 级无可领 / 20 级一次领完 4 档 1800 / 再领空 / 单档已领 / 未达 / 无效档', async () => {
  const {tok, uid} = await regUser(5);
  setVb(uid, 30);
  await fundBuy(tok);
  let r = await fundClaim(tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'NOTHING_TO_CLAIM');
  setLevel(uid, 20);
  r = await fundClaim(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.claimed, [
    {level: 5, diamond: 300}, {level: 10, diamond: 400},
    {level: 15, diamond: 500}, {level: 20, diamond: 600},
  ]);
  assert.equal(r.j.total_diamond, 1800, '20 级才买，4 笔一次领完');
  assert.equal(r.j.diamond, 1800);
  assert.equal(prof(uid).diamond, 1800);
  const g = await fundGet(tok);
  assert.equal(g.j.claimed_diamond, 1800);
  assert.deepEqual(g.j.next, {level: 25, diamond: 700, reached: false, claimed: false});
  r = await fundClaim(tok);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'NOTHING_TO_CLAIM');
  r = await fundClaim(tok, 10);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'ALREADY_CLAIMED');
  r = await fundClaim(tok, 25);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'LEVEL_LOW');
  r = await fundClaim(tok, 7);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'BAD_LEVEL');
  r = await fundClaim(tok, 45);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'BAD_LEVEL', '基金 9 档没有 45 级（礼包才有）');
  assert.equal(prof(uid).diamond, 1800, '失败领取不发钻');
});

test('⑥ 基金重放不双发', async () => {
  const {tok, uid} = await regUser(6);
  setVb(uid, 30);
  await fundBuy(tok);
  setLevel(uid, 10);
  const key = idem();
  const r1 = await call('POST', '/api/game/welfare/growth-fund/claim', {idem_key: key}, tok);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  assert.equal(r1.j.total_diamond, 700, '5+10 档 300+400');
  const r2 = await call('POST', '/api/game/welfare/growth-fund/claim', {idem_key: key}, tok);
  assert.equal(r2.s, 200, JSON.stringify(r2.j));
  assert.equal(r2.j.idempotent, true);
  assert.equal(prof(uid).diamond, 700, '重放不双发');
});

test('⑦ 等级礼包 GET：10 档 + reached/claimed', async () => {
  const {tok} = await regUser(7);
  const g = await giftGet(tok);
  assert.equal(g.s, 200, JSON.stringify(g.j));
  assert.equal(g.j.level, 1);
  assert.equal(g.j.gifts.length, 10);
  assert.equal(g.j.gifts.every(x => !x.reached && !x.claimed), true);
  assert.equal(g.j.gifts[0].cash, 5000);
  assert.equal(g.j.gifts[9].diamond, 40);
});

test('⑧ 等级礼包领：未达 / 20 级档 / 补领 5 级档 / 重领 / 无效档 / 重放不双发', async () => {
  const {tok, uid} = await regUser(8);
  let r = await giftClaim(tok, 5);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'LEVEL_LOW');
  setLevel(uid, 20);
  const cash0 = prof(uid).cash, pool0 = poolCount(uid);
  r = await giftClaim(tok, 20);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.reward, {cash: 20000, lottery_ticket: 3, random_material: 3, diamond: 20});
  assert.equal(prof(uid).cash, cash0 + 20000);
  assert.equal(prof(uid).diamond, 20);
  assert.equal(matCount(uid, 'lottery_ticket'), 3);
  assert.equal(poolCount(uid), pool0 + 3, '随机材料 3 件落进随机池');
  r = await giftClaim(tok, 20);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'ALREADY_CLAIMED');
  r = await giftClaim(tok, 5);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.reward, {cash: 5000, lottery_ticket: 1, random_material: 1, diamond: 0});
  assert.equal(prof(uid).cash, cash0 + 25000, '已达等级可补领');
  r = await giftClaim(tok, 25);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'LEVEL_LOW');
  r = await giftClaim(tok, 7);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'BAD_LEVEL');
  assert.equal(prof(uid).cash, cash0 + 25000, '失败领取不发钱');
  const key = idem();
  const r1 = await call('POST', '/api/game/welfare/level-gift/claim', {idem_key: key, level: 10}, tok);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  const r2 = await call('POST', '/api/game/welfare/level-gift/claim', {idem_key: key, level: 10}, tok);
  assert.equal(r2.s, 200, JSON.stringify(r2.j));
  assert.equal(r2.j.idempotent, true);
  assert.equal(prof(uid).cash, cash0 + 35000, '重放不双发（25000+10000）');
  assert.equal(prof(uid).diamond, 20, '10 级档无钻');
});

test('⑨ 50 级收尾：礼包 50 档 + 基金余下 5 档 4200，累计 6000', async () => {
  const {tok, uid} = await regUser(9);
  setVb(uid, 30);
  await fundBuy(tok);
  setLevel(uid, 50);
  const cash0 = prof(uid).cash;
  let r = await giftClaim(tok, 50);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.reward, {cash: 50000, lottery_ticket: 6, random_material: 6, diamond: 40});
  assert.equal(prof(uid).cash, cash0 + 50000);
  r = await fundClaim(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.claimed.map(c => c.level), [5, 10, 15, 20, 25, 30, 35, 40, 50]);
  assert.equal(r.j.total_diamond, 6000, '50 级一次领完 9 档共 6000');
  assert.equal(prof(uid).diamond, 6000 + 40, '基金 6000 + 礼包 50 档钻 40');
  const g = await fundGet(tok);
  assert.equal(g.j.claimed_diamond, 6000);
  assert.equal(g.j.next, null, '全领完无下一档');
});
