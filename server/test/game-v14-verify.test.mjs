// 时尚都市 · 后端 V1.4 首批独立验证（测试旁聊）
// 对照接口用例文件 fashion-mall-game-test-cases-v1.4-interfaces.md（RST-04 新映射 / X-08 ×1,000 / LBD-04 商战币版）
// 跑法：node --test test/game-v14-verify.test.mjs（:memory: 库，不碰线上、不部署）
// 覆盖：分段费率边界 + 校准值、#18 进货全矩阵、每日结算（工资/租金/税/清算/新手保护/派驻等级/卖店/复工）、
// VB 加速卡 4 张（含离线 ×2 / ×2.4）、人才档位（专精加成/日上限/升星价/抽奖权重 2640 抽卡方检验/派工位）。
// 与后端自测 game.test.mjs 的区别：每组用全新用户、可算期望值全写死；响应形状按契约逐项核对。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let srv, base, adminTok, seq = 0;
const idem = () => 'idem-v14-' + (++seq) + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
const H = 3600 * 1000;
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  const login = await call('POST', '/api/admin/auth/login', {username: 'ops_usr', password: 'OpsUsrPass1'});
  adminTok = login.j.token;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const db = () => srv.db;
const todayKey = () => new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Shanghai'});
const ydayKey = () => new Date(Date.now() - 24 * H).toLocaleDateString('en-CA', {timeZone: 'Asia/Shanghai'});

let userN = 0;
async function makeUser() {
  userN++;
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'v14_user' + userN, email: `v14_${userN}@x.test`, password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
}
const grantVb = (uid, n) => call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: n, currency: 'vb', note: 'verify', idem_key: idem()}, adminTok);
const setLevelCash = (uid, level, cash) => db().prepare('UPDATE game_profiles SET level=?, cash=? WHERE user_id=?').run(level, cash, uid);
const epsOf = async (tok, shopKey) => {
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  return st.j.shops.find(s => s.shop_key === shopKey).eps_per_sec;
};
// 进货对局：开局 + 按目标星级交分（3★ done 30 / 2★ done 18 / 1★ done 6 / 0★ done 0，0 错 0 连击）
async function restockFinish(tok, shopKey, stars) {
  const rs = await call('POST', '/api/game/shop/restock', {shop_key: shopKey, idem_key: idem()}, tok);
  assert.equal(rs.s, 200, JSON.stringify(rs.j));
  const done = {3: 30, 2: 18, 1: 6, 0: 0}[stars];
  const fin = await call('POST', '/api/game/minigame/finish', {session_id: rs.j.session_id, ops_summary: {done, errors: 0, max_combo: 0}, score_claim: done * 100, idem_key: idem()}, tok);
  assert.equal(fin.s, 200, JSON.stringify(fin.j));
  assert.equal(fin.j.stars, stars, JSON.stringify(fin.j));
  return fin.j;
}

// ============ A. 分段费率（INT-04）============
test('A1 分段费率段边界：99→100 ×1.10、100→101 ×1.05、500→501 ×1.02', async () => {
  const u = await makeUser();
  const epsAt = async lv => {
    db().prepare('UPDATE game_shops SET level=? WHERE user_id=? AND shop_key=?').run(lv, u.uid, 'fastfood');
    return epsOf(u.tok, 'fastfood');
  };
  const e99 = await epsAt(99), e100 = await epsAt(100), e101 = await epsAt(101);
  assert.ok(Math.abs(e100 / e99 - 1.10) < 1e-9, `99→100 倍率 ${e100 / e99}（旧 bug 是 1.05）`);
  assert.ok(Math.abs(e101 / e100 - 1.05) < 1e-9, `100→101 倍率 ${e101 / e100}`);
  const e500 = await epsAt(500), e501 = await epsAt(501);
  assert.ok(Math.abs(e501 / e500 - 1.02) < 1e-9, `500→501 倍率 ${e501 / e500}`);
  db().prepare('UPDATE game_shops SET level=1 WHERE user_id=? AND shop_key=?').run(u.uid, 'fastfood');
});

test('A2 分段费率校准值：Lv.100 快餐 ≈12.5万/分钟、Lv.500 ≈3.7×10^13/分钟、Lv.1000 ≈7.5×10^17/分钟', async () => {
  const u = await makeUser();
  const perMinAt = async lv => {
    db().prepare('UPDATE game_shops SET level=? WHERE user_id=? AND shop_key=?').run(lv, u.uid, 'fastfood');
    return (await epsOf(u.tok, 'fastfood')) * 60;
  };
  const m100 = await perMinAt(100);
  assert.ok(Math.abs(m100 / (10 * 1.1 ** 99) - 1) < 0.001, `Lv.100 每分钟 ${m100}，期望 10×1.1^99 ≈ 125278`);
  const m500 = await perMinAt(500);
  assert.ok(Math.abs(m500 / (10 * 1.1 ** 99 * 1.05 ** 400) - 1) < 0.001, `Lv.500 每分钟 ${m500}，期望 10×1.1^99×1.05^400 ≈ 3.75×10^13`);
  const m1000 = await perMinAt(1000);
  assert.ok(Math.abs(m1000 / (10 * 1.1 ** 99 * 1.05 ** 400 * 1.02 ** 500) - 1) < 0.001, `Lv.1000 每分钟 ${m1000}，期望 ≈ 7.48×10^17`);
  db().prepare('UPDATE game_shops SET level=1 WHERE user_id=? AND shop_key=?').run(u.uid, 'fastfood');
});

test('A3 升级费：Lv.100 升 101 级费用 = 每分钟收益 × (5+0.05×100) 分钟', async () => {
  const u = await makeUser();
  db().prepare('UPDATE game_shops SET level=100 WHERE user_id=? AND shop_key=?').run(u.uid, 'fastfood');
  const perMin = (await epsOf(u.tok, 'fastfood')) * 60;
  const expectCost = Math.ceil(perMin * (5 + 0.05 * 100));
  setLevelCash(u.uid, 10, 100000000);
  const before = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, u.tok);
  assert.equal(up.s, 200, JSON.stringify(up.j));
  assert.equal(up.j.level, 101);
  assert.equal(before - up.j.cash, expectCost, `升级费 ${before - up.j.cash} vs 期望 ${expectCost}`);
  db().prepare('UPDATE game_shops SET level=1 WHERE user_id=? AND shop_key=?').run(u.uid, 'fastfood');
});

// ============ B. 进货 #18（RST-01~07、INT-10）============
test('B1 RST-01 非框架店 BAD_SHOP、未解锁框架店 SHOP_LOCKED、超市 200', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  const bad = await call('POST', '/api/game/shop/restock', {shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(bad.j.error.code, 'BAD_SHOP');
  const locked = await call('POST', '/api/game/shop/restock', {shop_key: 'beauty', idem_key: idem()}, u.tok);
  assert.equal(locked.j.error.code, 'SHOP_LOCKED');
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(un.j.unlocked, 'supermarket');
  assert.deepEqual(un.j.staff_unlocked, ['sutang']);
  const ok = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(ok.s, 400, '超市开店即满货架 12h，应 STOCK_FULL');
  assert.equal(ok.j.error.code, 'STOCK_FULL');
});

test('B2 RST-02 响应形状（TEST-002 已修）：shop_key/stock_hours/cash/boxes_max 全在且值对；boxes_per_session 作废（用户 23:24 定 boxes_max）', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  const rs = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(rs.s, 200, JSON.stringify(rs.j));
  assert.equal(rs.j.shop_key, 'supermarket');
  assert.ok(rs.j.session_id);
  assert.equal(rs.j.stock_hours, 2, '开局时货架余量 2h');
  assert.equal(rs.j.cash, 999500, '开局时现金 = 1,000,000 − 开店费 500');
  assert.equal(rs.j.restock_left, 9, '开局扣 1 次免费进货');
  assert.equal(rs.j.boxes_max, 4, '单次最多 4 箱（用户 23:24 定字段名 boxes_max）');
  assert.equal(rs.j.boxes_per_session, undefined, 'boxes_per_session 已作废（用户 23:24），契约待同步改 boxes_max');
  assert.equal(typeof rs.j.seed, 'number');
  assert.ok(rs.j.duration_sec > 0, '对局字段 seed/duration_sec 在');
});

test('B3 RST-03 免费次数：9 次 + 恢复时间到 → 回满 10；跨天回到 10；0 次 → RESTOCK_NONE_LEFT', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  const today = todayKey();
  db().prepare('UPDATE game_profiles SET restock_left=9, restock_recover_at=?, restock_day=? WHERE user_id=?').run(Date.now() - 1000, today, u.uid);
  const st1 = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st1.j.restock.left, 10, '恢复时间已到，应回满 10');
  db().prepare('UPDATE game_profiles SET restock_left=3, restock_day=? WHERE user_id=?').run(ydayKey(), u.uid);
  const st2 = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st2.j.restock.left, 10, '跨天应回到 10');
  db().prepare('UPDATE game_profiles SET restock_left=0, restock_recover_at=NULL, restock_day=? WHERE user_id=?').run(today, u.uid);
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  const none = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(none.j.error.code, 'RESTOCK_NONE_LEFT');
  db().prepare('UPDATE game_profiles SET restock_left=10, restock_day=? WHERE user_id=?').run(today, u.uid);
});

test('B4 RST-04 星级→箱数→小时与价：3★=4 箱 +10h、2★=3 箱 +9h、1★=2 箱 +6h、0★=1 箱 +3h；价按实际补进小时折算', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  const perMin = 18; // 超市 Lv.1、无派工：每分钟 18
  const full = Math.ceil(perMin * 720 * 0.6); // 7776
  const setStock = h => db().prepare('UPDATE game_shop_stock SET stock_hours=? WHERE user_id=? AND shop_key=?').run(h, u.uid, 'supermarket');
  const cash = () => db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  setStock(2);
  let c0 = cash();
  const f3 = await restockFinish(u.tok, 'supermarket', 3);
  assert.equal(f3.boxes_received, 4);
  assert.equal(f3.hours_added, 10);
  assert.equal(f3.stock_hours, 12);
  assert.equal(f3.restock_cost, Math.ceil(full * (10 / 12)), `3★ 价 ${f3.restock_cost} vs 期望 ${Math.ceil(full * 10 / 12)}`);
  assert.equal(c0 - cash(), f3.restock_cost);
  setStock(2);
  const f0 = await restockFinish(u.tok, 'supermarket', 0);
  assert.equal(f0.boxes_received, 1);
  assert.equal(f0.hours_added, 3);
  assert.equal(f0.stock_hours, 5);
  assert.equal(f0.restock_cost, Math.ceil(full * (3 / 12)));
  setStock(2);
  const f2 = await restockFinish(u.tok, 'supermarket', 2);
  assert.equal(f2.boxes_received, 3);
  assert.equal(f2.hours_added, 9);
  assert.equal(f2.stock_hours, 11);
  assert.equal(f2.restock_cost, Math.ceil(full * (9 / 12)));
  setStock(2);
  const f1 = await restockFinish(u.tok, 'supermarket', 1);
  assert.equal(f1.boxes_received, 2);
  assert.equal(f1.hours_added, 6);
  assert.equal(f1.stock_hours, 8);
  assert.equal(f1.restock_cost, Math.ceil(full * (6 / 12)));
});

test('B4b RST-04 封顶：余 11h + 3★ 只补 1h、收 1/12 价（主聊已裁决按小时折算，契约 §A0 已改）', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  db().prepare('UPDATE game_shop_stock SET stock_hours=11 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  const f = await restockFinish(u.tok, 'supermarket', 3);
  assert.equal(f.boxes_received, 4, '接到的箱数仍是 4（星级定）');
  assert.equal(f.hours_added, 1, '只补进 1 小时');
  assert.equal(f.stock_hours, 12);
  assert.equal(f.restock_cost, Math.ceil(7776 * (1 / 12)), `按小时收 ${f.restock_cost}；按箱数应收满价 7776（主聊已裁决按小时，契约 §A0 已改）`);
});

test('B5 RST-05 收益×2 期间进货价仍按基础收入算', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  await grantVb(u.uid, 500);
  const buy = await call('POST', '/api/game/store/buy', {sku: 'boost_income_x2', idem_key: idem()}, u.tok);
  assert.equal(buy.s, 200, JSON.stringify(buy.j));
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  const f = await restockFinish(u.tok, 'supermarket', 3);
  assert.equal(f.restock_cost, Math.ceil(7776 * (10 / 12)), '×2 生效时进货价仍按基础每分钟 18 算，不翻倍');
});

test('B6 RST-06 年卡自动进货（白盒：开关无写口，DB 置 auto_restock_on=1）：补满、扣 1 次、按小时扣费（TEST-003）、30 分钟内只补一次；无年卡不补', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  await grantVb(u.uid, 500);
  const buy = await call('POST', '/api/game/store/buy', {sku: 'card_yearly', idem_key: idem()}, u.tok);
  assert.equal(buy.s, 200, JSON.stringify(buy.j));
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  db().prepare('UPDATE game_profiles SET auto_restock_on=1, auto_restock_at=0, restock_left=10, restock_day=? WHERE user_id=?').run(todayKey(), u.uid);
  const cash0 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  await call('GET', '/api/game/profile', null, u.tok);
  const st = db().prepare('SELECT stock_hours FROM game_shop_stock WHERE user_id=? AND shop_key=?').get(u.uid, 'supermarket').stock_hours;
  assert.ok(Math.abs(st - 12) < 0.01, `自动进货补满 12h（profile 调用后售出几毫秒，容差 0.01），实 ${st}`);
  assert.equal(db().prepare('SELECT restock_left FROM game_profiles WHERE user_id=?').get(u.uid).restock_left, 9, '扣 1 次免费次数');
  const paid = cash0 - db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  await call('GET', '/api/game/profile', null, u.tok);
  const st2 = db().prepare('SELECT stock_hours FROM game_shop_stock WHERE user_id=? AND shop_key=?').get(u.uid, 'supermarket').stock_hours;
  assert.ok(Math.abs(st2 - 2) < 0.01, `30 分钟节流：立即再调 profile 不重复补，实 ${st2}`);
  // 无年卡：开关开着也不补
  const u2 = await makeUser();
  setLevelCash(u2.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u2.tok);
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u2.uid, 'supermarket');
  db().prepare('UPDATE game_profiles SET auto_restock_on=1, auto_restock_at=0 WHERE user_id=?').run(u2.uid);
  await call('GET', '/api/game/profile', null, u2.tok);
  const st3 = db().prepare('SELECT stock_hours FROM game_shop_stock WHERE user_id=? AND shop_key=?').get(u2.uid, 'supermarket').stock_hours;
  assert.ok(Math.abs(st3 - 2) < 0.01, `无年卡不自动进货，实 ${st3}`);
  // 扣费断言放最后：主聊已裁决 + 契约 §A0 已改，进货价按实际补进小时折算。2h→12h 补 10h，应收 10/12×7776=6480。
  // 实现 maybeAutoRestock 按箱数收（ceil 4 箱 → 7776）。TEST-003：年卡自动进货多扣 1296。
  assert.equal(paid, 6480, `自动进货应按小时扣 6480，实扣 ${paid}（TEST-003）`);
});

test('B7 RST-07 货架按时间扣：余 0.5h 只卖 0.5h 的货；空架不产钱；离线按货架余量截断', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  const setStock = h => db().prepare('UPDATE game_shop_stock SET stock_hours=? WHERE user_id=? AND shop_key=?').run(h, u.uid, 'supermarket');
  const setAccrued = (cash, agoMs) => db().prepare('UPDATE game_shops SET accrued_cash=?, accrued_updated_at=? WHERE user_id=? AND shop_key=?').run(cash, Date.now() - agoMs, u.uid, 'supermarket');
  setStock(0.5); setAccrued(0, H);
  const st1 = await call('GET', '/api/game/state', null, u.tok);
  const sup1 = st1.j.shops.find(s => s.shop_key === 'supermarket');
  assert.equal(sup1.accrued_cash, Math.floor(0.3 * 1800), `0.5h 只卖 540（0.3/秒 × 1800 秒），实得 ${sup1.accrued_cash}`);
  assert.ok(Math.abs(sup1.stock_hours - 0) < 0.01, `货架卖空，余 ${sup1.stock_hours}`);
  setAccrued(0, H);
  const st2 = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st2.j.shops.find(s => s.shop_key === 'supermarket').accrued_cash, 0, '空架再过 1 小时仍不产钱');
  // 离线截断：另起用户，离线 10h、货架 2h → 超市只结 2h，快餐按 6h 上限结
  const u2 = await makeUser();
  setLevelCash(u2.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u2.tok);
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u2.uid, 'supermarket');
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - 10 * H, u2.uid);
  const p = await call('GET', '/api/game/profile', null, u2.tok);
  const perShop = Object.fromEntries(p.j.offline.per_shop.map(x => [x.shop_key, x.cash]));
  assert.equal(perShop.supermarket, Math.floor(0.3 * 7200), `超市离线只结 2h = 2160，实得 ${perShop.supermarket}`);
  assert.equal(perShop.fastfood, Math.floor((10 / 60) * 21600), `快餐离线按 6h 上限结 3600，实得 ${perShop.fastfood}`);
  assert.equal(p.j.offline.cash, perShop.supermarket + perShop.fastfood);
  const st3 = await call('GET', '/api/game/state', null, u2.tok);
  assert.ok(Math.abs(st3.j.shops.find(s => s.shop_key === 'supermarket').stock_hours - 0) < 0.01, '离线卖掉的 2h 已从货架扣掉');
});

// ============ C. 每日结算（X-04）============
function seedYesterdayIncome(uid, amount, shopKey = 'fastfood') {
  db().prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(uid, amount, 0, 0, 0, 'collect', shopKey, 'verify-settle-' + Date.now() + '-' + Math.random(), Date.now() - 24 * H);
}
async function settlementRows(tok) {
  const s = await call('GET', '/api/game/settlement', null, tok);
  assert.equal(s.s, 200, JSON.stringify(s.j));
  return s.j.settlements;
}

test('C1 X-04 结算基本盘：昨天收入 100 万 → 租金 5 万 + 工资 1.2 万（林小满青铜 ×1.2）+ 税 9.38 万，现金 50 万 → 344200；派驻 +1', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 500000);
  db().prepare('UPDATE game_profiles SET created_at=? WHERE user_id=?').run(Date.now() - 2 * 24 * H, u.uid);
  db().prepare('UPDATE game_staff SET assigned_shop_key=?, assigned_at=? WHERE user_id=? AND staff_key=?').run('fastfood', Date.now() - 2 * 24 * H, u.uid, 'linxiaoman');
  seedYesterdayIncome(u.uid, 1000000);
  await call('GET', '/api/game/profile', null, u.tok);
  const rows = await settlementRows(u.tok);
  const y = rows[0];
  assert.equal(y.income, 1000000);
  assert.equal(y.rent, 50000);
  assert.equal(y.wages, 12000, `工资应为 100万×1%×1星×1.2=12000，实得 ${y.wages}`);
  assert.equal(y.net_profit, 938000);
  assert.equal(y.tax, 93800, `商场 1 级税 10%，实得 ${y.tax}`);
  assert.equal(y.cash_after, 344200);
  assert.equal(y.status, 'settled');
  assert.equal(y.loss_days, 0);
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st.j.staff.find(x => x.staff_key === 'linxiaoman').dispatch_level, 1);
  // 幂等：再调一次 profile 不重复结算
  await call('GET', '/api/game/profile', null, u.tok);
  assert.equal((await settlementRows(u.tok)).length, rows.length, '同一天不重复写结算行');
});

test('C2 X-04 税档：商场 5 级 11%、10 级 12%、100 级封顶 30%', async () => {
  for (const [mallLevel, rate] of [[5, 0.11], [10, 0.12], [100, 0.30]]) {
    const u = await makeUser();
    setLevelCash(u.uid, 10, 500000);
    await call('GET', '/api/game/profile', null, u.tok);
    db().prepare('INSERT OR IGNORE INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,1,0,100000,6)').run(u.uid);
    db().prepare('UPDATE game_mall SET mall_level=? WHERE user_id=?').run(mallLevel, u.uid);
    db().prepare('UPDATE game_profiles SET created_at=? WHERE user_id=?').run(Date.now() - 2 * 24 * H, u.uid);
    seedYesterdayIncome(u.uid, 1000000);
    await call('GET', '/api/game/profile', null, u.tok);
    const y = (await settlementRows(u.tok))[0];
    assert.equal(y.rent, 50000);
    assert.equal(y.wages, 0, '无人派工，工资 0');
    assert.equal(y.net_profit, 950000);
    assert.ok(Math.abs(y.tax - 950000 * rate) < 0.01, `商场 ${mallLevel} 级税 ${rate * 100}%，实得 ${y.tax}（浮点容差）`);
    assert.ok(Math.abs(y.cash_after - (500000 - 50000 - 950000 * rate)) < 0.01, `cash_after ${y.cash_after}`);
  }
});

test('C3 X-04 多人头工资：林小满 1.2 万 + 乔一诺（白银 ×1.5）1.5 万 = 2.7 万', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  db().prepare('UPDATE game_profiles SET created_at=? WHERE user_id=?').run(Date.now() - 2 * 24 * H, u.uid);
  db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?, 'qiaoyinuo', 1, NULL, ?, 'draw')").run(u.uid, Date.now());
  db().prepare('UPDATE game_staff SET assigned_shop_key=?, assigned_at=? WHERE user_id=? AND staff_key IN (?, ?)').run('fastfood', Date.now() - 2 * 24 * H, u.uid, 'linxiaoman', 'qiaoyinuo');
  seedYesterdayIncome(u.uid, 1000000);
  await call('GET', '/api/game/profile', null, u.tok);
  const y = (await settlementRows(u.tok))[0];
  assert.equal(y.wages, 27000, `工资应为 12000+15000，实得 ${y.wages}`);
  assert.equal(y.net_profit, 923000);
  assert.equal(y.tax, 92300);
  assert.equal(y.cash_after, 830700);
});

test('C4 X-04 工资付不起 → 休假（不欠账）+ 复工补交：leave_wage 12000，复工扣 12000 清休假；二次复工 NOT_ON_LEAVE', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 100);
  db().prepare('UPDATE game_profiles SET created_at=? WHERE user_id=?').run(Date.now() - 2 * 24 * H, u.uid);
  db().prepare('UPDATE game_staff SET assigned_shop_key=?, assigned_at=? WHERE user_id=? AND staff_key=?').run('fastfood', Date.now() - 2 * 24 * H, u.uid, 'linxiaoman');
  seedYesterdayIncome(u.uid, 1000000);
  await call('GET', '/api/game/profile', null, u.tok);
  const y = (await settlementRows(u.tok))[0];
  assert.equal(y.wages, 0, '现金不够，实付工资 0');
  assert.equal(y.cash_after, 100 - 50000 - 95000, '现金 100 − 租金 5 万 − 税 9.5 万 = −144900');
  assert.equal(y.loss_days, 1);
  const st = await call('GET', '/api/game/state', null, u.tok);
  const lm = st.j.staff.find(x => x.staff_key === 'linxiaoman');
  assert.equal(lm.on_leave, true);
  assert.equal(lm.leave_wage, 12000);
  db().prepare('UPDATE game_profiles SET cash=50000 WHERE user_id=?').run(u.uid);
  const re = await call('POST', '/api/game/staff/resume', {staff_key: 'linxiaoman', idem_key: idem()}, u.tok);
  assert.equal(re.s, 200, JSON.stringify(re.j));
  assert.equal(re.j.wage_paid, 12000);
  assert.equal(re.j.cash, 38000);
  const st2 = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st2.j.staff.find(x => x.staff_key === 'linxiaoman').on_leave, false);
  const re2 = await call('POST', '/api/game/staff/resume', {staff_key: 'linxiaoman', idem_key: idem()}, u.tok);
  assert.equal(re2.j.error.code, 'NOT_ON_LEAVE');
});

test('C5 X-04 新手保护恒覆盖（主聊重点）：连续 4 天亏损，第 4 天仍只 warn_red、不清算、不重置，店还在', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 100);
  db().prepare('UPDATE game_profiles SET created_at=? WHERE user_id=?').run(Date.now() - 5 * 24 * H, u.uid);
  db().prepare('UPDATE game_staff SET assigned_shop_key=?, assigned_at=? WHERE user_id=? AND staff_key=?').run('fastfood', Date.now() - 5 * 24 * H, u.uid, 'linxiaoman');
  for (let k = 1; k <= 4; k++) {
    db().prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(u.uid, 1000, 0, 0, 0, 'collect', 'fastfood', 'verify-loss-' + Date.now() + '-' + k, Date.now() - k * 24 * H);
  }
  await call('GET', '/api/game/profile', null, u.tok);
  const rows = await settlementRows(u.tok);
  assert.equal(rows[0].status, 'warn_red', `第 4 天应仍是 warn_red（新手保护），实为 ${rows[0].status}`);
  assert.equal(rows[0].loss_days, 4);
  assert.equal(rows[1].status, 'warn_red');
  assert.equal(rows[1].loss_days, 3);
  assert.equal(rows[2].status, 'warn_yellow');
  assert.equal(rows[2].loss_days, 2);
  assert.equal(rows[3].status, 'settled');
  assert.equal(rows[3].loss_days, 1);
  assert.deepEqual(rows[0].detail.liquidated, [], '新手保护下第 4 天不卖店');
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.ok(st.j.shops.some(x => x.shop_key === 'fastfood'), '快餐店还在');
  assert.equal(db().prepare('SELECT mall_level FROM game_mall WHERE user_id=?').get(u.uid)?.mall_level ?? 1, 1, '商场等级不动');
});

test('C6 X-04 清算（白盒：商场 5 级 + 建档 10 天，绕过新手保护）：第 4 天卖超市（50% 变现）、商场 −5、状态 liquidated', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 200000);
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(un.s, 200, JSON.stringify(un.j));
  for (let i = 0; i < 11; i++) await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, u.tok);
  for (let i = 0; i < 10; i++) await call('POST', '/api/game/shop/upgrade', {shop_key: 'supermarket', target: 'shop', idem_key: idem()}, u.tok);
  const asg = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(asg.j.assigned_shop_key, 'fastfood');
  const spentSuper = db().prepare('SELECT total_upgrade_spent FROM game_shops WHERE user_id=? AND shop_key=?').get(u.uid, 'supermarket').total_upgrade_spent;
  assert.ok(spentSuper > 1000, `超市累计升级投入 ${spentSuper}`);
  db().prepare('INSERT OR IGNORE INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,5,0,100000,6)').run(u.uid);
  db().prepare('UPDATE game_profiles SET created_at=?, cash=100 WHERE user_id=?').run(Date.now() - 10 * 24 * H, u.uid);
  db().prepare('UPDATE game_staff SET assigned_at=? WHERE user_id=? AND staff_key=?').run(Date.now() - 4 * 24 * H, u.uid, 'linxiaoman');
  for (let k = 1; k <= 4; k++) {
    db().prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(u.uid, 1000, 0, 0, 0, 'collect', 'fastfood', 'verify-liq-' + Date.now() + '-' + k, Date.now() - k * 24 * H);
  }
  await call('GET', '/api/game/profile', null, u.tok);
  const rows = await settlementRows(u.tok);
  assert.equal(rows[0].status, 'liquidated');
  assert.equal(rows[0].loss_days, 0);
  assert.ok(rows[0].cash_after > 0);
  assert.equal(rows[0].detail.liquidated[0].shop_key, 'supermarket', '卖等级最低的店（超市 11 级 < 快餐 12 级）');
  assert.equal(rows[0].detail.liquidated[0].sale, spentSuper * 0.5);
  assert.equal(rows[1].status, 'warn_red');
  assert.equal(rows[2].status, 'warn_yellow');
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.ok(st.j.shops.some(x => x.shop_key === 'fastfood' && x.level === 12));
  assert.ok(!st.j.shops.some(x => x.shop_key === 'supermarket'), '超市已被清算卖掉');
  assert.equal(db().prepare('SELECT mall_level FROM game_mall WHERE user_id=?').get(u.uid).mall_level, 1, '商场 5−5=1');
});

test('C7 X-04 破产保护卡（白盒）：清算日免一次清算、亏损清零、现金置 0、店还在、卡已消耗、商场不动', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 100000);
  await call('GET', '/api/game/profile', null, u.tok);
  await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  await grantVb(u.uid, 50);
  const buy = await call('POST', '/api/game/store/buy', {sku: 'boost_protection', idem_key: idem()}, u.tok);
  assert.equal(buy.s, 200, JSON.stringify(buy.j));
  db().prepare('INSERT OR IGNORE INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,5,0,100000,6)').run(u.uid);
  db().prepare('UPDATE game_profiles SET created_at=?, cash=100 WHERE user_id=?').run(Date.now() - 10 * 24 * H, u.uid);
  db().prepare('UPDATE game_staff SET assigned_at=? WHERE user_id=? AND staff_key=?').run(Date.now() - 4 * 24 * H, u.uid, 'linxiaoman');
  for (let k = 1; k <= 4; k++) {
    db().prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(u.uid, 1000, 0, 0, 0, 'collect', 'fastfood', 'verify-prot-' + Date.now() + '-' + k, Date.now() - k * 24 * H);
  }
  await call('GET', '/api/game/profile', null, u.tok);
  const rows = await settlementRows(u.tok);
  assert.equal(rows[0].status, 'protected');
  assert.equal(rows[0].cash_after, 0);
  assert.equal(rows[0].loss_days, 0);
  assert.equal(rows[0].detail.protected, true);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_boosts WHERE user_id=? AND boost_key='protection'").get(u.uid).n, 0, '保护卡已消耗');
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.ok(st.j.shops.some(x => x.shop_key === 'fastfood'), '快餐店还在');
  assert.equal(db().prepare('SELECT mall_level FROM game_mall WHERE user_id=?').get(u.uid).mall_level, 5, '没卖店，商场等级不动');
});

test('C8 X-04 派驻等级封顶 50：49 级连结两天，第一天到 50，第二天不动', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 500000);
  db().prepare('UPDATE game_profiles SET created_at=? WHERE user_id=?').run(Date.now() - 3 * 24 * H, u.uid);
  db().prepare('UPDATE game_staff SET assigned_shop_key=?, assigned_at=?, dispatch_level=? WHERE user_id=? AND staff_key=?').run('fastfood', Date.now() - 3 * 24 * H, 49, u.uid, 'linxiaoman');
  seedYesterdayIncome(u.uid, 1000000);
  await call('GET', '/api/game/profile', null, u.tok);
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st.j.staff.find(x => x.staff_key === 'linxiaoman').dispatch_level, 50);
});

test('C9 X-04 主动卖店：按累计升级投入 50% 变现、不扣商场级；最后一家 LAST_SHOP', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  for (let i = 0; i < 3; i++) await call('POST', '/api/game/shop/upgrade', {shop_key: 'supermarket', target: 'shop', idem_key: idem()}, u.tok);
  const spent = db().prepare('SELECT total_upgrade_spent FROM game_shops WHERE user_id=? AND shop_key=?').get(u.uid, 'supermarket').total_upgrade_spent;
  assert.ok(spent > 0);
  const cash0 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  const sell = await call('POST', '/api/game/shop/sell', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(sell.s, 200, JSON.stringify(sell.j));
  assert.equal(sell.j.sale_cash, spent * 0.5);
  assert.equal(sell.j.cash, cash0 + spent * 0.5);
  assert.equal(db().prepare('SELECT mall_level FROM game_mall WHERE user_id=?').get(u.uid)?.mall_level ?? 1, 1, '主动卖店不扣商场级');
  const last = await call('POST', '/api/game/shop/sell', {shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(last.j.error.code, 'LAST_SHOP');
});

test('C10 X-04 免税卡：当天税为 0（白盒：把当日购买的免税卡 day_key 改到昨天，再结昨天的账）', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 500000);
  // 顺序关键：vb-grant 与 store/buy 也会触发 runDailySettlement，必须先买卡、改 day_key，
  // 再把 created_at 往回拨并埋入昨天的收入，否则昨天的结算会在卡生效前就跑完。
  await grantVb(u.uid, 100);
  const tf = await call('POST', '/api/game/store/buy', {sku: 'boost_tax_free', idem_key: idem()}, u.tok);
  assert.equal(tf.s, 200, JSON.stringify(tf.j));
  db().prepare("UPDATE game_boosts SET data_json=? WHERE user_id=? AND boost_key='tax_free'").run(JSON.stringify({day_key: ydayKey()}), u.uid);
  db().prepare('UPDATE game_profiles SET created_at=? WHERE user_id=?').run(Date.now() - 2 * 24 * H, u.uid);
  seedYesterdayIncome(u.uid, 1000000);
  await call('GET', '/api/game/profile', null, u.tok);
  const y = (await settlementRows(u.tok))[0];
  assert.equal(y.tax, 0, '免税卡当天税为 0');
  assert.equal(y.cash_after, 500000 - 50000, '现金只扣租金');
});

// ============ D. VB 加速卡（X-06）============
test('D1 X-06 商店列 4 张加速卡：收益×2 20VB、立即补货 5VB、免税卡 15VB、破产保护卡 50VB', async () => {
  const u = await makeUser();
  const store = await call('GET', '/api/game/store', null, u.tok);
  assert.equal(store.s, 200, JSON.stringify(store.j));
  const bySku = Object.fromEntries(store.j.boosts.map(b => [b.sku, b.price_vb ?? b.priceVb ?? b.price]));
  assert.deepEqual(Object.keys(bySku).sort(), ['boost_income_x2', 'boost_instant_restock', 'boost_protection', 'boost_tax_free']);
  assert.equal(bySku.boost_income_x2, 20);
  assert.equal(bySku.boost_instant_restock, 5);
  assert.equal(bySku.boost_tax_free, 15);
  assert.equal(bySku.boost_protection, 50);
});

test('D2 X-06 收益×2：买一次生效、再买 BOOST_ACTIVE、在线按双倍累积', async () => {
  const u = await makeUser();
  await grantVb(u.uid, 500);
  const vb0 = db().prepare('SELECT vb FROM game_profiles WHERE user_id=?').get(u.uid).vb;
  const x2 = await call('POST', '/api/game/store/buy', {sku: 'boost_income_x2', idem_key: idem()}, u.tok);
  assert.equal(x2.s, 200, JSON.stringify(x2.j));
  assert.equal(x2.j.balances.vb, vb0 - 20);
  assert.ok(x2.j.boosts.find(b => b.boost_key === 'income_x2').expires_at > Date.now());
  const again = await call('POST', '/api/game/store/buy', {sku: 'boost_income_x2', idem_key: idem()}, u.tok);
  assert.equal(again.j.error.code, 'BOOST_ACTIVE');
  db().prepare('UPDATE game_shops SET accrued_cash=0, accrued_updated_at=? WHERE user_id=? AND shop_key=?').run(Date.now() - H, u.uid, 'fastfood');
  const st = await call('GET', '/api/game/state', null, u.tok);
  const epsFF = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  const got = st.j.shops.find(s => s.shop_key === 'fastfood').accrued_cash;
  assert.ok(got >= Math.floor(epsFF * 2 * 3600) && got <= Math.floor(epsFF * 2 * 3601), `在线双倍气泡 ${got} vs 预期 ${Math.floor(epsFF * 2 * 3600)}`);
});

test('D3 X-06 收益×2 离线只对重叠时段双倍：离线 4h、×2 覆盖后 2h → 2h 单倍 + 2h 双倍 = 3600（快餐 10/分钟）', async () => {
  const u = await makeUser();
  await grantVb(u.uid, 500);
  await call('POST', '/api/game/store/buy', {sku: 'boost_income_x2', idem_key: idem()}, u.tok);
  db().prepare("UPDATE game_boosts SET created_at=?, expires_at=? WHERE user_id=? AND boost_key='income_x2'").run(Date.now() - 2 * H, Date.now(), u.uid);
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - 4 * H, u.uid);
  const p = await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(p.j.offline.segments.length, 1);
  assert.equal(p.j.offline.segments[0].hours_settled, 4);
  assert.equal(p.j.offline.cash, 3600, `离线应为 2h×600 + 2h×1200 = 3600，实得 ${p.j.offline.cash}`);
  assert.equal(p.j.offline.per_shop[0].cash, 3600);
});

test('D4 X-06 年卡 +20% 与 ×2 叠乘 ×2.4：离线 4h、×2 覆盖后 2h → 2h×1.2 + 2h×2.4 = 4320', async () => {
  const u = await makeUser();
  await grantVb(u.uid, 500);
  const card = await call('POST', '/api/game/store/buy', {sku: 'card_yearly', idem_key: idem()}, u.tok);
  assert.equal(card.s, 200, JSON.stringify(card.j));
  const x2 = await call('POST', '/api/game/store/buy', {sku: 'boost_income_x2', idem_key: idem()}, u.tok);
  assert.equal(x2.s, 200, JSON.stringify(x2.j));
  assert.equal(x2.j.balances.vb, 500 - 198 - 20);
  db().prepare("UPDATE game_boosts SET created_at=?, expires_at=? WHERE user_id=? AND boost_key='income_x2'").run(Date.now() - 2 * H, Date.now(), u.uid);
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - 4 * H, u.uid);
  const p = await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(p.j.offline.segments[0].segment, 'yearly');
  assert.equal(p.j.offline.cash, 4320, `离线应为 2h×720 + 2h×1440 = 4320，实得 ${p.j.offline.cash}`);
});

test('D5 X-06 立即补货：超市 2h→12h，收 10 小时价 6480、不占免费次数、VB −5', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 10, 1000000);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  await grantVb(u.uid, 500);
  const leftBefore = (await call('GET', '/api/game/state', null, u.tok)).j.restock.left;
  // 顺序关键：state() 会 accrues 货架（售出几毫秒），必须在读完 left 后再把货架设回精确的 2h，
  // 否则买时 hours=12−1.99997，成本 ceil 到 6481。
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  const ir = await call('POST', '/api/game/store/buy', {sku: 'boost_instant_restock', idem_key: idem()}, u.tok);
  assert.equal(ir.s, 200, JSON.stringify(ir.j));
  assert.equal(ir.j.balances.vb, 495);
  assert.equal(ir.j.balances.cash, cashBefore - Math.ceil(18 * 60 * 10 * 0.6), '立即补货按补的小时折价：18/分钟 × 60 × 10h × 60% = 6480');
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.ok(Math.abs(st.j.shops.find(s => s.shop_key === 'supermarket').stock_hours - 12) < 0.01);
  assert.equal(st.j.restock.left, leftBefore, '立即补货不占免费次数');
});

// ============ E. 人才档位与派工（TT/SA、INT-02/05）============
const TIER_EXPECT = {1: ['黑铁', 70, 1.0, 2], 2: ['青铜', 85, 1.2, 3], 3: ['白银', 100, 1.5, 5], 4: ['黄金', 115, 1.8, 5], 5: ['铂金', 130, 2.2, 2], 6: ['钻石', 145, 2.6, 2], 7: ['皇冠', 165, 3.0, 1]};
const ALL_STAFF = ['linxiaoman', 'sutang', 'guwanqing', 'shenxingye', 'lutiantian', 'baizhi', 'qiaoyinuo', 'chenmo', 'tangxiaotang', 'ailin', 'jiangchaosheng', 'miduoduo', 'qinguanlan', 'xuman', 'yeqinghe', 'shenmanqing', 'chengyu', 'hexiaoyu', 'zhaoyanzhou', 'hanyian'];

test('E1 TT 档位表：20 人档位分布 2/3/5/5/2/2/1，资质与工资系数与提案一致', async () => {
  const u = await makeUser();
  for (const k of ALL_STAFF) {
    if (k === 'linxiaoman') continue; // 初始人才，已随种子入职
    db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?, ?, 1, NULL, ?, 'draw')").run(u.uid, k, Date.now());
  }
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st.j.staff.length, 20);
  const counts = {};
  for (const s of st.j.staff) {
    const [name, apt, coef] = TIER_EXPECT[s.tier];
    assert.equal(s.tier_name, name, `${s.staff_key} 档位名`);
    assert.equal(s.aptitude, apt, `${s.staff_key} 资质`);
    assert.equal(s.wage_coef, coef, `${s.staff_key} 工资系数`);
    counts[s.tier] = (counts[s.tier] || 0) + 1;
  }
  for (const [tier, [, , , n]] of Object.entries(TIER_EXPECT)) assert.equal(counts[tier], n, `${tier} 档人数`);
});

test('E2 SA 专精加成对口全额：林小满（青铜 85、1 星）派快餐 → eps = 基础 × (1 + 85×0.02%)', async () => {
  const u = await makeUser();
  const base = await epsOf(u.tok, 'fastfood');
  assert.ok(Math.abs(base - 10 / 60) < 1e-12, `无派工基础 eps 应为 10/60，实 ${base}`);
  await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  const eps = await epsOf(u.tok, 'fastfood');
  const expect = (10 / 60) * (1 + 85 * 1 * 0.0002);
  assert.ok(Math.abs(eps - expect) / expect < 1e-9, `对口加成 eps ${eps} vs 期望 ${expect}`);
});

test('E3 SA 不对口一半：林小满派甜品（同领域不同店）→ ×0.01%；陆甜甜派甜品（本店）→ ×0.02%', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 20, 1000000); // 甜品 unlockLevel 20，身份 10 级开不了店（LEVEL_TOO_LOW）
  await call('POST', '/api/game/shop/unlock', {shop_key: 'dessert', idem_key: idem()}, u.tok);
  await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'dessert', idem_key: idem()}, u.tok);
  const epsMis = await epsOf(u.tok, 'dessert');
  const expectMis = (95 / 60) * (1 + 85 * 1 * 0.0001);
  assert.ok(Math.abs(epsMis - expectMis) / expectMis < 1e-9, `不对口 eps ${epsMis} vs 期望 ${expectMis}`);
  await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: null, idem_key: idem()}, u.tok);
  await call('POST', '/api/game/staff/assign', {staff_key: 'lutiantian', shop_key: 'dessert', idem_key: idem()}, u.tok);
  const epsMatch = await epsOf(u.tok, 'dessert');
  const expectMatch = (95 / 60) * (1 + 100 * 1 * 0.0002);
  assert.ok(Math.abs(epsMatch - expectMatch) / expectMatch < 1e-9, `对口 eps ${epsMatch} vs 期望 ${expectMatch}`);
});

test('E4 SA 日上限折进 eps：快餐 500 级 + 林小满 5 星，上限把加成压到 ≈0（加成率 8.5% → 上限约 3.9e-9）', async () => {
  const u = await makeUser();
  db().prepare('UPDATE game_shops SET level=500 WHERE user_id=? AND shop_key=?').run(u.uid, 'fastfood');
  const base = await epsOf(u.tok, 'fastfood');
  db().prepare('UPDATE game_staff SET star=5 WHERE user_id=? AND staff_key=?').run(u.uid, 'linxiaoman');
  await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  const eps = await epsOf(u.tok, 'fastfood');
  const ratio = eps / base - 1;
  assert.ok(ratio < 1e-6, `日上限应把加成压到 <1e-6，实 ${ratio}（不限应为 0.085）`);
  assert.ok(ratio >= 0, '加成不为负');
  db().prepare('UPDATE game_shops SET level=1 WHERE user_id=? AND shop_key=?').run(u.uid, 'fastfood');
});

test('E5 TT 升星价 = 档位碎片 × 当前星：林小满（青铜 15）1→2 星 15 碎片、2→3 星 30 碎片', async () => {
  const u = await makeUser();
  db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?, 'star_shard', 100) ON CONFLICT(user_id,material_key) DO UPDATE SET count=100").run(u.uid);
  const s1 = await call('POST', '/api/game/staff/starup', {staff_key: 'linxiaoman', idem_key: idem()}, u.tok);
  assert.equal(s1.s, 200, JSON.stringify(s1.j));
  assert.equal(s1.j.star, 2);
  assert.equal(s1.j.tier, 2);
  assert.equal(s1.j.tier_name, '青铜');
  let shards = db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='star_shard'").get(u.uid).count;
  assert.equal(shards, 85, '1→2 星扣 15 碎片');
  const s2 = await call('POST', '/api/game/staff/starup', {staff_key: 'linxiaoman', idem_key: idem()}, u.tok);
  assert.equal(s2.j.star, 3);
  shards = db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='star_shard'").get(u.uid).count;
  assert.equal(shards, 55, '2→3 星扣 30 碎片');
});

test('E6 TT-09 抽奖权重 2640 抽：20 人全池总权重 88，卡方检验（df=6，95% 临界 12.59）+ 皇冠 95% CI', async () => {
  const u = await makeUser();
  db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?, 'lottery_ticket', 2640) ON CONFLICT(user_id,material_key) DO UPDATE SET count=2640").run(u.uid);
  const counts = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0};
  for (let i = 0; i < 264; i++) {
    const r = await call('POST', '/api/game/staff/draw', {count: 10, idem_key: idem()}, u.tok);
    assert.equal(r.s, 200, JSON.stringify(r.j).slice(0, 200));
    for (const x of r.j.results) counts[x.tier]++;
  }
  const expected = {1: 420, 2: 540, 3: 750, 4: 600, 5: 180, 6: 120, 7: 30};
  let chi2 = 0;
  for (const t of [1, 2, 3, 4, 5, 6, 7]) chi2 += (counts[t] - expected[t]) ** 2 / expected[t];
  // 皇冠 95% CI：30 ± 1.96×5.44 ≈ [19.3, 40.7]
  assert.ok(counts[7] >= 19 && counts[7] <= 41, `皇冠 2640 抽应得 19–41 个，实得 ${counts[7]}（期望 30）`);
  assert.ok(chi2 < 12.59, `卡方 ${chi2.toFixed(2)} 应 < 12.59；各档实得 ${JSON.stringify(counts)}，期望 ${JSON.stringify(expected)}`);
});

test('E7 派工位：第 2 位身份 10 级开、第 3 位身份 20 级开（15 级仍锁；§E8 已落地，maxLevel 100）；跨领域 DOMAIN_MISMATCH', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 1, 1000000); // 超市开店费 500；身份从 1 级起，验第 2 位 10 级开
  for (const k of ['qiaoyinuo', 'chengyu']) {
    db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?, ?, 1, NULL, ?, 'draw')").run(u.uid, k, Date.now());
  }
  const a1 = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(a1.s, 200, JSON.stringify(a1.j));
  const locked2 = await call('POST', '/api/game/staff/assign', {staff_key: 'qiaoyinuo', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(locked2.j.error.code, 'SLOT_LOCKED', '身份 1 级派第 2 位应锁');
  db().prepare('UPDATE game_profiles SET level=10 WHERE user_id=?').run(u.uid);
  const a2 = await call('POST', '/api/game/staff/assign', {staff_key: 'qiaoyinuo', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(a2.s, 200, JSON.stringify(a2.j));
  const locked3 = await call('POST', '/api/game/staff/assign', {staff_key: 'chengyu', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(locked3.j.error.code, 'SLOT_LOCKED', '第 3 位要身份 20 级');
  db().prepare('UPDATE game_profiles SET level=15 WHERE user_id=?').run(u.uid);
  const locked3b = await call('POST', '/api/game/staff/assign', {staff_key: 'chengyu', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(locked3b.j.error.code, 'SLOT_LOCKED', '身份 15 级，第 3 位仍锁死（要 20 级）');
  // §E8 已落地（迁移 078，maxLevel 100）：身份 20 级第 3 位应开
  db().prepare('UPDATE game_profiles SET level=20 WHERE user_id=?').run(u.uid);
  const a3 = await call('POST', '/api/game/staff/assign', {staff_key: 'chengyu', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(a3.s, 200, JSON.stringify(a3.j));
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(un.s, 200, JSON.stringify(un.j));
  const mis = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(mis.j.error.code, 'DOMAIN_MISMATCH', '餐饮伙伴派去商贸店应拒（先解锁：assign 先判 SHOP_LOCKED 再判 DOMAIN_MISMATCH）');
});

test('E8 派工换店派驻等级清零、派回同店保留', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 20, 1000000); // 甜品 unlockLevel 20
  await call('POST', '/api/game/shop/unlock', {shop_key: 'dessert', idem_key: idem()}, u.tok);
  await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  db().prepare('UPDATE game_staff SET dispatch_level=5, assigned_at=? WHERE user_id=? AND staff_key=?').run(Date.now() - 2 * 24 * H, u.uid, 'linxiaoman');
  const toDessert = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'dessert', idem_key: idem()}, u.tok);
  assert.equal(toDessert.j.dispatch_level, 0, '换店派驻等级清零');
  db().prepare('UPDATE game_staff SET dispatch_level=5, assigned_at=? WHERE user_id=? AND staff_key=?').run(Date.now() - 2 * 24 * H, u.uid, 'linxiaoman');
  const sameShop = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'dessert', idem_key: idem()}, u.tok);
  assert.equal(sameShop.j.dispatch_level, 5, '派回同店保留派驻等级');
});
