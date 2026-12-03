// 商城新增 V1（2026-12-02 主聊派单）：钻石礼包 6 档 + 录用通知限量 1 件（2026-12-03 用户定，V3 §14 ④）+ 商战商城 12 件 + 会馆/宴会商城展示 + 限购
// 跑法：NODE_TEST_CONTEXT=1 node test/game-mall.test.mjs（:memory: 库，不碰线上）
// 覆盖：① store() 返五店 + 5 页签 + 三币余额；② 钻石礼包买成功/钻石不足/日限 1/5000 档 30 天称号；
// ③ 商战商城买成功/3 人才门/商战币不足/日限 5/周限 1/月限 1/称号；④ 会馆 sku 未加会馆 → NOT_IN_GUILD（会馆商城已随 item 4 会馆系统上线）/宴会 sku → LEVEL_LOW（宴会商城已随 item 4 宴会系统上线，30 级门）；
// ⑤ 未知 sku → BAD_SKU；⑥ 幂等重放（钻石礼包 + 纯材料商战单）不双扣双发。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let srv, base, seq = 0;
const idem = () => 'idem-' + (++seq) + '-' + Date.now();
test.before(async () => {
  srv = createApp({rateLimitMode: 'strict', adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const regUser = async (n) => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'mall_user' + n, email: 'mall' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token); // 触发建档
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const setProfile = (uid, sql) => srv.db.prepare(sql).run(uid);
const matCount = (uid, key) => {
  const r = srv.db.prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const giveMat = (uid, key, n) => srv.db.prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, key, n);
const buy = (tok, sku) => call('POST', '/api/game/store/buy', {sku, idem_key: idem()}, tok);
const profile = (uid) => srv.db.prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);

test('store() 返七店 + 5 页签 + 三币余额（新号三币全 0）', async () => {
  const {tok} = await regUser(1);
  const r = await call('GET', '/api/game/store', null, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.diamond_packs.length, 9, '钻石礼包 6 档 + 录用通知限量 1 件（V3 §14 ④）+ 阅历卡 2 件（V3 §15）');
  assert.equal(r.j.war_shop.length, 15, '商战商城 15 件（2.5 加拓展图纸 war_expand_blueprint_1 + 阅历卡 2 件 V3 §15）');
  assert.equal(r.j.guild_shop.length, 23, '会馆商城 23 件（21 件 + 阅历卡 2 件 V3 §15）');
  assert.equal(r.j.banquet_shop.length, 20, '宴会商城 20 件（原 15 + P1 ② 香水三档 + 阅历卡 2 件 V3 §15）');
  assert.equal(r.j.perfume_shop.length, 3, '香水商城 3 件（P1 ②）');
  assert.equal(r.j.film_city_shop.length, 3, '影视城商店 3 件（胶卷 1 件 + 阅历卡 2 件 V3 §15）');
  assert.equal(r.j.film_diamond_shop.length, 1, '主商城钻石胶卷 1 件（用户 2026-12-03 06:30 定⑥）');
  assert.equal(r.j.mall_tabs.length, 5, '商城页签 5 个');
  assert.deepEqual(r.j.balances.war_coin, 0);
  assert.deepEqual(r.j.balances.guild_coin, 0);
  assert.deepEqual(r.j.balances.banquet_coin, 0);
  const p100 = r.j.diamond_packs.find(x => x.sku === 'diamond_pack_100');
  assert.equal(p100.price_diamond, 100);
  assert.equal(p100.contents.cash, 25000, '奸商价：小礼包钞票 50000→25000');
  assert.deepEqual(p100.contents.materials, {lottery_ticket: 2, star_shard: 5, random_material: 2});
  assert.deepEqual(p100.limit, {period: 'daily', count: 1});
  const hn = r.j.diamond_packs.find(x => x.sku === 'mall_hire_notice_1');
  assert.ok(hn, '主商城钻石页有录用通知（V3 §14 ④）');
  assert.equal(hn.price_diamond, 100, '录用通知 100 钻石/张');
  assert.deepEqual(hn.contents.materials, {hire_notice: 1});
  assert.deepEqual(hn.limit, {period: 'weekly', count: 1}, '每周 1 张');
  // 奸商价 6 档全表（diamond-pack-merchant-price-v1.md，价格/限购不变，只减内容）
  const packContents = Object.fromEntries(r.j.diamond_packs.map(p => [p.sku, {price: p.price_diamond, cash: p.contents.cash, materials: p.contents.materials, title: p.contents.title ? p.contents.title.name : null}]));
  assert.deepEqual(packContents.diamond_pack_200, {price: 200, cash: 50000, materials: {lottery_ticket: 5, star_shard: 10, random_material: 5, starup_fragment: 2}, title: null});
  assert.deepEqual(packContents.diamond_pack_500, {price: 500, cash: 125000, materials: {lottery_ticket: 10, star_shard: 25, random_material: 10, starup_fragment: 5, charm_fragment: 2}, title: null});
  assert.deepEqual(packContents.diamond_pack_1000, {price: 1000, cash: 250000, materials: {lottery_ticket: 20, star_shard: 50, random_material: 20, starup_fragment: 10, charm_fragment: 5, talent_fragment: 2}, title: null});
  assert.deepEqual(packContents.diamond_pack_2000, {price: 2000, cash: 500000, materials: {lottery_ticket: 40, star_shard: 100, random_material: 40, starup_fragment: 20, charm_fragment: 10, talent_fragment: 5, toolbox: 1}, title: null});
  assert.deepEqual(packContents.diamond_pack_5000, {price: 5000, cash: 1250000, materials: {lottery_ticket: 100, star_shard: 250, random_material: 100, starup_fragment: 50, charm_fragment: 25, talent_fragment: 12, toolbox: 1}, title: '钻石大亨'});
  const war = r.j.war_shop.find(x => x.sku === 'war_challenge_card');
  assert.equal(war.price_war_coin, 50);
  assert.deepEqual(war.limit, {period: 'daily', count: 5});
  const g = r.j.guild_shop.find(x => x.sku === 'guild_star_shard_10');
  assert.equal(g.price_guild_coin, 50);
  assert.equal(g.unlock_level, 1);
  const b = r.j.banquet_shop.find(x => x.sku === 'banquet_fish_small');
  assert.equal(b.price_diamond, 200);
  assert.equal(r.j.mall_tabs.find(t => t.key === 'war').require_staff, 3);
  assert.equal(r.j.mall_tabs.find(t => t.key === 'banquet').require_level, 30);
});

test('钻石礼包：买成功 + 钻石不足 + 日限 1 + 5000 档 30 天称号', async () => {
  const {tok, uid} = await regUser(2);
  setProfile(uid, 'UPDATE game_profiles SET diamond=1000 WHERE user_id=?');
  // 成功：钻石小礼包
  const before = profile(uid);
  const r1 = await buy(tok, 'diamond_pack_100');
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  const after = profile(uid);
  assert.equal(after.diamond, before.diamond - 100, '钻石 1000→900');
  assert.equal(after.cash, before.cash + 25000, '钞票 +25000（奸商价）');
  assert.equal(matCount(uid, 'lottery_ticket'), 2, '抽奖券 +2（奸商价）');
  // 星光直接 +5，随机材料 2 落在 star_shard/starup_fragment/freshness 三池，总和 +7
  const pool = matCount(uid, 'star_shard') + matCount(uid, 'starup_fragment') + matCount(uid, 'freshness');
  assert.equal(pool, 7, '星光 5 + 随机 2 = 池子总和 7，实测 ' + pool);
  // 钻石不足：用没买过的 200 档（100 档今天已买过，先报限购，不走到余额校验）
  setProfile(uid, 'UPDATE game_profiles SET diamond=50 WHERE user_id=?');
  const r2 = await buy(tok, 'diamond_pack_200');
  assert.equal(r2.s, 400);
  assert.equal(r2.j.error.code, 'INSUFFICIENT_DIAMOND', JSON.stringify(r2.j));
  // 日限 1：100 档已买过，再买（新 idem_key）→ LIMIT_REACHED
  setProfile(uid, 'UPDATE game_profiles SET diamond=1000 WHERE user_id=?');
  const r3 = await buy(tok, 'diamond_pack_100');
  assert.equal(r3.s, 400);
  assert.equal(r3.j.error.code, 'LIMIT_REACHED', JSON.stringify(r3.j));
  // 5000 档：30 天称号「钻石大亨」
  setProfile(uid, 'UPDATE game_profiles SET diamond=10000 WHERE user_id=?');
  const before5 = profile(uid);
  const r5 = await buy(tok, 'diamond_pack_5000');
  assert.equal(r5.s, 200, JSON.stringify(r5.j));
  assert.equal(profile(uid).diamond, before5.diamond - 5000);
  assert.equal(profile(uid).cash, before5.cash + 1250000, '限定礼包钞票 +1250000（奸商价）');
  assert.equal(matCount(uid, 'toolbox'), 1, '工具箱 +1（奸商价：3→1）');
  assert.equal(matCount(uid, 'title:钻石大亨'), 1, '称号材料 title:钻石大亨');
  const t = srv.db.prepare('SELECT * FROM game_titles WHERE user_id=? AND title=?').get(uid, '钻石大亨');
  assert.ok(t, 'game_titles 有钻石大亨');
  assert.ok(t.expires_at > Date.now() + 29 * 86400 * 1000 && t.expires_at <= Date.now() + 30 * 86400 * 1000, '30 天有效期，实测 ' + t.expires_at);
});

test('商战商城：3 人才门 + 商战币不足 + 买成功 + 日限 5 + 周限 1 + 月限 1 + 称号', async () => {
  const {tok, uid} = await regUser(3);
  giveMat(uid, 'war_coin', 1000);
  // 3 人才门：新号只有林小满 1 名
  const r0 = await buy(tok, 'war_challenge_card');
  assert.equal(r0.s, 400);
  assert.equal(r0.j.error.code, 'WAR_LOCKED', JSON.stringify(r0.j));
  // 商战币不足（再招 2 名人才解锁）
  srv.db.prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,NULL,?,?)').run(uid, 'sutang', Date.now(), 'test');
  srv.db.prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,NULL,?,?)').run(uid, 'guwanqing', Date.now(), 'test');
  srv.db.prepare("UPDATE game_materials SET count=10 WHERE user_id=? AND material_key='war_coin'").run(uid);
  const r1 = await buy(tok, 'war_challenge_card');
  assert.equal(r1.s, 400);
  assert.equal(r1.j.error.code, 'INSUFFICIENT_WAR_COIN', JSON.stringify(r1.j));
  // 买成功：挑战卡 ×1（50 商战币）
  giveMat(uid, 'war_coin', 10000);
  const before = matCount(uid, 'war_coin');
  const r2 = await buy(tok, 'war_challenge_card');
  assert.equal(r2.s, 200, JSON.stringify(r2.j));
  assert.equal(matCount(uid, 'war_coin'), before - 50);
  assert.equal(matCount(uid, 'challenge_card'), 1);
  // 日限 5：再买 4 次成功（共 5 次），第 6 次 LIMIT_REACHED
  for (let i = 0; i < 4; i++) {
    const r = await buy(tok, 'war_challenge_card');
    assert.equal(r.s, 200, '第 ' + (i + 2) + ' 次应成功：' + JSON.stringify(r.j));
  }
  assert.equal(matCount(uid, 'challenge_card'), 5);
  const r6 = await buy(tok, 'war_challenge_card');
  assert.equal(r6.s, 400);
  assert.equal(r6.j.error.code, 'LIMIT_REACHED', JSON.stringify(r6.j));
  // 周限 1：钻石 ×50（500 商战币）
  const d0 = profile(uid).diamond;
  const w0 = matCount(uid, 'war_coin');
  const r7 = await buy(tok, 'war_diamond_50');
  assert.equal(r7.s, 200, JSON.stringify(r7.j));
  assert.equal(profile(uid).diamond, d0 + 50, '钻石 +50');
  assert.equal(matCount(uid, 'war_coin'), w0 - 500);
  const r8 = await buy(tok, 'war_diamond_50');
  assert.equal(r8.s, 400);
  assert.equal(r8.j.error.code, 'LIMIT_REACHED', JSON.stringify(r8.j));
  // 月限 1：钻石 ×200（2000 商战币）
  const r9 = await buy(tok, 'war_diamond_200');
  assert.equal(r9.s, 200, JSON.stringify(r9.j));
  assert.equal(profile(uid).diamond, d0 + 250, '钻石累计 +250');
  const r10 = await buy(tok, 'war_diamond_200');
  assert.equal(r10.s, 400);
  assert.equal(r10.j.error.code, 'LIMIT_REACHED', JSON.stringify(r10.j));
  // 称号：商战王者（10000 商战币，月限 1，30 天）
  giveMat(uid, 'war_coin', 20000);
  const r11 = await buy(tok, 'war_title_king');
  assert.equal(r11.s, 200, JSON.stringify(r11.j));
  assert.equal(matCount(uid, 'title:商战王者'), 1);
  const t = srv.db.prepare('SELECT * FROM game_titles WHERE user_id=? AND title=?').get(uid, '商战王者');
  assert.ok(t && t.expires_at > Date.now() + 29 * 86400 * 1000, '商战王者 30 天有效期');
});

// 会馆商城已随 item 4 会馆系统上线（未加会馆买报 NOT_IN_GUILD，见 game-guild.test.mjs）；
// 宴会商城已随 item 4 宴会系统上线（未满 30 级买报 LEVEL_LOW，买成功见 game-banquet.test.mjs）；未知 sku → BAD_SKU。
test('会馆 sku 未加会馆 → NOT_IN_GUILD；宴会 sku 未满 30 级 → LEVEL_LOW；未知 sku → BAD_SKU', async () => {
  const {tok} = await regUser(4);
  const r1 = await buy(tok, 'guild_star_shard_10');
  assert.equal(r1.s, 400);
  assert.equal(r1.j.error.code, 'NOT_IN_GUILD', JSON.stringify(r1.j));
  const r2 = await buy(tok, 'banquet_outfit_low');
  assert.equal(r2.s, 400);
  assert.equal(r2.j.error.code, 'LEVEL_LOW', JSON.stringify(r2.j));
  const r3 = await buy(tok, 'no_such_sku');
  assert.equal(r3.s, 404);
  assert.equal(r3.j.error.code, 'BAD_SKU', JSON.stringify(r3.j));
});

test('幂等重放不双扣双发（钻石礼包 + 纯材料商战单）', async () => {
  const {tok, uid} = await regUser(5);
  setProfile(uid, 'UPDATE game_profiles SET diamond=1000 WHERE user_id=?');
  // 商战解锁：3 名人才（开局林小满 + 再招 2 名）
  srv.db.prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,NULL,?,?)').run(uid, 'sutang', Date.now(), 'test');
  srv.db.prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,NULL,?,?)').run(uid, 'guwanqing', Date.now(), 'test');
  giveMat(uid, 'war_coin', 1000);
  // 钻石礼包重放
  const k1 = idem();
  const a1 = await call('POST', '/api/game/store/buy', {sku: 'diamond_pack_100', idem_key: k1}, tok);
  assert.equal(a1.s, 200, JSON.stringify(a1.j));
  const a2 = await call('POST', '/api/game/store/buy', {sku: 'diamond_pack_100', idem_key: k1}, tok);
  assert.equal(a2.s, 200);
  assert.equal(a2.j.idempotent, true, '重放应标 idempotent');
  assert.equal(profile(uid).diamond, 900, '钻石只扣一次 1000→900');
  assert.equal(matCount(uid, 'lottery_ticket'), 2, '抽奖券只发一次（奸商价 +2）');
  // 纯材料商战单重放（不走 applyDelta，靠 recordLedger 锚 idem_key）
  const k2 = idem();
  const b1 = await call('POST', '/api/game/store/buy', {sku: 'war_challenge_card', idem_key: k2}, tok);
  assert.equal(b1.s, 200, JSON.stringify(b1.j));
  const b2 = await call('POST', '/api/game/store/buy', {sku: 'war_challenge_card', idem_key: k2}, tok);
  assert.equal(b2.s, 200);
  assert.equal(b2.j.idempotent, true, '重放应标 idempotent');
  assert.equal(matCount(uid, 'war_coin'), 950, '商战币只扣一次 1000→950');
  assert.equal(matCount(uid, 'challenge_card'), 1, '挑战卡只发一次');
});

test('反馈 #3 ①：store() 返 purchases（只含当前周期有行、现行五店配置的 sku）；storeBuy 回显新 count；过期/删档行不返', async () => {
  const {tok, uid} = await regUser(50);
  setProfile(uid, 'UPDATE game_profiles SET diamond=1000 WHERE user_id=?');
  const store = async () => (await call('GET', '/api/game/store', null, tok)).j;
  assert.deepEqual((await store()).purchases, {}, '新号 purchases 为空对象');
  // 买 2 瓶普通香水：每次回显 count 递增 + period_key
  let r = await buy(tok, 'perfume_common');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.purchases.perfume_common.count, 1);
  const dayKey = r.j.purchases.perfume_common.period_key;
  assert.ok(/^d:\d{4}-\d{2}-\d{2}$/.test(dayKey), dayKey);
  r = await buy(tok, 'perfume_common');
  assert.equal(r.j.purchases.perfume_common.count, 2);
  assert.equal(r.j.purchases.perfume_common.period_key, dayKey);
  // 钻石礼包 100 档：买 1 次，回显 count 1
  r = await buy(tok, 'diamond_pack_100');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.purchases.diamond_pack_100.count, 1);
  assert.equal(r.j.purchases.diamond_pack_100.period_key, dayKey);
  // store() 的 purchases 与回显一致
  let p = (await store()).purchases;
  assert.equal(p.perfume_common.count, 2);
  assert.equal(p.diamond_pack_100.count, 1);
  assert.equal(Object.keys(p).length, 2, '只含买过的 2 个 sku');
  // 删档商品的旧行 + 过期周期的行不返
  srv.db.prepare("INSERT INTO game_store_purchases(user_id,sku,period_key,count,updated_at) VALUES(?,?,?,?,?)").run(uid, 'deleted_sku', dayKey, 3, Date.now());
  srv.db.prepare("INSERT INTO game_store_purchases(user_id,sku,period_key,count,updated_at) VALUES(?,?,?,?,?)").run(uid, 'perfume_common', 'd:2000-01-01', 5, Date.now());
  p = (await store()).purchases;
  assert.equal(p.perfume_common.count, 2, '过期行不覆盖当前行');
  assert.ok(!('deleted_sku' in p), '删档 sku 不返');
  assert.equal(Object.keys(p).length, 2);
  // 重放：同一 idem_key 返缓存，purchases 仍是买完后的数（不双计）
  const k = idem();
  r = await call('POST', '/api/game/store/buy', {sku: 'perfume_collection', idem_key: k}, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.purchases.perfume_collection.count, 1);
  const r2 = await call('POST', '/api/game/store/buy', {sku: 'perfume_collection', idem_key: k}, tok);
  assert.equal(r2.s, 200, JSON.stringify(r2.j));
  assert.equal(r2.j.idempotent, true);
  assert.equal(r2.j.purchases.perfume_collection.count, 1, '重放不双计');
  assert.equal(matCount(uid, 'perfume_collection'), 1);
});
