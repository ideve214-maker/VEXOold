// 商场升级 V1（2026-12-02 主聊 22:23 派单，设计已批 V1/V1.1）：POST /api/game/mall/upgrade + income_bonus_pct = 商场等级 ×1% 进 eps
// 跑法：NODE_TEST_CONTEXT=1 node test/game-mall-upgrade.test.mjs（:memory: 库，不碰线上）
// 覆盖：① mall() Lv.1：income_bonus_pct 1、人气 7000、上限 10 万、店上限 6、升级费 1864、钻石 0、人气门 50000、can_upgrade false；
// ② 新号快餐 eps 0.51775（林小满 2.55% + 商场 Lv.1 +1%，加法进 +300% 池）；③ 升级门：人气不够 POPULARITY_LOW / 钞票不够 CASH_SHORT / 钻石不够 INSUFFICIENT_DIAMOND / 满级 MALL_MAX_LEVEL；
// ④ 成功 Lv.1→2：扣费精确、等级 +1、上限 20 万、income_bonus_pct 2、eps 跟涨、幂等重放不双扣；⑤ 钻石档位 10/30/50/70/90 级门 + 店上限 Lv.6 公式 7 家但已定义 6 家封顶。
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'mallup_user' + n, email: 'mallup' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token); // 触发建档
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const sql = (s, ...a) => srv.db.prepare(s).run(...a);
// 置商场等级：行可能还不存在（loadEconomy 只读不建行），用 upsert，别用裸 UPDATE（0 行生效会静默失败）
const setMall = (uid, lvl) => srv.db.prepare('INSERT INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,?,0,100000,6) ON CONFLICT(user_id) DO UPDATE SET mall_level=excluded.mall_level').run(uid, lvl);
const profile = (uid) => srv.db.prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const mall = (tok) => call('GET', '/api/game/mall', null, tok);
const upgrade = (tok, key) => call('POST', '/api/game/mall/upgrade', {idem_key: key || idem()}, tok);
const epsFF = async (tok) => (await call('GET', '/api/game/state', null, tok)).j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
const epsTotal = async (tok) => (await call('GET', '/api/game/state', null, tok)).j.shops.reduce((a, s) => a + (s.eps_per_sec || 0), 0);

test('mall() Lv.1：income_bonus_pct 1 + 人气 7000 + 升级费 1995 + 新号快餐 eps 0.5541650833（2.3 羁绊 +100）', async () => {
  const {tok} = await regUser(1);
  const m = await mall(tok);
  assert.equal(m.s, 200, JSON.stringify(m.j));
  assert.equal(m.j.mall_level, 1);
  assert.equal(m.j.popularity, 7000, '快餐 Lv.1 ×2000 + 林小满 1 名 ×5000 + 安琪魅力 0');
  assert.equal(m.j.popularity_cap, 100000);
  assert.equal(m.j.shop_limit, 6);
  assert.equal(m.j.shop_limit_defined, 20, '已定义店 20 家（2026-12-03 20 店全上）');
  assert.equal(m.j.income_bonus_pct, 1, '商场等级 ×1%');
  assert.equal(m.j.upgrade.cash_cost, 1995, '升级费 = 全店每分钟收益 ×60 分钟：0.5541650833/秒 ×60 ×60 = 1994.99 → 1995（羁绊前 eps 0.55243925 时 1989）');
  assert.equal(m.j.upgrade.diamond_cost, 0, 'Lv.1–9 钻石 0');
  assert.equal(m.j.upgrade.popularity_required, 50000, '人气 ≥ 5 万 × 当前等级');
  assert.equal(m.j.upgrade.can_upgrade, false, '新号人气 7000 < 50000，不能升');
  const eps = await epsFF(tok);
  assert.ok(Math.abs(eps - (30 + 2.11) / 60 * (1 + 0.0255 + 0.01)) < 1e-9, `新号快餐 eps ${eps}：林小满 2.55% + 商场 Lv.1 +1% + 人才总能力 2110/1000，加法进池（2.3 羁绊 +100）`);
});

test('升级门：人气不够 POPULARITY_LOW；人气够了钞票不够 CASH_SHORT', async () => {
  const {tok, uid} = await regUser(2);
  const no1 = await upgrade(tok);
  assert.equal(no1.j.error.code, 'POPULARITY_LOW', JSON.stringify(no1.j));
  assert.equal(profile(uid).cash, 10, '被拒不扣费（建档送 10 钞）');
  // 快餐拉到 25 级：人气 25×2000 + 林小满 5000 = 55000 ≥ 50000
  sql("UPDATE game_shops SET level=25 WHERE user_id=? AND shop_key='fastfood'", uid);
  const m = await mall(tok);
  assert.equal(m.j.popularity, 55000);
  assert.equal(m.j.upgrade.can_upgrade, false, '人气够了，钞票 0 还是不能升');
  const no2 = await upgrade(tok);
  assert.equal(no2.j.error.code, 'CASH_SHORT', JSON.stringify(no2.j));
  assert.equal(profile(uid).cash, 10, '被拒不扣费（建档送 10 钞）');
});

test('成功 Lv.1→2：扣费精确、等级 +1、上限 20 万、income_bonus_pct 2、eps 跟涨、幂等重放不双扣', async () => {
  const {tok, uid} = await regUser(3);
  sql("UPDATE game_shops SET level=25 WHERE user_id=? AND shop_key='fastfood'", uid);
  const m0 = await mall(tok);
  const cashCost = m0.j.upgrade.cash_cost;
  assert.equal(m0.j.upgrade.diamond_cost, 0);
  sql('UPDATE game_profiles SET cash=? WHERE user_id=?', cashCost + 5000, uid);
  const epsBefore = await epsFF(tok);
  const key = idem();
  const ok = await upgrade(tok, key);
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  assert.equal(ok.j.mall_level, 2);
  assert.equal(ok.j.popularity, 55000, '升级不改人气');
  assert.equal(ok.j.popularity_cap, 200000, '人气上限 +10 万/级');
  assert.equal(ok.j.shop_limit, 6, 'Lv.2 店上限还是 6 家（Lv.6 才 +1）');
  assert.equal(ok.j.cash, 5000, '钞票精确扣费');
  assert.equal(ok.j.diamond, 0);
  const m1 = await mall(tok);
  assert.equal(m1.j.income_bonus_pct, 2, '商场等级 ×1%：Lv.2 返 2');
  const epsAfter = await epsFF(tok);
  assert.ok(epsAfter > epsBefore, `eps 跟涨：${epsBefore} → ${epsAfter}`);
  assert.ok(Math.abs(epsAfter - (30 * 1.1 ** 24 + 2.11) / 60 * (1 + 0.0255 + 0.02)) < 1e-6, `Lv.25 快餐 eps ${epsAfter}：成长 ×1.1^24 + 人才总能力 2110/1000 + 林小满 2.55% + 商场 Lv.2 +2%（2.3 羁绊 +100）`);
  // 升级费跟新 eps 走：Lv.2→3 = 全店每分钟 × (60 + 2) 分钟
  const total = await epsTotal(tok);
  assert.equal(m1.j.upgrade.cash_cost, Math.ceil(total * 60 * 62), '升级费含商场加成的每分钟总收益');
  assert.equal(m1.j.upgrade.popularity_required, 100000, 'Lv.2→3 人气门 5 万 ×2');
  // 幂等重放：同一 idem_key 再点，不双扣、等级不动
  const replay = await upgrade(tok, key);
  assert.equal(replay.s, 200, JSON.stringify(replay.j));
  assert.equal(replay.j.mall_level, 2);
  assert.equal(profile(uid).cash, 5000, '重放不重复扣费');
  // 再升一级：人气 55000 < 100000，被拒
  const no = await upgrade(tok);
  assert.equal(no.j.error.code, 'POPULARITY_LOW', JSON.stringify(no.j));
});

test('钻石门：Lv.10 钻石 50，不够 INSUFFICIENT_DIAMOND；够了成功扣 50，升 11 级', async () => {
  const {tok, uid} = await regUser(4);
  setMall(uid, 10);
  // 人气：快餐 100 级 ×2000 + 林小满 5000 + 艺人魅力 300000 = 505000 ≥ 50000×10
  sql("UPDATE game_shops SET level=100 WHERE user_id=? AND shop_key='fastfood'", uid);
  sql('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)', uid, 'suke', 2, 300000, 'test', Date.now());
  const m = await mall(tok);
  assert.equal(m.j.popularity, 505000);
  assert.equal(m.j.income_bonus_pct, 10, 'Lv.10 返 10');
  assert.equal(m.j.upgrade.diamond_cost, 50, 'Lv.10–29 钻石 50');
  assert.equal(m.j.upgrade.popularity_required, 500000);
  sql('UPDATE game_profiles SET cash=?, diamond=? WHERE user_id=?', 100000000, 0, uid);
  const no = await upgrade(tok);
  assert.equal(no.j.error.code, 'INSUFFICIENT_DIAMOND', JSON.stringify(no.j));
  assert.equal(profile(uid).cash, 100000000, '被拒不扣钞票');
  sql('UPDATE game_profiles SET diamond=? WHERE user_id=?', 100, uid);
  const cashBefore = profile(uid).cash;
  const ok = await upgrade(tok);
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  assert.equal(ok.j.mall_level, 11);
  assert.equal(ok.j.diamond, 50, '钻石 100 − 50');
  assert.equal(ok.j.cash, cashBefore - m.j.upgrade.cash_cost, '钞票按升级费扣');
  assert.equal((await mall(tok)).j.income_bonus_pct, 11, 'Lv.11 返 11');
});

test('钻石档位 + 店上限 + 满级：Lv.9 钻石 0 / 30 级 100 / 50 级 150 / 70 级 200 / 90 级 300；Lv.6 店上限仍 6 家（已定义店封顶）；Lv.100 满级拒绝', async () => {
  const {tok, uid} = await regUser(5);
  for (const [lvl, cost] of [[9, 0], [29, 50], [30, 100], [49, 100], [50, 150], [69, 150], [70, 200], [89, 200], [90, 300]]) {
    setMall(uid, lvl);
    const m = await mall(tok);
    assert.equal(m.j.upgrade.diamond_cost, cost, `Lv.${lvl} 钻石 ${cost}`);
    assert.equal(m.j.income_bonus_pct, lvl, `Lv.${lvl} income_bonus_pct ${lvl}`);
  }
  setMall(uid, 6);
  assert.equal((await mall(tok)).j.shop_limit, 7, 'Lv.6 公式上限 7 家，已定义店 20 家不再截住（设计 OQ-03：实际可开上限 = min(公式上限, 已定义店数））');
  setMall(uid, 1);
  assert.equal((await mall(tok)).j.shop_limit, 6, 'Lv.1 店上限 6 家');
  setMall(uid, 100);
  assert.equal((await mall(tok)).j.income_bonus_pct, 100, 'Lv.100 返 100');
  const no = await upgrade(tok);
  assert.equal(no.j.error.code, 'MALL_MAX_LEVEL', JSON.stringify(no.j));
});
