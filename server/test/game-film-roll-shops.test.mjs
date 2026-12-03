// 胶卷加两路 + 宠物店重标（用户 2026-12-03 06:30 定⑥③，主聊 06:31 派单；胶卷日限 20 是用户 06:32 纠正）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-film-roll-shops.test.mjs（:memory: 库，不碰线上）
// 覆盖：①重标配置（7–20 店新收入表 + 解锁阶梯/开店费不动 + 旧 6 店不动）；②重标后宠物店实测 eps（Lv.1 无派驻：768/60×1.027
//       = 13.1456/s，商场 1% + 林小满全局委派 1.7%）；③store() 含 film_city_shop/film_diamond_shop 各 1 件；④影视城商店买胶卷（扣钞票 500、胶卷 +1、日限 20、
//       钞票不足 INSUFFICIENT_CASH、重放不双扣）；⑤主商城钻石买胶卷（扣钻石 20、胶卷 +1、日限 20、钻石不足 INSUFFICIENT_DIAMOND、
//       重放不双扣）；⑥两路都不设身份门/人才门（1 级新号 0 人才也能买）；⑦会馆/宴会两路不动（配置在位）。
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'filmroll_user' + n, email: 'filmroll' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const matCount = (uid, key) => { const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key); return r ? r.count : 0; };
const prof = (uid) => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const fund = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_profiles SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const buy = (tok, sku, key) => call('POST', '/api/game/store/buy', {sku, idem_key: key || idem()}, tok);

test('① 重标配置：7–20 店新收入表（×1.6 从美妆 480 起），解锁阶梯/开店费/旧 6 店不动', () => {
  const NEW = {pet: 768, flower: 1229, book: 1966, jewel: 3146, sport: 5033, home: 8053, baby: 12885,
    appliance: 20616, stationery: 32985, bag: 52777, gym: 84442, cinema: 135108, salon: 216173, arcade: 345876};
  const OLD_UNLOCK = {pet: [35, 250000], flower: [40, 800000], book: [45, 2500000], jewel: [50, 8000000],
    sport: [55, 25000000], home: [60, 80000000], baby: [65, 250000000], appliance: [70, 800000000],
    stationery: [75, 2400000000], bag: [80, 7200000000], gym: [85, 21600000000], cinema: [90, 64800000000],
    salon: [95, 194400000000], arcade: [100, 583200000000]};
  for (const [k, v] of Object.entries(NEW)) {
    assert.equal(CFG.shops[k].baseCashPerMin, v, `${k} 新收入`);
    assert.equal(CFG.shops[k].unlockLevel, OLD_UNLOCK[k][0], `${k} 解锁级不动`);
    assert.equal(CFG.shops[k].unlockCash, OLD_UNLOCK[k][1], `${k} 开店费不动`);
  }
  assert.equal(CFG.shops.fastfood.baseCashPerMin, 30, '旧 6 店不动：快餐 30');
  assert.equal(CFG.shops.beauty.baseCashPerMin, 480, '旧 6 店不动：美妆 480');
  assert.equal(CFG.shops.pet.baseCashPerMin / CFG.shops.beauty.baseCashPerMin, 1.6, '宠物/美妆 = 1.6，断档已接上');
});

test('② 重标后宠物店实测 eps：Lv.1 无派驻 = (768 + 2.11)/60 ×（1 + 商场 1% + 林小满全局委派 1.7%）= 13.1817161667/s（2.3 羁绊 +100）', async () => {
  const {tok, uid} = await regUser(1);
  fund(uid, {level: 35, cash: 1000000});
  const u = await call('POST', '/api/game/shop/unlock', {shop_key: 'pet', idem_key: idem()}, tok);
  assert.equal(u.s, 200, JSON.stringify(u.j));
  const st = await call('GET', '/api/game/state', null, tok);
  const pet = st.j.shops.find(s => s.shop_key === 'pet');
  assert.ok(pet, '宠物店在 state 里');
  // (768 + 2.11)/60 × 1.027：商场 Lv.1 +1%，林小满委派全局 +1.7%（aptitude×0.0002；派驻店另 +0.85% 管理，
  // 快餐 0.5541650833 即 (30+2.11)/60×1.0355；人才项加入后旧 13.1456 作废）
  assert.ok(Math.abs(pet.eps_per_sec - 13.181716166666666) < 1e-6, `宠物店 eps ${pet.eps_per_sec} 应为 13.1817161667`);
});

test('③ store() 含两路胶卷：film_city_shop 3 件（胶卷 + 阅历卡 2 件 V3 §15）/ film_diamond_shop 1 件', async () => {
  const {tok} = await regUser(2);
  const r = await call('GET', '/api/game/store', null, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.film_city_shop.length, 3, '影视城商店 3 件（胶卷 + 阅历卡 2 件 V3 §15）');
  assert.deepEqual(r.j.film_city_shop[0], {sku: 'film_city_film_roll', name: '胶卷', price_cash: 500, contents: {materials: {film_roll: 1}}, limit: {period: 'daily', count: 20}});
  assert.equal(r.j.film_diamond_shop.length, 1, '主商城钻石胶卷 1 件');
  assert.deepEqual(r.j.film_diamond_shop[0], {sku: 'film_mall_film_roll', name: '胶卷', price_diamond: 20, contents: {materials: {film_roll: 1}}, limit: {period: 'daily', count: 20}});
});

test('④ 影视城商店买胶卷：扣钞票 500、胶卷 +1、日限 20、钞票不足、重放不双扣', async () => {
  const {tok, uid} = await regUser(3);
  fund(uid, {cash: 10000});
  let r = await buy(tok, 'film_city_film_roll');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(uid, 'film_roll'), 1, '胶卷 +1');
  assert.equal(prof(uid).cash, 9500, '扣 500 钞票');
  assert.deepEqual(r.j.purchases, {film_city_film_roll: {count: 1, period_key: r.j.purchases.film_city_film_roll.period_key}}, '买完回显 purchases');
  // 钞票不足
  fund(uid, {cash: 499});
  r = await buy(tok, 'film_city_film_roll');
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'INSUFFICIENT_CASH', JSON.stringify(r.j));
  assert.equal(matCount(uid, 'film_roll'), 1, '扣费失败不发胶卷');
  // 日限 20：先补 19 张（已买 1 张），第 21 张应 LIMIT_REACHED
  fund(uid, {cash: 100000});
  for (let i = 0; i < 19; i++) { const b = await buy(tok, 'film_city_film_roll'); assert.equal(b.s, 200, JSON.stringify(b.j)); }
  assert.equal(matCount(uid, 'film_roll'), 20, '买满 20 张');
  r = await buy(tok, 'film_city_film_roll');
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'LIMIT_REACHED', JSON.stringify(r.j));
  assert.equal(matCount(uid, 'film_roll'), 20, '超限不发胶卷');
});

test('⑤ 影视城重放不双扣（新号，钞票/胶卷各只动一次）', async () => {
  const {tok, uid} = await regUser(4);
  fund(uid, {cash: 10000});
  const k = 'idem-replay-city2-' + uid;
  const a = await buy(tok, 'film_city_film_roll', k);
  assert.equal(a.s, 200, JSON.stringify(a.j));
  const b = await buy(tok, 'film_city_film_roll', k);
  assert.equal(b.s, 200, JSON.stringify(b.j));
  assert.equal(b.j.idempotent, true, '重放应 idempotent');
  assert.equal(matCount(uid, 'film_roll'), 1, '重放不双发胶卷');
  assert.equal(prof(uid).cash, 9500, '重放不双扣钞票');
});

test('⑥ 主商城钻石买胶卷：扣钻石 20、胶卷 +1、日限 20、钻石不足、重放不双扣', async () => {
  const {tok, uid} = await regUser(5);
  fund(uid, {diamond: 400});
  let r = await buy(tok, 'film_mall_film_roll');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(uid, 'film_roll'), 1, '胶卷 +1');
  assert.equal(prof(uid).diamond, 380, '扣 20 钻石');
  // 钻石不足
  fund(uid, {diamond: 19});
  r = await buy(tok, 'film_mall_film_roll');
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'INSUFFICIENT_DIAMOND', JSON.stringify(r.j));
  assert.equal(matCount(uid, 'film_roll'), 1, '扣费失败不发胶卷');
  // 日限 20
  fund(uid, {diamond: 10000});
  for (let i = 0; i < 19; i++) { const b = await buy(tok, 'film_mall_film_roll'); assert.equal(b.s, 200, JSON.stringify(b.j)); }
  assert.equal(matCount(uid, 'film_roll'), 20, '买满 20 张');
  r = await buy(tok, 'film_mall_film_roll');
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'LIMIT_REACHED', JSON.stringify(r.j));
  // 重放（新号）
  const {tok: tok6, uid: uid6} = await regUser(6);
  fund(uid6, {diamond: 100});
  const k = 'idem-replay-mall-' + uid6;
  const a = await buy(tok6, 'film_mall_film_roll', k);
  assert.equal(a.s, 200, JSON.stringify(a.j));
  const b = await buy(tok6, 'film_mall_film_roll', k);
  assert.equal(b.s, 200, JSON.stringify(b.j));
  assert.equal(b.j.idempotent, true, '重放应 idempotent');
  assert.equal(matCount(uid6, 'film_roll'), 1, '重放不双发胶卷');
  assert.equal(prof(uid6).diamond, 80, '重放不双扣钻石');
});

test('⑦ 两路都不设身份门/人才门（1 级新号 0 人才也能买）；会馆/宴会两路不动', async () => {
  const {tok, uid} = await regUser(7);
  assert.equal(prof(uid).level, 1, '新号 1 级');
  assert.equal(db().prepare('SELECT COUNT(*) n FROM game_staff WHERE user_id=?').get(uid).n, 1, '新号只有种子人才林小满（<3，不触发商战门）');
  fund(uid, {cash: 1000, diamond: 100});
  const a = await buy(tok, 'film_city_film_roll');
  assert.equal(a.s, 200, JSON.stringify(a.j));
  const b = await buy(tok, 'film_mall_film_roll');
  assert.equal(b.s, 200, JSON.stringify(b.j));
  assert.equal(matCount(uid, 'film_roll'), 2, '两路各 +1');
  // 会馆/宴会两路配置在位（不动）
  assert.deepEqual(CFG.guildShop.find(x => x.sku === 'guild_film_roll_5'), {sku: 'guild_film_roll_5', name: '胶卷 ×5', price_guild_coin: 100, contents: {materials: {film_roll: 5}}, limit: {period: 'daily', count: 2}, unlock_level: 1});
  assert.deepEqual(CFG.banquetShop.find(x => x.sku === 'banquet_film_roll'), {sku: 'banquet_film_roll', name: '胶卷', price_banquet_coin: 5, contents: {materials: {film_roll: 1}}, limit: {period: 'daily', count: 20}});
});
