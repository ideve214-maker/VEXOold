// 时尚都市 · 后端 §E8 身份 100 级独立验证（测试旁聊）
// 对照：用户 23:24 定规则（阅历扣升级费用、多余留下一级、可连升多级；收入门是赚速门，表未出暂不设门）
// + 契约 §E8 费用段/解锁梯子/称号换装 + 接口用例 X-09。收入门（赚速阈值）暂不验，等表到了后端落地后再单独验。
// 跑法：node --test test/game-e8-verify.test.mjs（:memory: 库，不碰线上、不部署）
// 费用表（契约 §E8，按级费用）：2–10 级 100、11–20 级 200、21–30 级 300、31–40 级 1000、
// 41–50 级 1200、51–60 级 2000、61–70 级 3000、71–80 级 4500、81–90 级 6500、91–100 级 9000。
// 累计锚点（测试内独立重算）：30 级 5900、40 级 15900、50 级 27900、60 级 47900、100 级 277900。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let srv, base, seq = 0;
const idem = () => 'idem-e8-' + (++seq) + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const db = () => srv.db;

let userN = 0;
async function makeUser() {
  userN++;
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'e8_user' + userN, email: `e8_${userN}@x.test`, password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
}
// 契约 §E8 费用段（测试内独立写死，不读后端 config）：升到 L 级那一级的费用
const SEGMENTS = [[10, 100], [20, 200], [30, 300], [40, 1000], [50, 1200], [60, 2000], [70, 3000], [80, 4500], [90, 6500], [100, 9000]];
const levelCost = lv => { for (const [until, cost] of SEGMENTS) if (lv <= until) return cost; return 9000; };
// 从 1 级起、阅历池 X 能升到的等级与余数（测试内独立重算）
function levelAfter(pool) {
  let level = 1, remaining = pool;
  while (level < 100) {
    const cost = levelCost(level + 1);
    if (remaining < cost) break;
    remaining -= cost; level++;
  }
  return {level, exp: remaining};
}
const setExp = (uid, exp) => db().prepare('UPDATE game_profiles SET exp=? WHERE user_id=?').run(exp, uid);
const setLevel = (uid, level) => db().prepare('UPDATE game_profiles SET level=? WHERE user_id=?').run(level, uid);
const setLevelCash = (uid, level, cash) => db().prepare('UPDATE game_profiles SET level=?, cash=? WHERE user_id=?').run(level, cash, uid);
const profile = async tok => (await call('GET', '/api/game/profile', null, tok)).j;
const matCount = (uid, key) => db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key)?.count || 0;
async function minigameFinish(tok, done) {
  const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  const f = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done, errors: 0, max_combo: 0}, score_claim: done * 100, idem_key: idem()}, tok);
  assert.equal(f.s, 200, JSON.stringify(f.j));
  return f.j;
}

// ============ F. 扣费制 ============
test('F1 费用段累计锚点：5900→30 级、15900→40 级、27900→50 级、47900→60 级，余 0；累计收入 0 仍升级（收入不再是门）', async () => {
  for (const [pool, wantLevel] of [[5900, 30], [15900, 40], [27900, 50], [47900, 60]]) {
    const u = await makeUser();
    const want = levelAfter(pool);
    assert.deepEqual(want, {level: wantLevel, exp: 0}, `测试内重算：阅历 ${pool} 应到 ${wantLevel} 级余 0`);
    setExp(u.uid, pool);
    const p = await profile(u.tok);
    assert.equal(p.level, wantLevel, `阅历 ${pool} 应到 ${wantLevel} 级，实 ${p.level}`);
    assert.equal(p.exp, 0, `费用正好扣光，余 ${p.exp}`);
    assert.equal(p.total_earned, 0, '累计收入 0——旧累计收入锁（30 级要 2000 万）已不构成门');
    assert.equal(p.identity.income_threshold_next, null, '赚速表未出，收入门暂空');
    assert.equal(p.identity.income_gap, 0);
  }
});

test('F2 差 1 不升级：阅历 99 仍 1 级，exp_gap 1', async () => {
  const u = await makeUser();
  setExp(u.uid, 99);
  const p = await profile(u.tok);
  assert.equal(p.level, 1);
  assert.equal(p.exp, 99);
  assert.equal(p.identity.next_level, 2);
  assert.equal(p.identity.exp_threshold_next, 100);
  assert.equal(p.identity.exp_gap, 1);
  assert.equal(p.identity.income_threshold_next, null);
  assert.equal(p.identity.income_gap, 0);
  assert.deepEqual(p.identity.next_unlock, {level: 5, text: '生鲜超市 + 自动经营'});
  assert.equal(p.identity.unlock_at_level, '快餐店（初始店）');
});

test('F3 跨段留余：1999 阅历 → 15 级剩 99（9×100 + 5×200 = 1900），下一级费用 200、差 101', async () => {
  const u = await makeUser();
  assert.deepEqual(levelAfter(1999), {level: 15, exp: 99});
  setExp(u.uid, 1999);
  const p = await profile(u.tok);
  assert.equal(p.level, 15);
  assert.equal(p.exp, 99);
  assert.equal(p.identity.next_level, 16);
  assert.equal(p.identity.exp_threshold_next, 200);
  assert.equal(p.identity.exp_gap, 101);
});

test('F4 单次跨 30：5900 一次给 → 30 级余 0，称号「百货传奇」×1、换装 outfit:6 ×1', async () => {
  const u = await makeUser();
  setExp(u.uid, 5900);
  const p = await profile(u.tok);
  assert.equal(p.level, 30);
  assert.equal(p.exp, 0);
  assert.equal(matCount(u.uid, 'title:百货传奇'), 1);
  assert.equal(matCount(u.uid, 'outfit:6'), 1);
  assert.equal(p.identity.next_level, 31);
  assert.equal(p.identity.exp_threshold_next, 1000);
  assert.equal(p.identity.exp_gap, 1000);
  assert.deepEqual(p.identity.next_unlock, {level: 35, text: '宠物店（3 层首店）+ 艺人进阶'});
  assert.equal(p.identity.unlock_at_level, '宴会系统 + 称号「百货传奇」+ 主角换装第 6 套');
});

test('F5 不重复发：30 级后再给 500 阅历（31 级要 1000）→ 仍 30 级余 500，称号换装仍各 ×1；重复读档不重发', async () => {
  const u = await makeUser();
  setExp(u.uid, 5900);
  await profile(u.tok);
  setExp(u.uid, 500);
  const p = await profile(u.tok);
  assert.equal(p.level, 30);
  assert.equal(p.exp, 500);
  assert.equal(matCount(u.uid, 'title:百货传奇'), 1);
  assert.equal(matCount(u.uid, 'outfit:6'), 1);
  await profile(u.tok);
  await profile(u.tok);
  assert.equal(matCount(u.uid, 'title:百货传奇'), 1, '重复读档不重复发称号');
  assert.equal(matCount(u.uid, 'outfit:6'), 1);
});

test('F6 分两次跨 100：200000 → 91 级剩 3100；池子补到 81000 → 100 级余 0，两称号各 ×1、换装 ×1', async () => {
  const u = await makeUser();
  assert.deepEqual(levelAfter(200000), {level: 91, exp: 3100});
  setExp(u.uid, 200000);
  const p1 = await profile(u.tok);
  assert.equal(p1.level, 91);
  assert.equal(p1.exp, 3100);
  assert.equal(matCount(u.uid, 'title:百货传奇'), 1, '91 级时 30 级称号已发');
  assert.equal(matCount(u.uid, 'title:百货传奇·满级'), 0, '未满级，满级称号未发');
  setExp(u.uid, 81000); // 91 级池 81000：92–100 级 9×9000 正好扣光
  const p2 = await profile(u.tok);
  assert.equal(p2.level, 100);
  assert.equal(p2.exp, 0);
  assert.equal(matCount(u.uid, 'title:百货传奇'), 1);
  assert.equal(matCount(u.uid, 'title:百货传奇·满级'), 1);
  assert.equal(matCount(u.uid, 'outfit:6'), 1);
  assert.equal(p2.identity.next_level, null);
  assert.equal(p2.identity.exp_threshold_next, null);
  assert.equal(p2.identity.exp_gap, 0);
  assert.equal(p2.identity.next_unlock, null);
  assert.equal(p2.identity.unlock_at_level, '游戏厅 + 满级称号「百货传奇·满级」+ 纪念换装');
});

test('F7 满级封顶：100 级再给 9000 阅历 → 仍 100 级、阅历原样留 9000，称号不重发', async () => {
  const u = await makeUser();
  setExp(u.uid, 277900);
  const p1 = await profile(u.tok);
  assert.equal(p1.level, 100);
  assert.equal(p1.exp, 0);
  setExp(u.uid, 9000);
  const p2 = await profile(u.tok);
  assert.equal(p2.level, 100, '阅历再涨也不超 100 级');
  assert.equal(p2.exp, 9000, '满级后阅历无处可扣，原样留着');
  assert.equal(p2.identity.next_level, null);
  assert.equal(p2.identity.exp_threshold_next, null);
  assert.equal(p2.identity.income_threshold_next, null);
  assert.equal(p2.identity.next_unlock, null);
  assert.equal(matCount(u.uid, 'title:百货传奇'), 1);
  assert.equal(matCount(u.uid, 'title:百货传奇·满级'), 1, '满级称号不重复发');
  assert.equal(matCount(u.uid, 'outfit:6'), 1);
});

test('F8 等级只升不降：库里直写 50 级 → 读档仍 50 级；50 级 + 100 阅历（51 级要 2000，51–60 段价）→ 仍 50 级余 100', async () => {
  const u = await makeUser();
  setLevel(u.uid, 50);
  const p1 = await profile(u.tok);
  assert.equal(p1.level, 50);
  assert.equal(p1.exp, 0);
  setExp(u.uid, 100);
  const p2 = await profile(u.tok);
  assert.equal(p2.level, 50);
  assert.equal(p2.exp, 100);
  assert.equal(p2.identity.next_level, 51);
  assert.equal(p2.identity.exp_threshold_next, 2000, '升 51 级是 51–60 段价 2000（不是 41–50 段的 1200）');
  assert.equal(p2.identity.exp_gap, 1900);
});

test('F9 identity 块：29 级余 299 时下一级 30、费用 300、差 1；30 级时下一级 31、费用 1000、差 1000', async () => {
  const u = await makeUser();
  setExp(u.uid, 5899);
  const p29 = await profile(u.tok);
  assert.equal(p29.level, 29);
  assert.equal(p29.exp, 299);
  assert.equal(p29.identity.next_level, 30);
  assert.equal(p29.identity.exp_threshold_next, 300);
  assert.equal(p29.identity.exp_gap, 1);
  assert.deepEqual(p29.identity.next_unlock, {level: 30, text: '宴会系统 + 称号「百货传奇」+ 主角换装第 6 套'});
  setExp(u.uid, 300);
  const p30 = await profile(u.tok);
  assert.equal(p30.level, 30);
  assert.equal(p30.exp, 0);
  assert.equal(p30.identity.next_level, 31);
  assert.equal(p30.identity.exp_threshold_next, 1000);
  assert.equal(p30.identity.exp_gap, 1000);
});

// ============ F10. 端到端阅历：小游戏按星给（契约 §E8）============
test('F10a 端到端阅历：小游戏 3★ +20 阅历', async () => {
  const u = await makeUser();
  const f3 = await minigameFinish(u.tok, 30); // 3000 分 3★
  assert.equal(f3.stars, 3);
  assert.equal(f3.exp, 20, '3★ +20 阅历');
  assert.equal(f3.level, 1);
});

test('F10b 端到端阅历：小游戏 1★ 应 +10（TEST-004：实现按固定 20 给）', async () => {
  const u = await makeUser();
  const f1 = await minigameFinish(u.tok, 6); // 600 分 1★
  assert.equal(f1.stars, 1);
  assert.equal(f1.exp, 10, '1★ 应 +10 阅历（契约 §E8），实得 20（TEST-004）');
});

test('F10c 端到端阅历：小游戏 2★ 应 +15（TEST-004：实现按固定 20 给）', async () => {
  const u = await makeUser();
  const f2 = await minigameFinish(u.tok, 18); // 1800 分 2★
  assert.equal(f2.stars, 2);
  assert.equal(f2.exp, 15, '2★ 应 +15 阅历（契约 §E8），实得 20（TEST-004）');
});

test('F10d 端到端阅历：小游戏 0★ 应 +0（TEST-004：实现按固定 20 给，0★ 刷分可无限刷阅历）', async () => {
  const u = await makeUser();
  const f0 = await minigameFinish(u.tok, 0); // 0 分 0★
  assert.equal(f0.stars, 0);
  assert.equal(f0.exp, 0, '0★ 应 +0 阅历（契约只列 1–3★），实得 20（TEST-004）');
});

test('F10e 端到端阅历（TEST-004 复验）：进货对局也按星给——1★ +10、0★ +0', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 5, 100000);
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(un.j.unlocked, 'supermarket');
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  const restockFinish = async (done) => {
    const st = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
    assert.equal(st.s, 200, JSON.stringify(st.j));
    const f = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done, errors: 0, max_combo: 0}, score_claim: done * 100, idem_key: idem()}, u.tok);
    assert.equal(f.s, 200, JSON.stringify(f.j));
    return f.j;
  };
  // 1★：2 箱 +6h（2h→8h），费用 3888 = 满补 7776 × 6/12，阅历 +10
  const f1 = await restockFinish(6);
  assert.equal(f1.stars, 1);
  assert.equal(f1.boxes_received, 2);
  assert.equal(f1.hours_added, 6);
  assert.equal(f1.stock_hours, 8);
  assert.equal(f1.restock_cost, 3888);
  assert.equal(f1.exp, 10, '进货 1★ +10 阅历');
  // 0★：1 箱 +3h（8h→11h），费用 1944 = 7776 × 3/12，阅历 +0（累计仍 10）
  const f0 = await restockFinish(0);
  assert.equal(f0.stars, 0);
  assert.equal(f0.boxes_received, 1);
  assert.equal(f0.hours_added, 3);
  assert.equal(f0.stock_hours, 11);
  assert.equal(f0.restock_cost, 1944);
  assert.equal(f0.exp, 10, '进货 0★ +0 阅历，累计仍 10');
});

// ============ S. 开店门 ============
test('S1 开店门：超市 5/服装 10/玩具 15/甜品 20/美妆 25，逐级验（低 1 级 LEVEL_TOO_LOW，到级开店扣费）；失败不扣钱不发人', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 1, 1000000);
  const tryUnlock = async (shopKey, level) => {
    setLevel(u.uid, level);
    return call('POST', '/api/game/shop/unlock', {shop_key: shopKey, idem_key: idem()}, u.tok);
  };
  const cash = () => db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  const hasStaff = k => !!db().prepare('SELECT 1 FROM game_staff WHERE user_id=? AND staff_key=?').get(u.uid, k);
  // 超市：4 级失败不扣钱不发苏棠；5 级开，扣 500，发苏棠
  assert.equal((await tryUnlock('supermarket', 4)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal(cash(), 1000000, '失败不扣钱');
  assert.equal(hasStaff('sutang'), false, '失败不发人');
  assert.equal((await tryUnlock('supermarket', 5)).j.unlocked, 'supermarket');
  assert.equal(cash(), 999500);
  assert.equal(hasStaff('sutang'), true);
  // 服装 9/10，扣 2000
  assert.equal((await tryUnlock('clothing', 9)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal(cash(), 999500);
  assert.equal((await tryUnlock('clothing', 10)).j.unlocked, 'clothing');
  assert.equal(cash(), 997500);
  // 玩具 14/15，扣 8000
  assert.equal((await tryUnlock('toy', 14)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal(cash(), 997500, '失败不扣钱');
  assert.equal((await tryUnlock('toy', 15)).j.unlocked, 'toy');
  assert.equal(cash(), 989500);
  // 甜品 19/20，扣 25000
  assert.equal((await tryUnlock('dessert', 19)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal((await tryUnlock('dessert', 20)).j.unlocked, 'dessert');
  assert.equal(cash(), 964500);
  // 美妆 24/25，扣 80000
  assert.equal((await tryUnlock('beauty', 24)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal((await tryUnlock('beauty', 25)).j.unlocked, 'beauty');
  assert.equal(cash(), 884500);
});

test('S2 2 层 15 级：14 级 LEVEL_TOO_LOW，15 级开，不扣钱', async () => {
  const u = await makeUser();
  setLevelCash(u.uid, 1, 1000000);
  setLevel(u.uid, 14);
  const f14 = await call('POST', '/api/game/shop/unlock', {shop_key: 'floor_2', idem_key: idem()}, u.tok);
  assert.equal(f14.j.error.code, 'LEVEL_TOO_LOW');
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash, 1000000);
  setLevel(u.uid, 15);
  const f15 = await call('POST', '/api/game/shop/unlock', {shop_key: 'floor_2', idem_key: idem()}, u.tok);
  assert.equal(f15.s, 200, JSON.stringify(f15.j));
  assert.equal(f15.j.unlocked, 'floor_2');
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash, 1000000, '2 层是视觉分区，不扣钱');
});

// ============ D. 第 3 派工位 ============
test('D1 第 3 派工位：19 级仍锁，20 级开', async () => {
  const u = await makeUser();
  for (const k of ['qiaoyinuo', 'chengyu']) {
    db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?, ?, 1, NULL, ?, 'draw')").run(u.uid, k, Date.now());
  }
  setLevel(u.uid, 10);
  const a1 = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(a1.s, 200, JSON.stringify(a1.j));
  const a2 = await call('POST', '/api/game/staff/assign', {staff_key: 'qiaoyinuo', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(a2.s, 200, JSON.stringify(a2.j));
  setLevel(u.uid, 19);
  const locked = await call('POST', '/api/game/staff/assign', {staff_key: 'chengyu', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(locked.j.error.code, 'SLOT_LOCKED', '19 级第 3 位仍锁');
  setLevel(u.uid, 20);
  const a3 = await call('POST', '/api/game/staff/assign', {staff_key: 'chengyu', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(a3.s, 200, JSON.stringify(a3.j));
  assert.equal(a3.j.dispatch_level, 0);
});
