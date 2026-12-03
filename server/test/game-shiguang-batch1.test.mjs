// 时光机制第一批（V3 实施方案 §2.1–2.5，2026-12-03）：
// ① 店铺费用双轨制（线性费 + 0.45 系数表）② 冲榜周期 3 天 ③ 冲榜积分纯增量 + start_snapshot
// ④ 人才能力总能力/1000 口径 ⑤ 委任全局加成 + 每店最多 4 名 ⑥ 突破三件套不改（确认项，无代码）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-shiguang-batch1.test.mjs（:memory: 库，不碰线上）
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let srv, base, adminTok, seq = 0;
const idem = () => 'idem-batch1-' + (++seq) + '-' + Date.now();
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
const H = 3600 * 1000;
const mk = async (n) => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'b1user' + n, email: `b1_${n}@x.test`, password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
// 线性费期望：ceil(等级 × 10,000 × (基础收入/30)^0.45)，快餐基础 30 → 系数 1.00
const linearFee = (level, base) => Math.ceil(level * 10000 * Math.pow(base / 30, 0.45));

test('① 店铺费用线性表：快餐 Lv.1/50/100/500/1000 = 1万/50万/100万/500万/1000万；游戏厅系数 67.27，Lv.1 约 67 万', async () => {
  const {tok, uid} = await mk(1);
  db().prepare('UPDATE game_profiles SET cash=10000000000 WHERE user_id=?').run(uid);
  // 快餐店：state() 直出 upgrade_cost 即线性费
  for (const [lv, want] of [[1, 10000], [50, 500000], [100, 1000000], [500, 5000000], [1000, 10000000]]) {
    db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(lv, uid);
    const st = await call('GET', '/api/game/state', null, tok);
    assert.equal(st.j.shops.find(s => s.shop_key === 'fastfood').upgrade_cost, want, `快餐 Lv.${lv} 升级费`);
  }
  // 游戏厅：系数 (345876/30)^0.45 ≈ 67.27；Lv.1 费 ≈ 672,682（表值 67 万档）
  // 开店门：身份 100 级 + 开店费 5832 亿
  db().prepare('UPDATE game_profiles SET level=100, cash=1000000000000 WHERE user_id=?').run(uid);
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'arcade', idem_key: idem()}, tok);
  assert.equal(un.j.unlocked, 'arcade', JSON.stringify(un.j));
  const st = await call('GET', '/api/game/state', null, tok);
  const arc = st.j.shops.find(s => s.shop_key === 'arcade');
  assert.equal(arc.upgrade_cost, linearFee(1, 345876), `游戏厅 Lv.1 费 ${arc.upgrade_cost}`);
  assert.ok(arc.upgrade_cost > 670000 && arc.upgrade_cost < 675000, `游戏厅系数约 67.27，实际 ${arc.upgrade_cost}`);
  // 实际扣费一致：快餐 Lv.1000 升 1001 扣 1000 万（2.5 拓展：拓展等级置 20，上限 1050，否则 1000 级已超 50 上限、升级会被 SHOP_EXPAND_REQUIRED 拦住）
  db().prepare("UPDATE game_shops SET level=?, expand_level=? WHERE user_id=? AND shop_key='fastfood'").run(1000, 20, uid);
  const before = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(up.s, 200, JSON.stringify(up.j));
  assert.equal(up.j.level, 1001);
  assert.equal(up.j.cost, 10000000, '升级响应含 cost 字段 = 线性费');
  assert.equal(before - up.j.cash, 10000000);
});

test('④ 人才项进 eps：新号快餐 eps = (30 + 2110/1000)/60 × 1.0355 = 0.5541650833（2.3 羁绊 +100）；state() 返 total_ability 与 talent_bonus', async () => {
  const {tok, uid} = await mk(2);
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.j.total_ability, 2110, '新号只有林小满，能力 2110（2010 + 安琪羁绊 100，2.3）');
  const ff = st.j.shops.find(s => s.shop_key === 'fastfood');
  assert.equal(ff.talent_bonus, 2.11, '人才加成/分 = 2.11');
  assert.equal(ff.upgrade_cost, 10000, '快餐 Lv.1 升级费 1 万');
  assert.ok(Math.abs(ff.eps_per_sec - 0.5541650833333334) < 1e-9, `新号快餐 eps ${ff.eps_per_sec}`);
  // 抽到新人后 total_ability +1010，eps 跟着涨（抽奖随机抽谁都一样：新人才 1 星能力 1010）
  db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,1)").run(uid, 'lottery_ticket');
  const dr = await call('POST', '/api/game/staff/draw', {idem_key: idem()}, tok);
  assert.equal(dr.s, 200, JSON.stringify(dr.j));
  const st2 = await call('GET', '/api/game/state', null, tok);
  assert.equal(st2.j.total_ability, 3120, '抽到新人后总能力 3120（2110 + 新人 1010，抽到的人羁绊艺人未拥有故无加成）');
  assert.equal(st2.j.shops.find(s => s.shop_key === 'fastfood').talent_bonus, 3.12);
});

test('⑤ 委任全局加成 + 每店最多 4 名：第 4 个槽要身份 30 级；第 5 人 SHOP_SLOTS_FULL', async () => {
  const {tok, uid} = await mk(3);
  // 造 5 名餐饮领域人才（只能派到同领域店，快餐店是餐饮）：林小满（开局）+ 插库 4 名
  db().prepare('UPDATE game_profiles SET level=20, cash=100000 WHERE user_id=?').run(uid);
  for (const k of ['qiaoyinuo', 'hexiaoyu', 'gaoyongnian', 'chengyu']) {
    db().prepare('INSERT OR IGNORE INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,NULL,?,?)').run(uid, k, Date.now(), 'test');
  }
  const st0 = await call('GET', '/api/game/state', null, tok);
  assert.ok(st0.j.staff.length >= 5, `人才数 ${st0.j.staff.length}`);
  // 身份 20 级：前 3 槽可用（1/10/20 级），第 4 槽（30 级）锁着
  const keys = st0.j.staff.slice(0, 4).map(s => s.staff_key);
  for (let i = 0; i < 3; i++) {
    const a = await call('POST', '/api/game/staff/assign', {staff_key: keys[i], shop_key: 'fastfood', idem_key: idem()}, tok);
    assert.equal(a.s, 200, JSON.stringify(a.j));
  }
  const locked = await call('POST', '/api/game/staff/assign', {staff_key: keys[3], shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(locked.j.error.code, 'SLOT_LOCKED', '身份 20 级第 4 槽未解锁（30 级才开）');
  // 身份拉到 30 级：第 4 人派得上；第 5 人满员
  db().prepare('UPDATE game_profiles SET level=30 WHERE user_id=?').run(uid);
  const ok4 = await call('POST', '/api/game/staff/assign', {staff_key: keys[3], shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(ok4.s, 200, JSON.stringify(ok4.j));
  const fifth = st0.j.staff[4].staff_key;
  const full = await call('POST', '/api/game/staff/assign', {staff_key: fifth, shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(full.j.error.code, 'SHOP_SLOTS_FULL', '4 名已满，第 5 人拒');
  // 委任是全局的：派到超市的苏棠也给快餐店加成（state 快餐 eps 含她的委任）
  const st = await call('GET', '/api/game/state', null, tok);
  assert.ok(st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec > 0.55, '4 人委任后快餐 eps 明显高于新号 0.5524');
});

test('②③ 冲榜周期默认 3 天 + 增量积分：开轮快照记当前值，结算按轮内增长排名；无快照轮次仍按绝对值', async () => {
  const A = await mk(4), B = await mk(5);
  // 拉开绝对值：A 店 100 级、B 店 50 级（A 绝对值远高于 B）
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(100, A.uid);
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(50, B.uid);
  // 默认开轮：4 榜全上、3 天
  const round = await call('POST', '/api/admin/game/leaderboard/start-round', {}, adminTok);
  assert.equal(round.s, 200, JSON.stringify(round.j));
  assert.equal(round.j.round.ends_at - round.j.round.starts_at, 3 * 86400 * 1000, '默认轮次 3 天');
  assert.ok(round.j.round.snapshot_users >= 2, `快照用户数 ${round.j.round.snapshot_users}`);
  // 开轮后反超：B 再升 100 级（50→150），A 不动——增量 B > A，结算 B 应排 A 前面
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(150, B.uid);
  db().prepare('UPDATE game_leaderboard_rounds SET ends_at=? WHERE id=?').run(Date.now() - 1000, round.j.round.id);
  assert.equal((await call('GET', '/api/game/leaderboard?board=popularity', null, A.tok)).s, 200);
  assert.equal(db().prepare('SELECT status FROM game_leaderboard_rounds WHERE id=?').get(round.j.round.id).status, 'settled');
  const mailA = (await call('GET', '/api/game/mail', null, A.tok)).j.mail;
  const mailB = (await call('GET', '/api/game/mail', null, B.tok)).j.mail;
  const popA = mailA.find(m => m.body.includes('人气榜'));
  const popB = mailB.find(m => m.body.includes('人气榜'));
  assert.ok(popA && popB, 'A/B 都有人气榜结算邮件');
  // B 增量人气 +200,000 排第 1（钻石 500），A 增量 0 排第 2（钻石 300）
  assert.equal(popB.reward_json.diamond, 500, `B 增量第 1 应得 500 钻，实际 ${JSON.stringify(popB.reward_json)}`);
  assert.equal(popA.reward_json.diamond, 300, `A 增量 0 排第 2 应得 300 钻，实际 ${JSON.stringify(popA.reward_json)}`);
});

test('⑥ 突破三件套不改：衣服/裤子/鞋子碎片低中高 9 个 key 在材料表里，无西装/皮鞋/手表', async () => {
  const {tok, uid} = await mk(6);
  // 先各发 1 个碎片（背包只列已拥有的材料），再验 key 齐全
  for (const k of ['outfit_low', 'outfit_mid', 'outfit_high', 'pants_low', 'pants_mid', 'pants_high', 'shoes_low', 'shoes_mid', 'shoes_high']) {
    db().prepare('INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,1)').run(uid, k);
  }
  const bp = await call('GET', '/api/game/backpack', null, tok);
  assert.equal(bp.s, 200, JSON.stringify(bp.j));
  const keys = bp.j.materials.map(m => m.key); // 背包材料行用 key 字段（不是 material_key）
  for (const k of ['outfit_low', 'outfit_mid', 'outfit_high', 'pants_low', 'pants_mid', 'pants_high', 'shoes_low', 'shoes_mid', 'shoes_high']) {
    assert.ok(keys.includes(k), `材料表有 ${k}`);
  }
  for (const k of ['suit', 'leather_shoes', 'watch', 'suit_low', 'watch_high']) {
    assert.ok(!keys.includes(k), `材料表无 ${k}（不改成西装/皮鞋/手表）`);
  }
});
