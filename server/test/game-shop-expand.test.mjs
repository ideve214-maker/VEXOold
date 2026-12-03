// 拓展等级 + 致富经 2.5（V3 §12/§2.2）：店铺等级上限 = 50 × (拓展等级 + 1)，每 50 级拓展 1 次耗拓展图纸（blueprint）；
// 拓展费用（用户 2026-12-03 13:24 定）：10/30/50/80/120/150/180，之后每次 +30（拓满 7 级共 620 张）；
// 拓展收入加成：每级 +5% 进 (1+B) 池，按店序倍率：1–6 店 ×1、7–13 店 ×1.5、14–20 店 ×2；
// 商战商城加拓展图纸 1,000 war_coin/张、每日 1 张。
// 注意：店铺升级到上限须先拓展——game.test.mjs「100 级升 101 级」与 batch1「1000→1001」两测试已按此改（先置拓展等级）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-shop-expand.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2);
const clock = () => nowMs;
let srv, base, seq = 0;
const idem = () => 'idem-' + (++seq) + '-' + nowMs;
test.before(async () => { srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1', clock}); await new Promise(r => srv.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => srv.close());
const call = async (m, p, body, t) => { const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined}); return {s: r.status, j: await r.json()}; };
const regUser = async (n) => { const reg = await call('POST', '/api/auth/register', {agree: true, username: 'exp_user' + n, email: 'exp' + n + '@x.test', password: 'Passw0rd123'}); assert.equal(reg.s, 200, JSON.stringify(reg.j)); await call('GET', '/api/game/profile', null, reg.j.token); return {tok: reg.j.token, uid: reg.j.user.id}; };
const db = () => srv.db;
const fund = (uid, cash) => db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(cash, uid);
const giveMat = (uid, key, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, key, n);
const matCount = (uid, key) => (db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key) || {count: 0}).count;
const setShop = (uid, shop, level, expand = 0) => db().prepare('UPDATE game_shops SET level=?, expand_level=? WHERE user_id=? AND shop_key=?').run(level, expand, uid, shop);
const addShopRow = (uid, shop, level) => db().prepare('INSERT INTO game_shops(user_id,shop_key,level,accrued_cash,accrued_updated_at,unlocked_at,total_upgrade_spent,expand_level) VALUES(?,?,?,?,?,?,?,0)').run(uid, shop, level, 0, nowMs, nowMs, 0);
const expandRead = (tok) => call('GET', '/api/game/shop/expand', null, tok);
const expand = (tok, shop, key) => call('POST', '/api/game/shop/expand', {shop_key: shop, idem_key: key || idem()}, tok);

test('配置：费用表 + 步长 + 上限 50 + 加成 5% + 店序倍率', () => {
  const c = CFG.shopExpand;
  assert.equal(c.levelsPerExpand, 50);
  assert.deepEqual(c.costTable, [10, 30, 50, 80, 120, 150, 180]);
  assert.equal(c.costStepAfterTable, 30);
  assert.equal(c.costTable.reduce((a, b) => a + b, 0), 620, '拓满 7 级共 620 张');
  assert.equal(c.bonusPerLevel, 0.05);
  assert.deepEqual(c.orderMultipliers, [[6, 1], [13, 1.5], [20, 2]]);
  // 店序：CFG.shops 键顺序 1–6 快餐..美妆、7–13 宠物..母婴、14–20 家电..游戏厅
  const keys = Object.keys(CFG.shops);
  assert.equal(keys.length, 20);
  assert.deepEqual(keys.slice(0, 6), ['fastfood', 'supermarket', 'clothing', 'toy', 'dessert', 'beauty']);
  assert.deepEqual(keys.slice(6, 13), ['pet', 'flower', 'book', 'jewel', 'sport', 'home', 'baby']);
  assert.deepEqual(keys.slice(13), ['appliance', 'stationery', 'bag', 'gym', 'cinema', 'salon', 'arcade']);
});

test('查询：新号只有快餐店 1 级、拓展 0 级、上限 50、加成 0%、下级费用 10 张', async () => {
  const u = await regUser(1);
  const r = await expandRead(u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.blueprint, 0);
  assert.equal(r.j.shops.length, 1, '新号只解锁了快餐店');
  assert.deepEqual(r.j.shops[0], {shop_key: 'fastfood', name: '快餐店', level: 1, expand_level: 0, level_cap: 50, expand_bonus_pct: 0, expand_cost_next: 10});
});

test('拓展：到上限才能拓；Lv.1 扣 10 张、上限 100、加成 5%；重放幂等；Lv.2 扣 30 张', async () => {
  const u = await regUser(2);
  setShop(u.uid, 'fastfood', 50);
  const short = await expand(u.tok, 'fastfood');
  assert.equal(short.s, 400, JSON.stringify(short.j));
  assert.equal(short.j.error.code, 'BLUEPRINT_SHORT', '0 张图纸拓不动');
  giveMat(u.uid, 'blueprint', 10);
  const k = idem();
  const r1 = await expand(u.tok, 'fastfood', k);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  assert.equal(r1.j.expand_level, 1);
  assert.equal(r1.j.level, 50);
  assert.equal(r1.j.level_cap, 100);
  assert.equal(r1.j.expand_bonus_pct, 5);
  assert.equal(r1.j.expand_cost_next, 30);
  assert.equal(r1.j.blueprint, 0);
  assert.equal(matCount(u.uid, 'blueprint'), 0, '10 张扣完');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason='shop_expand'").get(u.uid).n, 1);
  const r1r = await expand(u.tok, 'fastfood', k);
  assert.equal(r1r.j.expand_level, 1, '重放返回同一等级');
  assert.equal(matCount(u.uid, 'blueprint'), 0, '重放不重复扣图纸');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason='shop_expand'").get(u.uid).n, 1);
  const early = await expand(u.tok, 'fastfood');
  assert.equal(early.s, 400, JSON.stringify(early.j));
  assert.equal(early.j.error.code, 'SHOP_NOT_AT_CAP', '50 级未到 100 上限，拓不动');
  setShop(u.uid, 'fastfood', 100, 1);
  giveMat(u.uid, 'blueprint', 30);
  const r2 = await expand(u.tok, 'fastfood');
  assert.equal(r2.s, 200, JSON.stringify(r2.j));
  assert.equal(r2.j.expand_level, 2);
  assert.equal(r2.j.level_cap, 150);
  assert.equal(r2.j.expand_bonus_pct, 10);
  assert.equal(r2.j.expand_cost_next, 50);
  const rd = await expandRead(u.tok);
  assert.equal(rd.j.shops[0].expand_level, 2);
  assert.equal(rd.j.shops[0].expand_bonus_pct, 10);
});

test('错码：SHOP_LOCKED / SHOP_NOT_AT_CAP', async () => {
  const u = await regUser(3);
  const locked = await expand(u.tok, 'arcade');
  assert.equal(locked.s, 400, JSON.stringify(locked.j));
  assert.equal(locked.j.error.code, 'SHOP_LOCKED', '未解锁的店拓不动');
  const early = await expand(u.tok, 'fastfood');
  assert.equal(early.j.error.code, 'SHOP_NOT_AT_CAP', '1 级未到 50 上限');
});

test('升级上限拦截 + 祖父条款：50 级升不动；60 级旧店先拓后升', async () => {
  const u = await regUser(4);
  fund(u.uid, 10000000);
  setShop(u.uid, 'fastfood', 50);
  const blocked = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, u.tok);
  assert.equal(blocked.s, 400, JSON.stringify(blocked.j));
  assert.equal(blocked.j.error.code, 'SHOP_EXPAND_REQUIRED', '50 级到上限，升级被拦');
  // 祖父条款：上线前已 60 级的旧店（拓展 0 级、上限 50）同样升不动，但可直接拓展（60 ≥ 50）
  setShop(u.uid, 'fastfood', 60);
  const blocked2 = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, u.tok);
  assert.equal(blocked2.j.error.code, 'SHOP_EXPAND_REQUIRED', '超上限旧店也升不动');
  giveMat(u.uid, 'blueprint', 10);
  const ex = await expand(u.tok, 'fastfood');
  assert.equal(ex.s, 200, JSON.stringify(ex.j));
  assert.equal(ex.j.expand_level, 1);
  assert.equal(ex.j.level_cap, 100);
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, u.tok);
  assert.equal(up.s, 200, JSON.stringify(up.j));
  assert.equal(up.j.level, 61, '拓展后可继续升');
  assert.equal(up.j.expand_level, 1);
  assert.equal(up.j.level_cap, 100);
});

test('收入加成：快餐 50 级拓展 1 级，eps 比值 = 1.0855/1.0355（委任 1.7% + 打理 0.85% + 商场 1%）', async () => {
  const u = await regUser(5);
  setShop(u.uid, 'fastfood', 50);
  const st0 = await call('GET', '/api/game/state', null, u.tok);
  const e0 = st0.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.equal(st0.j.shops.find(s => s.shop_key === 'fastfood').expand_level, 0);
  assert.equal(st0.j.shops.find(s => s.shop_key === 'fastfood').level_cap, 50);
  giveMat(u.uid, 'blueprint', 10);
  const ex = await expand(u.tok, 'fastfood');
  assert.equal(ex.s, 200, JSON.stringify(ex.j));
  const st1 = await call('GET', '/api/game/state', null, u.tok);
  const ff = st1.j.shops.find(s => s.shop_key === 'fastfood');
  assert.equal(ff.expand_level, 1);
  assert.equal(ff.level_cap, 100);
  assert.equal(ff.expand_bonus_pct, 5);
  const e1 = ff.eps_per_sec;
  assert.ok(Math.abs(e1 / e0 - 1.0855 / 1.0355) < 1e-9, `拓展后 eps 比值 ${e1 / e0}，期望 ${1.0855 / 1.0355}`);
});

test('店序倍率：宠物（7 号店）1 级 +7.5%，家电（14 号店）1 级 +10%', async () => {
  const u = await regUser(6);
  addShopRow(u.uid, 'pet', 50);
  addShopRow(u.uid, 'appliance', 50);
  giveMat(u.uid, 'blueprint', 20);
  const p1 = await expand(u.tok, 'pet');
  assert.equal(p1.s, 200, JSON.stringify(p1.j));
  assert.equal(p1.j.expand_bonus_pct, 7.5, '宠物 1 级 ×1.5 = +7.5%');
  const a1 = await expand(u.tok, 'appliance');
  assert.equal(a1.s, 200, JSON.stringify(a1.j));
  assert.equal(a1.j.expand_bonus_pct, 10, '家电 1 级 ×2 = +10%');
  const rd = await expandRead(u.tok);
  const byKey = Object.fromEntries(rd.j.shops.map(s => [s.shop_key, s]));
  assert.equal(byKey.pet.expand_bonus_pct, 7.5);
  assert.equal(byKey.appliance.expand_bonus_pct, 10);
  assert.equal(byKey.fastfood.expand_bonus_pct, 0);
});

test('商战商城：拓展图纸 1,000 战币/张、每日 1 张；买 1 张 +1 图纸，第 2 张限购', async () => {
  const u = await regUser(7);
  const st = await call('GET', '/api/game/store', null, u.tok);
  const item = st.j.war_shop.find(x => x.sku === 'war_expand_blueprint_1');
  assert.ok(item, '商战商城有拓展图纸');
  assert.equal(item.price_war_coin, 1000);
  assert.deepEqual(item.limit, {period: 'daily', count: 1});
  assert.deepEqual(item.contents, {materials: {blueprint: 1}});
  // 商战商城购买要 ≥3 名人才：种子林小满 + 再补 2 名
  db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,NULL,?,'test')").run(u.uid, 'guwanqing', nowMs);
  db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,NULL,?,'test')").run(u.uid, 'chengyu', nowMs);
  giveMat(u.uid, 'war_coin', 1000);
  const b1 = await call('POST', '/api/game/store/buy', {sku: 'war_expand_blueprint_1', idem_key: idem()}, u.tok);
  assert.equal(b1.s, 200, JSON.stringify(b1.j));
  assert.equal(matCount(u.uid, 'blueprint'), 1, '买到 1 张拓展图纸');
  assert.equal(matCount(u.uid, 'war_coin'), 0, '扣 1,000 战币');
  giveMat(u.uid, 'war_coin', 1000);
  const b2 = await call('POST', '/api/game/store/buy', {sku: 'war_expand_blueprint_1', idem_key: idem()}, u.tok);
  assert.equal(b2.s, 400, JSON.stringify(b2.j));
  assert.equal(b2.j.error.code, 'LIMIT_REACHED', '每日限 1 张');
});
