// 20 家店全上（用户 2026-12-02 23:44 决定①，后端补 7–20 号店定义）：
// 跑法：NODE_TEST_CONTEXT=1 node test/game-shops-20.test.mjs（:memory: 库，不碰线上）
// 覆盖：① 配置表 14 家店全量（名/楼层/领域/解锁级/开店费/每分钟收益/5 件设备）+ 小游戏框架挂接（每店恰一个框架，按 mock game 字段）
//       + identityShopUnlockLevels 已是 20 级梯子；② 开店门（等级不够/钞票不够/重复开）+ 开店扣费精确 + 新店不开人才；
//       ③ 新店经济：state eps、升级费公式 (10 + 0.1×级)、设备升级费 base×20、收钱；④ 小游戏开局（每框架 1 家店 + 错框架 BAD_SHOP）；
//       ⑤ 店上限：Lv.1 6 家、Lv.6 7 家、Lv.71 20 家封顶。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'shops20_user' + n, email: 'shops20_' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const fund = (uid, cash, level) => db().prepare('UPDATE game_profiles SET cash=?, level=? WHERE user_id=?').run(cash, level, uid);
const prof = (uid) => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const unlock = (tok, shopKey) => call('POST', '/api/game/shop/unlock', {shop_key: shopKey, idem_key: idem()}, tok);
const state = (tok) => call('GET', '/api/game/state', null, tok);
const mall = (tok) => call('GET', '/api/game/mall', null, tok);
const setMall = (uid, lvl) => db().prepare('INSERT INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,?,0,100000,6) ON CONFLICT(user_id) DO UPDATE SET mall_level=excluded.mall_level').run(uid, lvl);

// 23:44 决定① + mock.js SHOPS/SHOP_EQUIPMENT 原样（开店费是 mock/布局稿建议值，F11 阶段 4 校准，见 game-config 注释）
// 每分钟收益：用户 2026-12-03 06:30 定按策划重标表（pet-shop-gap-analysis-v1.md §二，×1.6 从美妆 480 起）
const EXPECT = {
  pet: {name: '宠物店', floor: 3, domain: '商贸', unlockLevel: 35, unlockCash: 250000, baseCashPerMin: 768, items: ['宠物笼', '洗澡台', '美容台', '收银台', '寄养区'], game: 'stock'},
  flower: {name: '花店', floor: 3, domain: '时尚', unlockLevel: 40, unlockCash: 800000, baseCashPerMin: 1229, items: ['花架', '冷藏柜', '包装台', '收银台', '插花区'], game: 'outfit'},
  book: {name: '书店', floor: 3, domain: '商贸', unlockLevel: 45, unlockCash: 2500000, baseCashPerMin: 1966, items: ['书架', '阅读区', '收银台', '展示柜', '借阅台'], game: 'stock'},
  jewel: {name: '珠宝店', floor: 4, domain: '时尚', unlockLevel: 50, unlockCash: 8000000, baseCashPerMin: 3146, items: ['珠宝柜', '展示台', '鉴定台', '收银台', '保险柜'], game: 'outfit'},
  sport: {name: '运动用品店', floor: 4, domain: '潮玩', unlockLevel: 55, unlockCash: 25000000, baseCashPerMin: 5033, items: ['货架', '展示区', '试穿区', '收银台', '器材区'], game: 'cook'},
  home: {name: '家居生活馆', floor: 4, domain: '商贸', unlockLevel: 60, unlockCash: 80000000, baseCashPerMin: 8053, items: ['样板间', '货架', '收银台', '展示柜', '定制台'], game: 'stock'},
  baby: {name: '母婴店', floor: 5, domain: '商贸', unlockLevel: 65, unlockCash: 250000000, baseCashPerMin: 12885, items: ['货架', '试用区', '收银台', '展示柜', '课堂区'], game: 'cook'},
  appliance: {name: '电器店', floor: 5, domain: '商贸', unlockLevel: 70, unlockCash: 800000000, baseCashPerMin: 20616, items: ['货架', '展示区', '维修台', '收银台', '体验区'], game: 'stock'},
  stationery: {name: '文具店', floor: 6, domain: '商贸', unlockLevel: 75, unlockCash: 2400000000, baseCashPerMin: 32985, items: ['货架', '展示柜', '收银台', '定制台', '书写区'], game: 'outfit'},
  bag: {name: '箱包店', floor: 6, domain: '时尚', unlockLevel: 80, unlockCash: 7200000000, baseCashPerMin: 52777, items: ['展示柜', '货架', '收银台', '修复台', '橱窗'], game: 'outfit'},
  gym: {name: '健身房', floor: 6, domain: '潮玩', unlockLevel: 85, unlockCash: 21600000000, baseCashPerMin: 84442, items: ['器械区', '瑜伽室', '更衣室', '前台', '淋浴区'], game: 'cook'},
  cinema: {name: '电影院', floor: 7, domain: '潮玩', unlockLevel: 90, unlockCash: 64800000000, baseCashPerMin: 135108, items: ['放映厅', '售票处', '零食柜', '座椅区', '海报墙'], game: 'outfit'},
  salon: {name: '美发沙龙', floor: 7, domain: '时尚', unlockLevel: 95, unlockCash: 194400000000, baseCashPerMin: 216173, items: ['洗发区', '剪发椅', '染发区', '美甲台', '前台'], game: 'cook'},
  arcade: {name: '游戏厅', floor: 7, domain: '潮玩', unlockLevel: 100, unlockCash: 583200000000, baseCashPerMin: 345876, items: ['娃娃机区', '赛车区', '跳舞机', 'VR 区', '兑币机'], game: 'stock'},
};

test('配置表：14 家新店全量 + 小游戏框架挂接 + 20 级解锁梯子', () => {
  assert.equal(Object.keys(CFG.shops).length, 20, '店总数 20');
  for (const [key, e] of Object.entries(EXPECT)) {
    const c = CFG.shops[key];
    assert.ok(c, `缺店 ${key}`);
    assert.equal(c.name, e.name, `${key} 店名`);
    assert.equal(c.floor, e.floor, `${key} 楼层`);
    assert.equal(c.domain, e.domain, `${key} 领域`);
    assert.equal(c.unlockLevel, e.unlockLevel, `${key} 解锁级`);
    assert.equal(c.unlockCash, e.unlockCash, `${key} 开店费`);
    assert.equal(c.baseCashPerMin, e.baseCashPerMin, `${key} 每分钟收益`);
    assert.deepEqual(c.items, e.items, `${key} 5 件设备`);
    // 每家新店恰在一个小游戏框架里，且与 mock 的 game 字段一致
    const frameworks = Object.entries(CFG.minigames).filter(([, g]) => g.shops.includes(key)).map(([k]) => k);
    assert.deepEqual(frameworks, [e.game], `${key} 框架应为 ${e.game}`);
  }
  assert.deepEqual(CFG.identityShopUnlockLevels, [1, 5, 10, 15, 20, 25, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100], '赚速门梯子已是 20 级（本批不改门）');
  // 旧 6 家店一个字没动
  assert.equal(CFG.shops.fastfood.baseCashPerMin, 30);
  assert.equal(CFG.shops.beauty.unlockCash, 80000);
});

test('开店门：等级不够 / 钞票不够 / 重复开；开店扣费精确；新店不开人才', async () => {
  const {tok, uid} = await regUser(1);
  fund(uid, 1000000, 34);
  const low = await unlock(tok, 'pet');
  assert.equal(low.j.error.code, 'LEVEL_TOO_LOW', JSON.stringify(low.j));
  assert.equal(prof(uid).cash, 1000000, '被拒不扣费');
  fund(uid, 100000, 35);
  const poor = await unlock(tok, 'pet');
  assert.equal(poor.j.error.code, 'INSUFFICIENT_CASH', JSON.stringify(poor.j));
  fund(uid, 1000000, 35);
  const ok = await unlock(tok, 'pet');
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  assert.equal(ok.j.unlocked, 'pet');
  assert.deepEqual(ok.j.staff_unlocked, [], '新店对口人才名字待定，开店不送人');
  assert.equal(prof(uid).cash, 750000, '扣开店费 250000');
  assert.equal(db().prepare('SELECT COUNT(*) n FROM game_shops WHERE user_id=? AND shop_key=?').get(uid, 'pet').n, 1);
  const again = await unlock(tok, 'pet');
  assert.equal(again.j.error.code, 'SHOP_ALREADY_UNLOCKED', JSON.stringify(again.j));
  assert.equal(prof(uid).cash, 750000, '重复开不扣费');
  // 最贵的一家：100 级 + 5832 亿
  const {tok: tok2, uid: uid2} = await regUser(2);
  fund(uid2, 583200000000, 100);
  const big = await unlock(tok2, 'arcade');
  assert.equal(big.s, 200, JSON.stringify(big.j));
  assert.equal(prof(uid2).cash, 0, '游戏厅开店费 583200000000 全扣');
});

test('新店经济：eps、升级费、设备费、收钱', async () => {
  const {tok, uid} = await regUser(3);
  fund(uid, 100000000, 35);
  const ok = await unlock(tok, 'pet');
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  const st = await state(tok);
  const pet = st.j.shops.find(s => s.shop_key === 'pet');
  assert.ok(pet, 'state 里有宠物店');
  assert.equal(pet.level, 1);
  // eps = 768/60 × (1 + 派工代表加成 + 商场 Lv.1 1%)：只断言在合理区间，不硬编派工数（重标后 768，旧 150 作废）
  assert.ok(pet.eps_per_sec > 768 / 60 && pet.eps_per_sec < 768 / 60 * 1.05, `宠物店 eps ${pet.eps_per_sec} 应在基础 12.8 附近`);
  assert.equal(st.j.shop_items.filter(i => i.shop_key === 'pet').length, 5, '宠物店 5 件设备全量返回 Lv.0');
  // 升级费 = 线性费 Lv.1：ceil(1 × 10,000 × (768/30)^0.45) = 43024（旧式按每分钟收益 × 10.1 分钟作废）
  const petFee = Math.ceil(1 * 10000 * Math.pow(768 / 30, 0.45));
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'pet', target: 'shop', idem_key: idem()}, tok);
  assert.equal(up.s, 200, JSON.stringify(up.j));
  assert.equal(up.j.level, 2);
  assert.equal(up.j.cost, petFee, '升级响应含 cost 字段 = 线性费');
  assert.equal(prof(uid).cash, 100000000 - 250000 - petFee, '升级费按线性费精确扣');
  // 设备升级：item_1 Lv.0→1 = ceil(768 × 20 × 1) = 15360（重标后 768，旧 150→3000 作废）
  const eq = await call('POST', '/api/game/shop/upgrade', {shop_key: 'pet', target: 'item', item_key: 'item_1', idem_key: idem()}, tok);
  assert.equal(eq.s, 200, JSON.stringify(eq.j));
  assert.equal(eq.j.level, 1);
  assert.equal(prof(uid).cash, 100000000 - 250000 - petFee - 15360, '设备费 15360');
  // 收钱（自动入账）：把 last_seen_at 拨回 1 小时前，collect 调用的 gameAuth 先结 1h 再回显
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - 3600 * 1000, uid);
  const cashBefore = prof(uid).cash;
  const col = await call('POST', '/api/game/collect', {shop_key: 'pet', idem_key: idem()}, tok);
  assert.equal(col.s, 200, JSON.stringify(col.j));
  assert.ok(col.j.cash > cashBefore, `收钱应到账，${cashBefore} → ${col.j.cash}`);
});

test('小游戏开局：每框架 1 家新店能开，错框架 BAD_SHOP', async () => {
  const {tok, uid} = await regUser(4);
  fund(uid, 100000000000, 100);
  for (const k of ['sport', 'pet', 'flower']) { const r = await unlock(tok, k); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  const start = async (gameKey, shopKey) => call('POST', '/api/game/minigame/start', {game_key: gameKey, shop_key: shopKey, idem_key: idem()}, tok);
  const c1 = await start('cook', 'sport');
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.ok(c1.j.session_id, '运动用品店 cook 开局应有 session');
  const c2 = await start('stock', 'pet');
  assert.equal(c2.s, 200, JSON.stringify(c2.j));
  const c3 = await start('outfit', 'flower');
  assert.equal(c3.s, 200, JSON.stringify(c3.j));
  const wrong = await start('cook', 'pet');
  assert.equal(wrong.j.error.code, 'BAD_SHOP', '宠物店没有 cook 框架');
  const locked = await start('cook', 'gym');
  assert.equal(locked.j.error.code, 'SHOP_LOCKED', '未解锁的店开不了局');
});

test('店上限：Lv.1 6 家、Lv.6 7 家、Lv.71 20 家封顶', async () => {
  const {tok, uid} = await regUser(5);
  assert.equal((await mall(tok)).j.shop_limit, 6);
  assert.equal((await mall(tok)).j.shop_limit_defined, 20);
  setMall(uid, 6);
  assert.equal((await mall(tok)).j.shop_limit, 7, 'Lv.6 公式 7 家，20 家定义不再截住');
  setMall(uid, 71);
  assert.equal((await mall(tok)).j.shop_limit, 20, 'Lv.71 公式 20 家');
  setMall(uid, 100);
  assert.equal((await mall(tok)).j.shop_limit, 20, 'Lv.100 仍封顶 20 家');
});
