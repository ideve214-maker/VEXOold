// 宴会系统 V3（2026-12-02 主聊派单，item 4 宴会后；Banquet V3 已批）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-banquet.test.mjs（:memory: 库，不碰线上）
// 覆盖：① banquet() 未解锁（<30 级）/已解锁（tiers 4 档/shop 20 件/周限 2）；
// ② host 门（档位错/等级门/道具不足/成功扣道具/已有进行中宴会/周限 2 次/幂等重放不双扣）；
// ③ gift（钻石随礼主客 +100、主人 +50 阅历；礼包随礼 +50；档位错/宴会不存在/自己宴会/
//    已随过礼/钻石不足/满员 5 客）；④ 懒结算（6h 后：保底 +100 币、抽奖券 +1、人气按到场比例、
//    收入加成 6h 内有效、结算后消失）；⑤ 宴会商店（宴会币买胶卷 + 日限 20、钻石买小鱼、
//    30 级门、宴会币不足、BAD_SKU 走 /banquet/shop/buy）；⑥ 触发（8 星拍戏自动开小型宴，
//    is_auto、不占周次；<30 级不触发；已有进行中宴会不重复触发）。
// 时间可控（createApp clock）：2026-12-02 周三，+12h 不跨周，周限计数稳定。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2) + 12 * 3600 * 1000;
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'banq_user' + n, email: 'banq' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const profile = uid => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const setProfile = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_profiles SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const giveMat = (uid, key, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, key, n);
const errCode = j => (j.error && j.error.code) || j.code || '';
const banquet = tok => call('GET', '/api/game/banquet', null, tok);
const host = (tok, tier, key) => call('POST', '/api/game/banquet/host', {tier, idem_key: key || idem()}, tok);
const gift = (tok, bid, kind, key) => call('POST', '/api/game/banquet/gift', {banquet_id: bid, kind, idem_key: key || idem()}, tok);
const buyShop = (tok, sku, key) => call('POST', '/api/game/banquet/shop/buy', {sku, idem_key: key || idem()}, tok);
const fastfoodEps = async tok => {
  const r = await call('GET', '/api/game/state', null, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
};
// 30 级 + 一对小档道具的主人（可直接办小型宴）
const hostReady = async (n, diamond = 0) => {
  const u = await regUser(n);
  setProfile(u.uid, {level: 30, diamond});
  giveMat(u.uid, 'fish_small', 2);
  giveMat(u.uid, 'wine_small', 2);
  return u;
};

test('banquet() 未解锁：<30 级 unlocked false、tiers 4 档、shop 20 件、周限 2', async () => {
  const {tok} = await regUser(1);
  const r = await banquet(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.unlocked, false);
  assert.equal(r.j.level, 1);
  assert.equal(r.j.tiers.length, 4);
  assert.equal(r.j.tiers[0].tier, 'small');
  assert.equal(r.j.tiers[0].guests, 6);
  assert.equal(r.j.tiers[3].tier, 'luxury');
  assert.equal(r.j.tiers[3].diamond, 50);
  assert.equal(r.j.shop.length, 20, '宴会店 20 件（原 15 + P1 ② 香水三档 + 阅历卡 2 件 V3 §15）');
  assert.equal(r.j.myBanquet, null);
  assert.deepEqual(r.j.banquets, []);
  assert.equal(r.j.coins.banquet_coin, 0);
  assert.equal(r.j.hosted_this_week, 0);
  assert.equal(r.j.host_limit_weekly, 2);
});

test('host 门：档位错/等级门/道具不足/成功扣道具/已有进行中宴会/幂等重放不双扣', async () => {
  const u = await hostReady(2);
  // 档位错
  let r = await host(u.tok, 'huge');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BAD_PARAM');
  // 等级门：中型要 40 级
  r = await host(u.tok, 'medium');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LEVEL_LOW');
  // 道具不足（先扣掉小鱼）
  db().prepare('UPDATE game_materials SET count=0 WHERE user_id=? AND material_key=?').run(u.uid, 'fish_small');
  r = await host(u.tok, 'small');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_MATERIAL');
  giveMat(u.uid, 'fish_small', 2); // 补回 2 个（前面清零过），办宴扣 1 后剩 1
  // 成功：鱼+酒各扣 1，myBanquet 6 小时，hosted 1
  const k = idem();
  r = await host(u.tok, 'small', k);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.banquet.tier, 'small');
  assert.equal(r.j.banquet.tier_name, '小型宴会');
  assert.equal(r.j.banquet.ends_at, nowMs + 6 * 3600 * 1000);
  assert.equal(r.j.banquet.guests, 0);
  assert.equal(r.j.hosted_this_week, 1);
  assert.equal(matCount(u.uid, 'fish_small'), 1, '小鱼 2→1');
  assert.equal(matCount(u.uid, 'wine_small'), 1, '小酒 2→1');
  // 已有进行中宴会，再办拦
  r = await host(u.tok, 'small');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BANQUET_ACTIVE');
  // 幂等重放同一 key：回首次响应，不双扣道具
  const r2 = await host(u.tok, 'small', k);
  assert.equal(r2.s, 200);
  assert.equal(r2.j.idempotent, true);
  assert.equal(matCount(u.uid, 'fish_small'), 1, '重放不双扣小鱼');
  assert.equal(matCount(u.uid, 'wine_small'), 1, '重放不双扣小酒');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_banquets WHERE host_id=?").get(u.uid).n, 1);
});

test('host 周限 2 次：两次办宴（中间结算）后第三次 BANQUET_LIMIT', async () => {
  const u = await hostReady(3);
  let r = await host(u.tok, 'small');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  advance(6 * 3600 * 1000 + 1000);
  await banquet(u.tok); // 触发懒结算
  r = await host(u.tok, 'small');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.hosted_this_week, 2);
  advance(6 * 3600 * 1000 + 1000);
  await banquet(u.tok);
  const fishBefore = matCount(u.uid, 'fish_small');
  r = await host(u.tok, 'small');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BANQUET_LIMIT');
  assert.equal(matCount(u.uid, 'fish_small'), fishBefore, '周限拦下不扣道具');
});

test('gift：钻石随礼主客 +100、主人 +50 阅历；礼包随礼 +50；各路拦', async () => {
  const h = await hostReady(4, 0);
  const hr = await host(h.tok, 'small');
  assert.equal(hr.s, 200, JSON.stringify(hr.j));
  const bid = hr.j.banquet.id;
  const hostExpBefore = profile(h.uid).exp;
  // 档位错
  let r = await gift((await regUser(5)).tok, bid, 'gift_pack');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BAD_PARAM');
  // 宴会不存在
  const g0 = await regUser(6);
  r = await gift(g0.tok, 99999, 'diamond');
  assert.equal(r.s, 404); assert.equal(errCode(r.j), 'BANQUET_NOT_FOUND');
  // 自己宴会不能随
  r = await gift(h.tok, bid, 'diamond');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BANQUET_OWN');
  // 钻石不足
  const g1 = await regUser(7);
  setProfile(g1.uid, {diamond: 50});
  r = await gift(g1.tok, bid, 'diamond');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_DIAMOND');
  // 钻石随礼成功：客人 1000→900 钻、主客各 +100 宴会币、主人 +50 阅历
  setProfile(g1.uid, {diamond: 1000});
  const k = idem();
  r = await gift(g1.tok, bid, 'diamond', k);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.banquet_id, bid);
  assert.equal(r.j.host_gained, 100);
  assert.equal(r.j.host_exp_gained, 50);
  assert.equal(r.j.guest_gained, 100);
  assert.equal(r.j.banquet_coin, 100);
  assert.equal(profile(g1.uid).diamond, 900);
  assert.equal(matCount(g1.uid, 'banquet_coin'), 100);
  assert.equal(matCount(h.uid, 'banquet_coin'), 100);
  assert.equal(profile(h.uid).exp, hostExpBefore + 50);
  // 幂等重放不双得
  const r2 = await gift(g1.tok, bid, 'diamond', k);
  assert.equal(r2.s, 200);
  assert.equal(r2.j.idempotent, true);
  assert.equal(matCount(g1.uid, 'banquet_coin'), 100, '重放不双得币');
  assert.equal(matCount(h.uid, 'banquet_coin'), 100, '重放主人不双得币');
  // 已随过礼再随拦
  r = await gift(g1.tok, bid, 'diamond');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BANQUET_ALREADY_GIFTED');
  // 小档礼包随礼：+50，主客各得
  const g2 = await regUser(8);
  giveMat(g2.uid, 'gift_pack_small', 1);
  r = await gift(g2.tok, bid, 'gift_small');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.host_gained, 50);
  assert.equal(r.j.guest_gained, 50);
  assert.equal(matCount(g2.uid, 'gift_pack_small'), 0);
  assert.equal(matCount(g2.uid, 'banquet_coin'), 50);
  assert.equal(matCount(h.uid, 'banquet_coin'), 150);
  // 礼包不足拦
  const g3 = await regUser(9);
  r = await gift(g3.tok, bid, 'gift_medium');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_MATERIAL');
  // 列表里能看到这场宴会（host 用户名 + 到场 2 人）
  const list = await banquet(g3.tok);
  assert.equal(list.s, 200);
  assert.equal(list.j.banquets.length, 1);
  assert.equal(list.j.banquets[0].id, bid);
  assert.equal(list.j.banquets[0].guests, 2);
  assert.equal(list.j.banquets[0].gifts, 2);
  // 主人自己的列表不含自己的宴会
  const mine = await banquet(h.tok);
  assert.equal(mine.j.banquets.length, 0);
  assert.equal(mine.j.myBanquet.id, bid);
});

test('gift 满员：小型宴 5 名客人后第 6 人 BANQUET_FULL', async () => {
  const h = await hostReady(10, 0);
  const hr = await host(h.tok, 'small');
  const bid = hr.j.banquet.id;
  for (let i = 0; i < 5; i++) {
    const g = await regUser(11 + i);
    setProfile(g.uid, {diamond: 1000});
    const r = await gift(g.tok, bid, 'diamond');
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  const g6 = await regUser(16);
  setProfile(g6.uid, {diamond: 1000});
  const r = await gift(g6.tok, bid, 'diamond');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BANQUET_FULL');
  assert.equal(profile(g6.uid).diamond, 1000, '满员拦下不扣钻');
});

test('懒结算：6h 后保底 +100 币、抽奖券 +1、人气按到场比例、收入加成 6h 内有效结算后消失', async () => {
  const h = await hostReady(20, 0);
  const e0 = await fastfoodEps(h.tok);
  const hr = await host(h.tok, 'small');
  const bid = hr.j.banquet.id;
  const e1 = await fastfoodEps(h.tok);
  assert.ok(e1 > e0, `办宴后 eps 应涨：${e0} → ${e1}`);
  // 1 名客人随 100 钻：到场 2/6 人
  const g = await regUser(21);
  setProfile(g.uid, {diamond: 1000});
  let r = await gift(g.tok, bid, 'diamond');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const coinBefore = matCount(h.uid, 'banquet_coin'); // 随礼得 100
  assert.equal(coinBefore, 100);
  const ticketBefore = matCount(h.uid, 'lottery_ticket');
  // 6 小时未到：读 banquet() 不结算
  advance(5 * 3600 * 1000);
  r = await banquet(h.tok);
  assert.equal(r.j.myBanquet.id, bid, '未到 6h 不结算');
  // 过 6 小时：读一次触发懒结算
  advance(3600 * 1000 + 1000);
  r = await banquet(h.tok);
  assert.equal(r.j.myBanquet, null, '结算后 myBanquet 为空');
  assert.equal(matCount(h.uid, 'banquet_coin'), coinBefore + 100, '保底 +100 宴会币');
  assert.equal(matCount(h.uid, 'lottery_ticket'), ticketBefore + 1, '档位奖抽奖券 +1');
  const row = db().prepare('SELECT * FROM game_banquets WHERE id=?').get(bid);
  assert.equal(row.status, 'settled');
  assert.equal(row.popularity_gained, 33, '人气按到场 2/6 比例：round(100*2/6)=33');
  assert.ok(row.settled_at > 0);
  // 收入加成随结算消失
  const e2 = await fastfoodEps(h.tok);
  assert.equal(e2, e0, `结算后 eps 回落：${e2} == ${e0}`);
  // 已结算的宴会不能再随礼
  const g2 = await regUser(22);
  setProfile(g2.uid, {diamond: 1000});
  r = await gift(g2.tok, bid, 'diamond');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BANQUET_ENDED');
});

test('宴会商店：宴会币买胶卷 + 日限 20、钻石买小鱼、30 级门、宴会币不足、BAD_SKU', async () => {
  const u = await regUser(30);
  // <30 级：LEVEL_LOW（先过限购，胶卷当日 0 次）
  let r = await buyShop(u.tok, 'banquet_film_roll');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LEVEL_LOW');
  setProfile(u.uid, {level: 30});
  // 宴会币不足
  r = await buyShop(u.tok, 'banquet_film_roll');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_BANQUET_COIN');
  giveMat(u.uid, 'banquet_coin', 1000);
  // 买胶卷：5 币 1 个
  r = await buyShop(u.tok, 'banquet_film_roll');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'film_roll'), 1);
  assert.equal(matCount(u.uid, 'banquet_coin'), 995);
  // 再买 19 个到日限 20，第 21 次 LIMIT_REACHED
  for (let i = 0; i < 19; i++) {
    r = await buyShop(u.tok, 'banquet_film_roll');
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  assert.equal(matCount(u.uid, 'film_roll'), 20);
  r = await buyShop(u.tok, 'banquet_film_roll');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LIMIT_REACHED');
  // 钻石区：小鱼 200 钻
  setProfile(u.uid, {diamond: 500});
  r = await buyShop(u.tok, 'banquet_fish_small');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'fish_small'), 1);
  assert.equal(profile(u.uid).diamond, 300);
  // 未知 sku
  r = await buyShop(u.tok, 'no_such_banquet_sku');
  assert.equal(r.s, 404); assert.equal(errCode(r.j), 'BAD_SKU');
});

test('触发：8 星拍戏自动开小型宴（is_auto、不占周次）；<30 级不触发；已有进行中宴会不重复触发', async () => {
  // <30 级：拍 8 星也不触发
  const low = await regUser(40);
  giveMat(low.uid, 'film_roll', 5); // P1 ③ 起拍戏耗胶卷 ×1
  db().prepare('UPDATE game_artists SET charm=10000 WHERE user_id=? AND artist_key=?').run(low.uid, 'anqi');
  let r = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', script_key: 'small', idem_key: idem()}, low.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.work.stars, 8, '魅力 10000 应为 8 星');
  let b = await banquet(low.tok);
  assert.equal(b.j.myBanquet, null, '<30 级不触发宴会');
  // ≥30 级：拍 8 星触发小型宴，is_auto，不占周次
  const u = await regUser(41);
  giveMat(u.uid, 'film_roll', 5); // P1 ③ 起拍戏耗胶卷 ×1（本测拍 2 次）
  setProfile(u.uid, {level: 30});
  db().prepare('UPDATE game_artists SET charm=10000 WHERE user_id=? AND artist_key=?').run(u.uid, 'anqi');
  r = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', script_key: 'small', idem_key: idem()}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.work.stars, 8);
  b = await banquet(u.tok);
  assert.equal(b.s, 200);
  assert.ok(b.j.myBanquet, '8 星拍戏应触发宴会');
  assert.equal(b.j.myBanquet.tier, 'small');
  assert.equal(b.j.hosted_this_week, 0, '触发宴会不占每周 2 次');
  const row = db().prepare('SELECT * FROM game_banquets WHERE host_id=? AND status=?').get(u.uid, 'active');
  assert.equal(row.is_auto, 1);
  // 已有进行中宴会：再拍 8 星不重复触发（仍只有 1 场）
  r = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', script_key: 'small', idem_key: idem()}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_banquets WHERE host_id=? AND status='active'").get(u.uid).n, 1);
});
