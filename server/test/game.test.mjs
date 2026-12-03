// 时尚都市 · 后端自测（契约 V1.3 + 卡权益方案 V1.1）
// 跑法：node --test test/game.test.mjs（:memory: 库，不碰线上）
// 覆盖：建档、离线无卡/分段/年卡 +20%/双卡分段、收钱幂等、升级/解锁、派工/升星/抽奖、
// 加成相加不连乘、小游戏验分与双倍、事件、任务、商店/双卡/买礼包/开卡赠礼、vb-grant 鉴权与铁律、纪录。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG} from '../game-config.mjs';

let srv, base, tok, uid, adminTok, seq = 0;
// 小游戏测试里那局 2★ cook 的实际结算钞票（纪录测试用它断言累计值；中间商店/买卡测试会改店/人才状态，
// 事后按实时 eps 反推会算错——以对局当时的 fin.j.cash_earned 为准）
let minigameCash2Star = null;
const idem = () => 'idem-' + (++seq) + '-' + Date.now();
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user1', email: 'g1@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  tok = reg.j.token; uid = reg.j.user.id;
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
// (C) 2026-12-03：自动升全拿掉——升级只走手动口；连点多级用本 helper 逐级点。
const levelUp = async (t) => call('POST', '/api/game/identity/level-up', {idem_key: idem()}, t);
const levelUpTo = async (t, target) => {
  let last = null;
  for (let i = 0; i < 120; i++) {
    const r = await levelUp(t);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    last = r.j;
    if (r.j.level >= target) return last;
  }
  assert.fail('连点 120 次未到 ' + target + ' 级，最后一级=' + (last && last.level));
};

test('未登录 401；首次 profile 自动建档 cash=10（开局钞票直接进现金）、快餐店 1 级 accrued=0、拥有林小满', async () => {
  assert.equal((await call('GET', '/api/game/profile')).s, 401);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.level, 1); assert.equal(r.j.cash, 10, '开局 10 钞票直接进现金（自动入账，不再攒气泡）'); assert.equal(r.j.vb, 0); assert.equal(r.j.diamond, 0);
  assert.equal(r.j.offline.cash, 0);
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.j.shops.length, 1);
  assert.equal(st.j.shops[0].shop_key, 'fastfood'); assert.equal(st.j.shops[0].level, 1); assert.equal(st.j.shops[0].accrued_cash, 0, '气泡池已废，恒 0');
  assert.ok(st.j.staff.some(s => s.staff_key === 'linxiaoman'), JSON.stringify(st.j.staff));
  assert.equal(st.j.tasks.filter(t => t.day_key === 'main').length, 40);
  assert.equal(st.j.tasks.filter(t => t.day_key !== 'main').length, 18, '5 个每日任务 + 13 个福利任务（在线 5 + 签到 7 + 补签 1）');
});

test('离线无卡 10h 按 6h 截断：55169 钞票（店铺 11969 + 工厂 43200，开局 +2.55% + 商场 Lv.1 +1% + 人才总能力 2.11/分，2.3 羁绊 +100）；月卡过期分段：前 8h 按 12h、后 2h 按 6h，共 91949 钞票', async () => {
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - 10 * H, uid);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.j.offline.cash, 55169, JSON.stringify(r.j.offline));
  assert.equal(r.j.offline.per_shop.find(s => s.shop_key === 'fastfood').cash, 11969, '店铺部分不变');
  assert.equal(r.j.offline.per_shop.find(s => s.shop_key === 'factory_1').cash, 43200, '工厂 2/秒 × 6h 也进离线结算');
  assert.equal(r.j.offline.segments.length, 1);
  assert.equal(r.j.offline.segments[0].segment, 'none');
  assert.equal(r.j.offline.segments[0].hours_settled, 6);
  assert.equal(r.j.cash, 55179);
  // 月卡：2 小时前过期，离线 10h → A 段 8h（旧卡 12h 上限不截）+ B 段 2h（6h 上限不截）
  // 同一 now 取两个时刻，避免两次 Date.now() 跨毫秒导致段长差 1ms
  const now2 = Date.now();
  db().prepare('UPDATE game_profiles SET monthly_expires_at=?, last_seen_at=? WHERE user_id=?').run(now2 - 2 * H, now2 - 10 * H, uid);
  const r2 = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r2.j.offline.cash, 91949, JSON.stringify(r2.j.offline));
  assert.equal(r2.j.offline.per_shop.find(s => s.shop_key === 'factory_1').cash, 72000, '工厂 8h + 2h = 72000');
  assert.equal(r2.j.offline.segments.length, 2);
  assert.equal(r2.j.offline.segments[0].segment, 'monthly');
  assert.equal(r2.j.offline.segments[0].hours_settled, 8);
  assert.equal(r2.j.offline.segments[1].segment, 'none');
  assert.equal(r2.j.offline.segments[1].hours_settled, 2);
  assert.equal(r2.j.cash, 147128);
  db().prepare('UPDATE game_profiles SET monthly_expires_at=NULL WHERE user_id=?').run(uid);
});

test('离线年卡 30h 按 24h 截断且 +20%：264815 钞票（店铺 57455 + 工厂 207360）', async () => {
  const now3 = Date.now();
  db().prepare('UPDATE game_profiles SET yearly_expires_at=?, last_seen_at=? WHERE user_id=?').run(now3 + 300 * 24 * H, now3 - 30 * H, uid);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.j.offline.cash, 264815, JSON.stringify(r.j.offline));
  assert.equal(r.j.offline.per_shop.find(s => s.shop_key === 'fastfood').cash, 57455, '店铺部分不变');
  assert.equal(r.j.offline.per_shop.find(s => s.shop_key === 'factory_1').cash, 207360, '工厂 2/秒 × 24h × 1.2 也进离线结算');
  assert.equal(r.j.offline.segments.length, 1);
  assert.equal(r.j.offline.segments[0].segment, 'yearly');
  assert.equal(r.j.offline.segments[0].hours_settled, 24);
  assert.equal(r.j.cash, 411943);
  db().prepare('UPDATE game_profiles SET yearly_expires_at=NULL WHERE user_id=?').run(uid);
});

test('离线双卡分段：月卡中途过期、年卡全程生效，两段都按年卡 24h 上限 +20%，10h 共 110339 钞票（店铺 23939 + 工厂 86400）', async () => {
  const now4 = Date.now();
  db().prepare('UPDATE game_profiles SET monthly_expires_at=?, yearly_expires_at=?, last_seen_at=? WHERE user_id=?').run(now4 - 2 * H, now4 + 300 * 24 * H, now4 - 10 * H, uid);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.j.offline.cash, 110339, JSON.stringify(r.j.offline));
  assert.equal(r.j.offline.per_shop.find(s => s.shop_key === 'factory_1').cash, 86400, '工厂 2/秒 × 10h × 1.2');
  assert.equal(r.j.offline.segments.length, 2);
  assert.equal(r.j.offline.segments[0].segment, 'yearly');
  assert.equal(r.j.offline.segments[0].hours_settled, 8);
  assert.equal(r.j.offline.segments[1].segment, 'yearly');
  assert.equal(r.j.offline.segments[1].hours_settled, 2);
  assert.equal(r.j.cash, 522282);
  db().prepare('UPDATE game_profiles SET monthly_expires_at=NULL, yearly_expires_at=NULL WHERE user_id=?').run(uid);
});

test('收钱口已退役（自动入账）：1h 未回，调 collect 即结算 9194（店铺 1994 + 工厂 7200）；同 idem_key 重放返回首次结果；再收为 0', async () => {
  // 自动入账：收入不再攒气泡——拨回 last_seen_at 1h，collect 调用的 gameAuth 先结 1h（店铺 1994 + 工厂 7200），
  // collect 本身只回显本次结算数 + deprecated，不再是收入路径。
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - H, uid);
  const k1 = idem();
  const r = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: k1}, tok);
  assert.equal(r.j.deprecated, true, JSON.stringify(r.j));
  // 店铺 1994 在 floor 边界（eps×3600≈1994.99）：毫秒尘可翻到 1995，±1；工厂 7200 精确（2×3600 整）
  assert.ok(Math.abs(r.j.collected_cash - 9194) <= 1, `1h 结算应为店铺 1994 + 工厂 7200 = 9194，实测 ${JSON.stringify(r.j)}`);
  assert.equal(r.j.factory_cash, 7200, JSON.stringify(r.j));
  assert.ok(Math.abs(r.j.cash - (522282 + 9194)) <= 1);
  const replay = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: k1}, tok);
  assert.equal(replay.j.idempotent, true);
  assert.equal(replay.j.collected_cash, r.j.collected_cash);
  assert.equal(replay.j.cash, r.j.cash);
  const r2 = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: idem()}, tok);
  assert.equal(r2.j.collected_cash, 0);
});

test('升级：店铺 Lv.1→2 费用 10000、Lv.2→3 费用 20000（线性费：等级 × 10,000 × 系数，快餐系数 1.00；旧式每分钟收益 × (10+0.1×等级) 作废）；设备 600；钞票不足被拒', async () => {
  db().prepare('UPDATE game_profiles SET cash=40000 WHERE user_id=?').run(uid);
  const u1 = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(u1.j.level, 2); assert.equal(u1.j.cash, 30000, JSON.stringify(u1.j)); assert.equal(u1.j.cost, 10000);
  const u2 = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(u2.j.level, 3); assert.equal(u2.j.cash, 10000); assert.equal(u2.j.cost, 20000);
  const it = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'item', item_key: 'item_1', idem_key: idem()}, tok);
  assert.equal(it.j.level, 1); assert.equal(it.j.cash, 9400);
  db().prepare('UPDATE game_profiles SET cash=0 WHERE user_id=?').run(uid);
  const bad = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(bad.j.error.code, 'INSUFFICIENT_CASH');
  db().prepare('UPDATE game_profiles SET cash=10000 WHERE user_id=?').run(uid);
});

test('解锁：等级不够被拒；超市 500 钞票解锁并送苏棠；2 层要 15 级', async () => {
  db().prepare('UPDATE game_profiles SET level=2 WHERE user_id=?').run(uid);
  const low = await call('POST', '/api/game/shop/unlock', {shop_key: 'clothing', idem_key: idem()}, tok);
  assert.equal(low.j.error.code, 'LEVEL_TOO_LOW');
  db().prepare('UPDATE game_profiles SET level=5 WHERE user_id=?').run(uid);
  const ok = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(ok.j.unlocked, 'supermarket');
  assert.ok(ok.j.staff_unlocked.includes('sutang'));
  assert.equal(ok.j.cash, 9500);
  const dup = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(dup.j.error.code, 'SHOP_ALREADY_UNLOCKED');
  const f2low = await call('POST', '/api/game/shop/unlock', {shop_key: 'floor_2', idem_key: idem()}, tok);
  assert.equal(f2low.j.error.code, 'LEVEL_TOO_LOW');
  db().prepare('UPDATE game_profiles SET level=15 WHERE user_id=?').run(uid);
  const f2 = await call('POST', '/api/game/shop/unlock', {shop_key: 'floor_2', idem_key: idem()}, tok);
  assert.equal(f2.j.unlocked, 'floor_2');
  db().prepare('UPDATE game_profiles SET level=10 WHERE user_id=?').run(uid);
  const cl = await call('POST', '/api/game/shop/unlock', {shop_key: 'clothing', idem_key: idem()}, tok);
  assert.equal(cl.j.unlocked, 'clothing');
});

test('派工：苏棠去超市；跨领域被拒；第二工位要身份 10 级；升星按档位价；抽奖', async () => {
  const a1 = await call('POST', '/api/game/staff/assign', {staff_key: 'sutang', shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(a1.j.assigned_shop_key, 'supermarket');
  assert.equal(a1.j.dispatch_level, 0);
  // 顾晚晴是时尚领域，超市是商贸 → 跨领域被拒（不是槽位锁）
  const cross = await call('POST', '/api/game/staff/assign', {staff_key: 'guwanqing', shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(cross.j.error.code, 'DOMAIN_MISMATCH');
  // 同领域第二人：赵砚舟（商贸）先入库；身份 3 级 < 10 → 槽位锁；升到 10 级 → 派上
  db().prepare('UPDATE game_profiles SET level=3 WHERE user_id=?').run(uid);
  db().prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,?,?,?,?)').run(uid, 'zhaoyanzhou', 1, null, Date.now(), 'draw');
  const locked = await call('POST', '/api/game/staff/assign', {staff_key: 'zhaoyanzhou', shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(locked.j.error.code, 'SLOT_LOCKED');
  db().prepare('UPDATE game_profiles SET level=10 WHERE user_id=?').run(uid);
  const a2 = await call('POST', '/api/game/staff/assign', {staff_key: 'zhaoyanzhou', shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(a2.j.assigned_shop_key, 'supermarket');
  // 恢复：身份回 3 级，赵砚舟撤下（不影响后面对快餐店的加成断言）
  db().prepare('UPDATE game_profiles SET level=3 WHERE user_id=?').run(uid);
  const off = await call('POST', '/api/game/staff/assign', {staff_key: 'zhaoyanzhou', shop_key: null, idem_key: idem()}, tok);
  assert.equal(off.j.assigned_shop_key, null);
  const a3 = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(a3.j.assigned_shop_key, 'fastfood');
  const noMat = await call('POST', '/api/game/staff/starup', {staff_key: 'linxiaoman', idem_key: idem()}, tok);
  assert.equal(noMat.j.error.code, 'INSUFFICIENT_MATERIAL');
  // 林小满青铜 T2：1→2 星 = 15 碎片 ×1 星（旧价 10 作废）
  db().prepare('INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?)').run(uid, 'star_shard', 15);
  const star = await call('POST', '/api/game/staff/starup', {staff_key: 'linxiaoman', idem_key: idem()}, tok);
  assert.equal(star.j.star, 2);
  assert.equal(star.j.tier, 2); assert.equal(star.j.tier_name, '青铜');
  const noTicket = await call('POST', '/api/game/staff/draw', {count: 1, idem_key: idem()}, tok);
  assert.equal(noTicket.j.error.code, 'INSUFFICIENT_TICKET');
  db().prepare('INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?)').run(uid, 'lottery_ticket', 2);
  const draw = await call('POST', '/api/game/staff/draw', {count: 1, idem_key: idem()}, tok);
  assert.equal(draw.j.results.length, 1);
  // 20 人全池（OQ-06 口径 A，总权重 88）；结果带档位
  const roster = ['linxiaoman', 'sutang', 'guwanqing', 'shenxingye', 'lutiantian', 'baizhi', 'qiaoyinuo', 'chenmo', 'tangxiaotang', 'ailin', 'jiangchaosheng', 'miduoduo', 'qinguanlan', 'xuman', 'yeqinghe', 'shenmanqing', 'chengyu', 'hexiaoyu', 'zhaoyanzhou', 'hanyian'];
  assert.ok(roster.includes(draw.j.results[0].staff_key), JSON.stringify(draw.j));
  assert.ok(draw.j.results[0].tier_name, JSON.stringify(draw.j));
  assert.equal(draw.j.tickets_left, 1);
});

test('加成相加不连乘：设备 3 级 (+20%) + 林小满 5 星委任 8.5% + 打理 4.25% + 苏棠委任 2%（派驻超市，全店都吃）+ 商场 Lv.1 1% = ×1.3575，不是 ×1.2×1.3', async () => {
  db().prepare('UPDATE game_shop_items SET level=3 WHERE user_id=? AND shop_key=? AND item_key=?').run(uid, 'fastfood', 'item_1');
  db().prepare('UPDATE game_staff SET star=5 WHERE user_id=? AND staff_key=?').run(uid, 'linxiaoman');
  const st = await call('GET', '/api/game/state', null, tok);
  const eps = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  // 快餐店 3 级基础 30×1.1²/60；人才项 = 人才总能力/1000（林小满 5 星 6010 + 苏棠 1010 + 赵砚舟 1010 + 抽到的人才 1010 = 9040 → 9.04/分，
  // 抽到谁都是 1 星新人才 1010——从 state() 的 total_ability 实时取，不硬编码，避免抽奖随机性）；
  // 加成 0.2 + 林小满委任 85×5×0.02% (0.085) + 打理 85×5×0.01% (0.0425) + 苏棠委任 100×1×0.02% (0.02) + 商场 Lv.1 1% (0.01) = 0.3575 → ×1.3575（日上限折算不触发：上限率 14.76/秒 >> 基础）
  const expected = (30 * 1.1 * 1.1 + st.j.total_ability / 1000) / 60 * 1.3575;
  assert.ok(Math.abs(eps - expected) < 1e-9, `eps ${eps} vs 预期 ${expected}`);
  // 恢复：设备回 1 级、林小满回 2 星
  db().prepare('UPDATE game_shop_items SET level=1 WHERE user_id=? AND shop_key=? AND item_key=?').run(uid, 'fastfood', 'item_1');
  db().prepare('UPDATE game_staff SET star=2 WHERE user_id=? AND staff_key=?').run(uid, 'linxiaoman');
});

test('小游戏：开局给 session 与双倍余 5；结算 done20/错1/连击5=2070 分二星，结算 V1 钞票 = 小时收入×10% 双倍；错分被拒；超时按放弃', async () => {
  const st0 = await call('GET', '/api/game/state', null, tok);
  const epsFF = st0.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  // 快餐店 Lv.3（升 2 次）+ 设备 item_1 1 级（+20%/3）+ 林小满 2 星委任 3.4% + 打理 1.7% + 苏棠委任 2% + 商场 1%
  // + 人才总能力/1000（林小满 2 星 3110 + 苏棠 1010 + 赵砚舟 1010 + 抽到的人才 1010 = 6140 → 6.14/分，2.3 羁绊 +100）；
  // 现金期望由该 eps 实时算，不硬编码
  const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.ok(st.j.session_id); assert.equal(st.j.duration_sec, 75); assert.equal(st.j.double_reward_left, 5);
  const fin = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done: 20, errors: 1, max_combo: 5}, score_claim: 2070, idem_key: idem()}, tok);
  assert.equal(fin.j.score, 2070); assert.equal(fin.j.stars, 2);
  // 结算 V1：小时收入 = epsFF×3600（2.3 羁绊后 eps 比旧数 0.6943 略涨），二星 10% 向上取整后双倍 ×2（旧口径 score/10×2 = 414 作废）
  assert.equal(fin.j.cash_earned, Math.ceil(epsFF * 3600 * 0.1) * 2, JSON.stringify(fin.j));
  minigameCash2Star = fin.j.cash_earned;
  assert.equal(fin.j.best_score, 2070); assert.equal(fin.j.double_reward, true);
  assert.equal(fin.j.exp_gained, 15, '二星阅历 15 ' + JSON.stringify(fin.j));
  assert.equal(fin.j.reputation_gained, 0, '二星口碑 0（仅三星 +10）' + JSON.stringify(fin.j));
  assert.equal(fin.j.random_material_gained, 0, '二星无随机材料（仅三星 ×1）' + JSON.stringify(fin.j));
  assert.equal(fin.j.freshness_gained, 0, '快餐店无新鲜度' + JSON.stringify(fin.j));
  assert.equal(fin.j.double_reward_left, 4, '结算后本店双倍余 4' + JSON.stringify(fin.j));
  const gone = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done: 20, errors: 1, max_combo: 5}, score_claim: 2070, idem_key: idem()}, tok);
  assert.equal(gone.j.error.code, 'SESSION_NOT_FOUND');
  const st2 = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(st2.j.double_reward_left, 4);
  const badScore = await call('POST', '/api/game/minigame/finish', {session_id: st2.j.session_id, ops_summary: {done: 20, errors: 1, max_combo: 5}, score_claim: 9999, idem_key: idem()}, tok);
  assert.equal(badScore.j.error.code, 'INVALID_SCORE');
  const st3 = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, tok);
  srv.game._sessions.get(st3.j.session_id).expiresAt = Date.now() - 1;
  const expired = await call('POST', '/api/game/minigame/finish', {session_id: st3.j.session_id, ops_summary: {done: 1, errors: 0, max_combo: 1}, score_claim: 120, idem_key: idem()}, tok);
  assert.equal(expired.j.error.code, 'SESSION_EXPIRED');
});

test('事件：首次进游戏生成 lost_item；found 得 200 钞票；同 key 重放不重复；新 key 再解已处理', async () => {
  const tr = await call('GET', '/api/game/event/trigger', null, tok);
  assert.ok(tr.j.event, JSON.stringify(tr.j));
  assert.equal(tr.j.event.event_key, 'lost_item');
  const key = idem();
  const r = await call('POST', '/api/game/event/resolve', {event_id: tr.j.event.id, choice: 'found', idem_key: key}, tok);
  assert.equal(r.j.reward.cash, 200);
  const cashAfter = r.j.cash;
  const replay = await call('POST', '/api/game/event/resolve', {event_id: tr.j.event.id, choice: 'found', idem_key: key}, tok);
  assert.equal(replay.j.idempotent, true);
  assert.equal(replay.j.cash, cashAfter);
  const again = await call('POST', '/api/game/event/resolve', {event_id: tr.j.event.id, choice: 'found', idem_key: idem()}, tok);
  assert.equal(again.j.error.code, 'EVENT_NOT_PENDING');
  // 错选项：把上一事件创建时间拨回 31 分钟，profile 再生成一个，错选项被拒
  db().prepare('UPDATE game_events SET created_at=? WHERE user_id=?').run(Date.now() - 31 * 60 * 1000, uid);
  await call('GET', '/api/game/profile', null, tok);
  const tr2 = await call('GET', '/api/game/event/trigger', null, tok);
  assert.ok(tr2.j.event);
  const badChoice = await call('POST', '/api/game/event/resolve', {event_id: tr2.j.event.id, choice: 'bogus', idem_key: idem()}, tok);
  assert.equal(badChoice.j.error.code, 'BAD_CHOICE');
});

test('任务：每日任务奖 100 钞票 + 随机材料 ×1 + 阅历 10；再领已领取；未完成不能领；卡每日领取无卡不存在', async () => {
  const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Shanghai'});
  // 阅历清零再测（+10 不会触发升级，下一级费用 ≥48）；随机材料池 = 星光碎片 + 晋升碎片 + 新鲜度
  db().prepare('UPDATE game_profiles SET exp=0 WHERE user_id=?').run(uid);
  const poolCount = () => db().prepare("SELECT COALESCE(SUM(count),0) AS n FROM game_materials WHERE user_id=? AND material_key IN ('star_shard','starup_fragment','freshness')").get(uid).n;
  const pool0 = poolCount();
  db().prepare("UPDATE game_tasks SET progress=3, status='done' WHERE user_id=? AND task_key='collect_3' AND day_key=?").run(uid, today);
  const c1 = await call('POST', '/api/game/task/claim', {task_key: 'collect_3', idem_key: idem()}, tok);
  assert.equal(c1.j.reward.cash, 100, JSON.stringify(c1.j));
  assert.equal(c1.j.reward.materials.random_material, 1, JSON.stringify(c1.j));
  assert.equal(c1.j.reward.exp, 10, JSON.stringify(c1.j));
  assert.equal(db().prepare('SELECT exp FROM game_profiles WHERE user_id=?').get(uid).exp, 10, '领 1 个每日任务 +10 阅历');
  assert.equal(poolCount() - pool0, 1, '随机材料落点 1 个（星光碎片/晋升碎片/新鲜度三选一）');
  const c2 = await call('POST', '/api/game/task/claim', {task_key: 'collect_3', idem_key: idem()}, tok);
  assert.equal(c2.j.error.code, 'ALREADY_CLAIMED');
  const undone = await call('POST', '/api/game/task/claim', {task_key: 'minigame_2', idem_key: idem()}, tok);
  assert.equal(undone.j.error.code, 'TASK_NOT_DONE');
  // minigame_2 置 done 后领：同一奖励形状，阅历累计 20、随机材料累计 2
  db().prepare("UPDATE game_tasks SET progress=2, status='done' WHERE user_id=? AND task_key='minigame_2' AND day_key=?").run(uid, today);
  const c3 = await call('POST', '/api/game/task/claim', {task_key: 'minigame_2', idem_key: idem()}, tok);
  assert.equal(c3.j.reward.cash, 100, JSON.stringify(c3.j));
  assert.equal(c3.j.reward.materials.random_material, 1, JSON.stringify(c3.j));
  assert.equal(c3.j.reward.exp, 10, JSON.stringify(c3.j));
  assert.equal(db().prepare('SELECT exp FROM game_profiles WHERE user_id=?').get(uid).exp, 20, '领 2 个每日任务 +20 阅历');
  assert.equal(poolCount() - pool0, 2, '随机材料累计 2 个');
  // 年卡离线测试曾短暂持卡，当天可能已生成一条 card_daily 行；先清掉，保证本断言测的是“无卡”
  db().prepare("DELETE FROM game_tasks WHERE user_id=? AND task_key='card_daily'").run(uid);
  const noCard = await call('POST', '/api/game/task/claim', {task_key: 'card_daily', idem_key: idem()}, tok);
  assert.equal(noCard.j.error.code, 'TASK_NOT_FOUND');
  const main = await call('POST', '/api/game/task/claim', {task_key: 'unlock_supermarket', idem_key: idem()}, tok);
  assert.equal(main.j.reward.cash, 200, JSON.stringify(main.j));
  assert.equal(main.j.reward.exp, 20, JSON.stringify(main.j));
  assert.equal(main.j.reward.diamond, 20, JSON.stringify(main.j));
  assert.equal(db().prepare('SELECT exp FROM game_profiles WHERE user_id=?').get(uid).exp, 40, '领主线开店任务 +20 阅历');
  assert.equal(db().prepare('SELECT diamond FROM game_profiles WHERE user_id=?').get(uid).diamond, 20, '领主线开店任务 +20 钻石');
  const gLed = db().prepare("SELECT * FROM game_ledger WHERE user_id=? AND reason='growth_task' AND ref_id='unlock_supermarket' ORDER BY id DESC LIMIT 1").get(uid);
  assert.equal(gLed.delta_diamond, 20, JSON.stringify(gLed));
  assert.equal(gLed.delta_cash, 0, '钻石单独立流水，钞票不在这一行');
});

test('商店与买卡买礼包：VB 礼包 6 档（4VB 买 388 钻）；无 VB 被拒、钻石不能付；40VB 档送永久称号「璀璨店长」；4988 已下架；月卡 30VB 续买顺延；年卡 198VB 送随机未拥有伙伴；双卡可同开', async () => {
  const store = await call('GET', '/api/game/store', null, tok);
  assert.equal(store.j.vb_packs.length, 6);
  assert.deepEqual(store.j.vb_packs.map(p => p.price_vb), [4, 7, 10, 20, 30, 40]);
  assert.ok(!store.j.vb_packs.some(p => p.sku === 'pack_4988'), '4,988 档已取消');
  assert.equal(store.j.vb_packs.find(p => p.sku === 'pack_388').contents.diamond, 388);
  assert.equal(store.j.vb_packs.find(p => p.sku === 'pack_3988').contents.diamond, 3988);
  assert.equal(store.j.vb_packs.find(p => p.sku === 'pack_3988').contents.title, '璀璨店长');
  assert.equal(store.j.cards.find(c => c.sku === 'card_monthly').price_vb, 30);
  assert.equal(store.j.cards.find(c => c.sku === 'card_yearly').price_vb, 198);
  // 礼包用新号测（主号前面测试可能已攒 VB，0 VB 断言不稳）
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_pack1', email: 'pack1@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tokP = reg.j.token, uidP = reg.j.user.id;
  const noVb = await call('POST', '/api/game/store/buy', {sku: 'pack_388', idem_key: idem()}, tokP);
  assert.equal(noVb.j.error.code, 'INSUFFICIENT_VB');
  // 钻石不能付礼包：先发 1000 钻石，买礼包仍报 VB 不足
  const g1 = await call('POST', '/api/admin/game/vb-grant', {user_id: uidP, amount: 1000, currency: 'diamond', note: 'test', idem_key: idem()}, adminTok);
  assert.equal(g1.j.balances.diamond, 1000);
  const noVb2 = await call('POST', '/api/game/store/buy', {sku: 'pack_388', idem_key: idem()}, tokP);
  assert.equal(noVb2.j.error.code, 'INSUFFICIENT_VB');
  assert.equal((await call('POST', '/api/game/store/buy', {sku: 'pack_4988', idem_key: idem()}, tokP)).j.error.code, 'BAD_SKU', '4,988 档已下架');
  await call('POST', '/api/admin/game/vb-grant', {user_id: uidP, amount: 100, currency: 'vb', note: 'test', idem_key: idem()}, adminTok);
  const before = await call('GET', '/api/game/state', null, tokP);
  const shardsBefore = (before.j.materials.find(m => m.material_key === 'star_shard') || {count: 0}).count
    + (before.j.materials.find(m => m.material_key === 'starup_fragment') || {count: 0}).count
    + (before.j.materials.find(m => m.material_key === 'freshness') || {count: 0}).count;
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uidP).cash;
  const buy = await call('POST', '/api/game/store/buy', {sku: 'pack_388', idem_key: idem()}, tokP);
  assert.equal(buy.j.balances.vb, 96, JSON.stringify(buy.j));
  assert.equal(buy.j.balances.diamond, 1388, JSON.stringify(buy.j));
  assert.equal(buy.j.balances.cash, cashBefore + 8000, JSON.stringify(buy.j));
  const led = db().prepare("SELECT * FROM game_ledger WHERE user_id=? AND reason='store_buy' AND ref_id='pack_388' ORDER BY id DESC LIMIT 1").get(uidP);
  assert.equal(led.delta_vb, -4, JSON.stringify(led));
  assert.equal(led.delta_diamond, 388, JSON.stringify(led));
  assert.equal(led.delta_cash, 8000, JSON.stringify(led));
  const after = await call('GET', '/api/game/state', null, tokP);
  const tickets = (after.j.materials.find(m => m.material_key === 'lottery_ticket') || {count: 0}).count;
  assert.ok(tickets >= 3, JSON.stringify(after.j.materials));
  const shardsAfter = (after.j.materials.find(m => m.material_key === 'star_shard') || {count: 0}).count
    + (after.j.materials.find(m => m.material_key === 'starup_fragment') || {count: 0}).count
    + (after.j.materials.find(m => m.material_key === 'freshness') || {count: 0}).count;
  assert.equal(shardsAfter - shardsBefore, 5);
  // 40VB 档：扣 40VB、得 3,988 钻 + 200,000 钞票 + 永久称号「璀璨店长」（无 game_titles 到期行）
  const st40 = await call('GET', '/api/game/state', null, tokP);
  const tick2 = (st40.j.materials.find(m => m.material_key === 'lottery_ticket') || {count: 0}).count;
  const star2 = (st40.j.materials.find(m => m.material_key === 'star_shard') || {count: 0}).count;
  const fresh2 = (st40.j.materials.find(m => m.material_key === 'freshness') || {count: 0}).count;
  const cash2 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uidP).cash;
  const buy40 = await call('POST', '/api/game/store/buy', {sku: 'pack_3988', idem_key: idem()}, tokP);
  assert.equal(buy40.j.balances.vb, 56, JSON.stringify(buy40.j));
  assert.equal(buy40.j.balances.diamond, 5376, JSON.stringify(buy40.j));
  assert.equal(buy40.j.balances.cash, cash2 + 200000, JSON.stringify(buy40.j));
  const after40 = await call('GET', '/api/game/state', null, tokP);
  assert.ok(after40.j.materials.some(m => m.material_key === 'title:璀璨店长'), '40VB 档送称号');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_titles WHERE user_id=? AND title='璀璨店长'").get(uidP).n, 0, '称号永久，无到期行');
  assert.equal((after40.j.materials.find(m => m.material_key === 'lottery_ticket') || {count: 0}).count - tick2, 35);
  assert.equal((after40.j.materials.find(m => m.material_key === 'star_shard') || {count: 0}).count - star2, 45);
  assert.equal((after40.j.materials.find(m => m.material_key === 'freshness') || {count: 0}).count - fresh2, 40);
  const g2 = await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 500, currency: 'vb', note: 'test', idem_key: idem()}, adminTok);
  assert.equal(g2.j.balances.vb, 500);
  const m1 = await call('POST', '/api/game/store/buy', {sku: 'card_monthly', idem_key: idem()}, tok);
  assert.equal(m1.j.balances.vb, 470);
  assert.ok(m1.j.cards.monthly_expires_at > Date.now() + 29 * 24 * H);
  assert.equal(m1.j.cards.yearly_expires_at, null);
  assert.equal(m1.j.gift_staff, null);
  const exp1 = m1.j.cards.monthly_expires_at;
  await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 30, currency: 'vb', note: 'test', idem_key: idem()}, adminTok);
  const m2 = await call('POST', '/api/game/store/buy', {sku: 'card_monthly', idem_key: idem()}, tok);
  assert.ok(m2.j.cards.monthly_expires_at - exp1 > 29 * 24 * H, '续买顺延');
  // 年卡：买前记下已拥有伙伴，赠礼必须是未拥有的
  const ownedBefore = new Set(db().prepare('SELECT staff_key FROM game_staff WHERE user_id=?').all(uid).map(r => r.staff_key));
  await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 198, currency: 'vb', note: 'test', idem_key: idem()}, adminTok);
  const y1 = await call('POST', '/api/game/store/buy', {sku: 'card_yearly', idem_key: idem()}, tok);
  assert.equal(y1.j.balances.vb, 470, JSON.stringify(y1.j));
  assert.ok(y1.j.cards.yearly_expires_at > y1.j.cards.monthly_expires_at, '年卡 365 天比月卡久');
  assert.ok(y1.j.gift_staff && !ownedBefore.has(y1.j.gift_staff.staff_key), '年卡赠随机未拥有伙伴');
  assert.ok(y1.j.gift_staff.tier_name, JSON.stringify(y1.j.gift_staff));
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_staff WHERE user_id=? AND staff_key=?').get(uid, y1.j.gift_staff.staff_key).n, 1, '赠礼已入库');
  const st2 = await call('GET', '/api/game/state', null, tok);
  assert.ok(st2.j.materials.some(m => m.material_key === 'title:时尚大亨'), '年卡称号已发');
  // 双卡并行：年卡生效中买月卡不再拦截，且月卡仍在
  const m3 = await call('POST', '/api/game/store/buy', {sku: 'card_monthly', idem_key: idem()}, tok);
  assert.equal(m3.j.balances.vb, 440, JSON.stringify(m3.j));
  assert.ok(m3.j.cards.monthly_expires_at > m2.j.cards.monthly_expires_at, '月卡续买顺延');
  assert.ok(m3.j.cards.yearly_expires_at > Date.now(), '年卡仍在');
  // 年卡续买：再赠一名未拥有伙伴（每次购买年卡都赠）
  await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 198, currency: 'vb', note: 'test', idem_key: idem()}, adminTok);
  const yExp1 = y1.j.cards.yearly_expires_at;
  const ownedBefore2 = new Set(db().prepare('SELECT staff_key FROM game_staff WHERE user_id=?').all(uid).map(r => r.staff_key));
  const y2 = await call('POST', '/api/game/store/buy', {sku: 'card_yearly', idem_key: idem()}, tok);
  assert.equal(y2.j.balances.vb, 440, JSON.stringify(y2.j));
  assert.ok(y2.j.cards.yearly_expires_at - yExp1 > 364 * 24 * H, '年卡续买顺延');
  assert.ok(y2.j.gift_staff && !ownedBefore2.has(y2.j.gift_staff.staff_key), '续买年卡再赠一名');
});

test('卡每日领取：双卡两份都领，各按对照表发不翻倍：11000 钞票 + 3 券 + 8 随机材料 + 2 碎片；再领已领取', async () => {
  await call('GET', '/api/game/profile', null, tok);
  const c = await call('POST', '/api/game/task/claim', {task_key: 'card_daily', idem_key: idem()}, tok);
  assert.equal(c.j.reward.cash, 11000, JSON.stringify(c.j));
  assert.equal(c.j.reward.materials.lottery_ticket, 3, JSON.stringify(c.j));
  assert.equal(c.j.reward.materials.random_material, 8, JSON.stringify(c.j));
  assert.equal(c.j.reward.materials.star_shard, 2, JSON.stringify(c.j));
  const c2 = await call('POST', '/api/game/task/claim', {task_key: 'card_daily', idem_key: idem()}, tok);
  assert.equal(c2.j.error.code, 'ALREADY_CLAIMED');
});

test('vb-grant：玩家调 403；无 token 401；金额/币种/用户校验；发钻石 50；审计有记录', async () => {
  assert.equal((await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 10, idem_key: idem()}, tok)).s, 403);
  assert.equal((await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 10, idem_key: idem()})).s, 401);
  assert.equal((await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 0, idem_key: idem()}, adminTok)).j.error.code, 'BAD_AMOUNT');
  assert.equal((await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 100001, idem_key: idem()}, adminTok)).j.error.code, 'BAD_AMOUNT');
  assert.equal((await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 10, currency: 'cash', idem_key: idem()}, adminTok)).j.error.code, 'BAD_CURRENCY');
  assert.equal((await call('POST', '/api/admin/game/vb-grant', {user_id: 999999, amount: 10, idem_key: idem()}, adminTok)).j.error.code, 'USER_NOT_FOUND');
  const g = await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 50, currency: 'diamond', note: 'test', idem_key: idem()}, adminTok);
  assert.equal(g.j.balances.diamond, 70, JSON.stringify(g.j));
  const audit = db().prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='admin.game.grant'").get();
  assert.ok(audit.n >= 1);
});

test('铁律（RB-20 新口径）：正向 VB 只来自官方发放；正向钻石只来自官方发放、具名奖励、管理端发物/补偿与 VB 礼包；最终余额 VB 440、钻石 70', async () => {
  // §E10 三条钻石来源：官方发放（diamond_grant_official）+ 具名奖励（growth_task/leaderboard_round/checkin/bright_star_like，
  // 领奖口 admin_mail_reward 也算具名来源）+ VB 礼包里的钻石（store_buy，服务端定额）；管理端发物/补偿（admin_grant_items/compensation）
  // 同属官方渠道。VB 正向只许 vb_grant_official。笼统的 reward、玩家自选增量一律不许。
  const bad = db().prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE (delta_vb > 0 AND reason <> 'vb_grant_official') OR (delta_diamond > 0 AND reason NOT IN ('diamond_grant_official','store_buy','leaderboard_round','growth_task','checkin','bright_star_like','admin_mail_reward','compensation','admin_grant_items'))").get();
  assert.equal(bad.n, 0);
  const p = db().prepare('SELECT vb, diamond FROM game_profiles WHERE user_id=?').get(uid);
  assert.equal(p.vb, 440, JSON.stringify(p));
  assert.equal(p.diamond, 70, JSON.stringify(p));
});

test('纪录：cook 最好 2070 分二星；对局数与伙伴数对得上；累计钞票（结算 V1 二星双倍，按当时快餐店时薪算）', async () => {
  const r = await call('GET', '/api/game/records', null, tok);
  const cook = r.j.best.find(b => b.game_key === 'cook');
  assert.equal(cook.score, 2070); assert.equal(cook.stars, 2);
  assert.ok(r.j.totals.games_played >= 1);
  assert.ok(r.j.totals.staff_count >= 4, JSON.stringify(r.j.totals));
  // 2★结算 = 对局当时的 fin.j.cash_earned（小游戏测试里记下）；中间商店/买卡测试改了店/人才状态，
  // 事后按实时 eps 反推会算错（实测会多出年卡赠礼升星的影响），以对局当时为准
  assert.equal(r.j.totals.cash_earned_total, minigameCash2Star, JSON.stringify(r.j.totals));
});

test('店铺升级：100 级升 101 级，费用 = 线性费 100 × 10,000 × 系数（快餐 1.00）= 1,000,000（2.5 拓展：先把拓展等级置 2，上限 150，否则 100 级已超 50 上限、升级会被 SHOP_EXPAND_REQUIRED 拦住）', async () => {
  db().prepare('UPDATE game_shops SET level=100, expand_level=2 WHERE user_id=? AND shop_key=?').run(uid, 'fastfood');
  db().prepare('UPDATE game_profiles SET cash=50000000 WHERE user_id=?').run(uid);
  const st = await call('GET', '/api/game/state', null, tok);
  const perMin = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec * 60;
  const expectedCost = Math.ceil(100 * 10000 * Math.pow(30 / 30, 0.45)); // 快餐系数 1.00 → 100 万（旧式按每分钟收益 × 20 分钟约 846 万，作废）
  const r = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(r.j.level, 101, JSON.stringify(r.j));
  assert.ok(Math.abs((50000000 - r.j.cash) - expectedCost) <= 1, `费用 ${50000000 - r.j.cash} vs 预期 ${expectedCost}`);
  // 31 级以上无上限：再升一级也应成功
  db().prepare('UPDATE game_profiles SET cash=50000000 WHERE user_id=?').run(uid);
  const r2 = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(r2.j.level, 102, JSON.stringify(r2.j));
  // 恢复：拓展等级归 0（后续测试按拓展 0 级算 eps/工资；等级保持 102，与改动前遗留状态一致）
  db().prepare('UPDATE game_shops SET expand_level=0 WHERE user_id=? AND shop_key=?').run(uid, 'fastfood');
});

test('年卡离线+20%是结算外乘系数：不进eps、不进升级定价、不占+300%池', async () => {
  const savedLevel = db().prepare('SELECT level FROM game_shops WHERE user_id=? AND shop_key=?').get(uid, 'fastfood').level;
  const savedItem = db().prepare('SELECT level FROM game_shop_items WHERE user_id=? AND shop_key=? AND item_key=?').get(uid, 'fastfood', 'item_1')?.level || 0;
  const savedStar = db().prepare('SELECT star FROM game_staff WHERE user_id=? AND staff_key=?').get(uid, 'linxiaoman').star;
  // 快餐店 3 级 + 设备 3 级 (+20%) + 林小满 5 星委任 8.5% + 打理 4.25% + 苏棠委任 2% + 商场 Lv.1 1%：加成池 0.3575，
  // 人才项 = 人才总能力/1000（从 state() 的 total_ability 实时取，抽奖随机性不硬编码）；eps = (36.3 + 人才项)/60 × 1.3575
  db().prepare('UPDATE game_shops SET level=3 WHERE user_id=? AND shop_key=?').run(uid, 'fastfood');
  db().prepare('INSERT INTO game_shop_items(user_id,shop_key,item_key,level) VALUES(?,?,?,?) ON CONFLICT(user_id,shop_key,item_key) DO UPDATE SET level=excluded.level').run(uid, 'fastfood', 'item_1', 3);
  db().prepare('UPDATE game_staff SET star=5 WHERE user_id=? AND staff_key=?').run(uid, 'linxiaoman');
  const now = Date.now();
  db().prepare('UPDATE game_profiles SET monthly_expires_at=NULL, yearly_expires_at=?, last_seen_at=? WHERE user_id=?').run(now + 300 * 24 * H, now - 10 * H, uid);
  // eps 不含离线 +20%（若 +20% 在池子里会是 eps × 1.2）
  const st = await call('GET', '/api/game/state', null, tok);
  const eps = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  const expectedEps = (30 * 1.1 * 1.1 + st.j.total_ability / 1000) / 60 * 1.3575;
  assert.ok(Math.abs(eps - expectedEps) < 1e-9, `eps ${eps} vs 预期 ${expectedEps}`);
  // 离线 10h：快餐店 per_shop = floor(36000 × eps × 1.2)
  // 自动入账：上面那次 state() 已把 10h 窗口结了（gameAuth 结算），再拨一次 last_seen_at 才能重新测这 10h
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(now - 10 * H, uid);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.j.offline.per_shop.find(s => s.shop_key === 'fastfood').cash, Math.floor(36000 * eps * 1.2), JSON.stringify(r.j.offline));
  // 升级定价不含离线 +20%：3 级升 4 级费用 = 线性费 3 × 10,000 × 1.00 = 30000（旧式 ceil(49.2773 × 10.3) = 508 作废）
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(up.j.level, 4, JSON.stringify(up.j));
  assert.equal(cashBefore - up.j.cash, 30000, JSON.stringify(up.j));
  // 恢复
  db().prepare('UPDATE game_shops SET level=? WHERE user_id=? AND shop_key=?').run(savedLevel, uid, 'fastfood');
  db().prepare('UPDATE game_shop_items SET level=? WHERE user_id=? AND shop_key=? AND item_key=?').run(savedItem, uid, 'fastfood', 'item_1');
  db().prepare('UPDATE game_staff SET star=? WHERE user_id=? AND staff_key=?').run(savedStar, uid, 'linxiaoman');
  db().prepare('UPDATE game_profiles SET yearly_expires_at=NULL WHERE user_id=?').run(uid);
});

test('每日宝箱：5 个每日任务全清后生成宝箱，走 task/claim 领随机材料；年卡有效期内 ×2', async () => {
  const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Shanghai'});
  // 无卡：先清掉商店测试留下的卡过期时刻
  db().prepare('UPDATE game_profiles SET monthly_expires_at=NULL, yearly_expires_at=NULL WHERE user_id=?').run(uid);
  // 把当日 5 个每日任务都置 done（collect_3 已是 claimed，也算完成）
  for (const k of ['collect_3', 'minigame_2', 'upgrade_1', 'assign_1', 'event_1']) {
    db().prepare("UPDATE game_tasks SET progress=99, status='done' WHERE user_id=? AND task_key=? AND day_key=? AND status<>'claimed'").run(uid, k, today);
  }
  await call('GET', '/api/game/profile', null, tok);
  const row = db().prepare("SELECT * FROM game_tasks WHERE user_id=? AND task_key='daily_chest' AND day_key=?").get(uid, today);
  assert.ok(row && row.status === 'done', JSON.stringify(row));
  const mats = () => db().prepare('SELECT COALESCE(SUM(count),0) AS n FROM game_materials WHERE user_id=? AND material_key IN (?,?,?)').get(uid, 'star_shard', 'starup_fragment', 'freshness').n;
  const before = mats();
  const c1 = await call('POST', '/api/game/task/claim', {task_key: 'daily_chest', idem_key: idem()}, tok);
  assert.equal(c1.j.reward.materials.random_material, 5, JSON.stringify(c1.j));
  assert.equal(mats() - before, 5);
  const c1b = await call('POST', '/api/game/task/claim', {task_key: 'daily_chest', idem_key: idem()}, tok);
  assert.equal(c1b.j.error.code, 'ALREADY_CLAIMED');
  // 年卡有效期内 ×2：删掉已领的宝箱行，profile 重新生成，再领得 10 件
  db().prepare('UPDATE game_profiles SET yearly_expires_at=? WHERE user_id=?').run(Date.now() + 300 * 24 * H, uid);
  db().prepare("DELETE FROM game_tasks WHERE user_id=? AND task_key='daily_chest' AND day_key=?").run(uid, today);
  await call('GET', '/api/game/profile', null, tok);
  const before2 = mats();
  const c2 = await call('POST', '/api/game/task/claim', {task_key: 'daily_chest', idem_key: idem()}, tok);
  assert.equal(c2.j.reward.materials.random_material, 10, JSON.stringify(c2.j));
  assert.equal(mats() - before2, 10);
  db().prepare('UPDATE game_profiles SET yearly_expires_at=NULL WHERE user_id=?').run(uid);
});

test('年卡赠礼集齐转碎片：20 名全拥有时买年卡，gift_staff 为空、gift_star_shards 30（另加购买即得 10 碎片）', async () => {
  // 先补齐全部 20 名伙伴
  const owned = new Set(db().prepare('SELECT staff_key FROM game_staff WHERE user_id=?').all(uid).map(r => r.staff_key));
  const allKeys = ['linxiaoman', 'sutang', 'guwanqing', 'shenxingye', 'lutiantian', 'baizhi', 'qiaoyinuo', 'chenmo', 'tangxiaotang', 'ailin', 'jiangchaosheng', 'miduoduo', 'qinguanlan', 'xuman', 'yeqinghe', 'shenmanqing', 'chengyu', 'hexiaoyu', 'zhaoyanzhou', 'hanyian'];
  for (const k of allKeys) {
    if (!owned.has(k)) db().prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,?,?,?,?)').run(uid, k, 1, null, Date.now(), 'card_gift');
  }
  const shardsBefore = (db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='star_shard'").get(uid) || {count: 0}).count;
  await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 198, currency: 'vb', note: 'test', idem_key: idem()}, adminTok);
  const vbBefore = db().prepare('SELECT vb FROM game_profiles WHERE user_id=?').get(uid).vb;
  const y = await call('POST', '/api/game/store/buy', {sku: 'card_yearly', idem_key: idem()}, tok);
  assert.equal(y.j.gift_staff, null, JSON.stringify(y.j));
  assert.equal(y.j.gift_star_shards, 30, JSON.stringify(y.j));
  assert.equal(y.j.balances.vb, vbBefore - 198, JSON.stringify(y.j));
  const shardsAfter = (db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='star_shard'").get(uid) || {count: 0}).count;
  assert.equal(shardsAfter - shardsBefore, 40, '即得 10 + 集齐转换 30');
});

test('盲盒开盒前置：玩具店未解锁返 SHOP_LOCKED；解锁后无效系列/非玩具店被拒；钞票不足被拒', async () => {
  // 此时主角 3 级，玩具店（15 级）未解锁
  const locked = await call('POST', '/api/game/shop/open-blindbox', {shop_key: 'toy', series: 'starwish', idem_key: idem()}, tok);
  assert.equal(locked.j.error.code, 'SHOP_LOCKED', JSON.stringify(locked.j));
  // 解锁玩具店（先升到 15 级、钞票拨足，玩具店 8000 钞票）
  db().prepare('UPDATE game_profiles SET level=15, cash=100000 WHERE user_id=?').run(uid);
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'toy', idem_key: idem()}, tok);
  assert.equal(un.j.unlocked, 'toy', JSON.stringify(un.j));
  // 沈星野已在前面的集齐测试里补齐，所以 staff_unlocked 为空是正常的；只要开店后他已在编即可
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_staff WHERE user_id=? AND staff_key=?').get(uid, 'shenxingye').n, 1);
  const badSeries = await call('POST', '/api/game/shop/open-blindbox', {shop_key: 'toy', series: 'nope', idem_key: idem()}, tok);
  assert.equal(badSeries.j.error.code, 'BAD_SERIES', JSON.stringify(badSeries.j));
  const badShop = await call('POST', '/api/game/shop/open-blindbox', {shop_key: 'fastfood', series: 'starwish', idem_key: idem()}, tok);
  assert.equal(badShop.j.error.code, 'BAD_SHOP', JSON.stringify(badShop.j));
  db().prepare('UPDATE game_profiles SET cash=100 WHERE user_id=?').run(uid);
  const poor = await call('POST', '/api/game/shop/open-blindbox', {shop_key: 'toy', series: 'starwish', idem_key: idem()}, tok);
  assert.equal(poor.j.error.code, 'INSUFFICIENT_CASH', JSON.stringify(poor.j));
  db().prepare('UPDATE game_profiles SET cash=100000 WHERE user_id=?').run(uid);
});

test('盲盒开盒：星愿盒扣 2000 得新奖品；同 idem_key 重放不重复扣；state() 返已拥有奖品；store() 返系列清单', async () => {
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const key = idem();
  const r = await call('POST', '/api/game/shop/open-blindbox', {shop_key: 'toy', series: 'starwish', idem_key: key}, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const starwishKeys = ['starwish_keychain', 'starwish_bottle', 'starwish_bear'];
  const mythicKeys = ['mythic_gold_teddy', 'mythic_silver_bunny', 'mythic_rainbow_unicorn', 'mythic_blackgold_robot'];
  assert.ok(starwishKeys.includes(r.j.item_key) || mythicKeys.includes(r.j.item_key), JSON.stringify(r.j));
  assert.equal(r.j.item, r.j.item_key);
  assert.equal(r.j.series, starwishKeys.includes(r.j.item_key) ? 'starwish' : null, JSON.stringify(r.j));
  assert.ok(['common', 'rare', 'mythic'].includes(r.j.rarity), JSON.stringify(r.j));
  assert.equal(r.j.is_duplicate, false, JSON.stringify(r.j));
  assert.equal(r.j.shards_gained, 0, JSON.stringify(r.j));
  assert.equal(r.j.cash, cashBefore - 2000, JSON.stringify(r.j));
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_blindbox_items WHERE user_id=? AND item_key=?').get(uid, r.j.item_key).n, 1);
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason=? AND ref_id=? AND idem_key=?').get(uid, 'blindbox', 'starwish', key).n, 1);
  const replay = await call('POST', '/api/game/shop/open-blindbox', {shop_key: 'toy', series: 'starwish', idem_key: key}, tok);
  assert.equal(replay.j.idempotent, true, JSON.stringify(replay.j));
  assert.equal(replay.j.item_key, r.j.item_key, JSON.stringify(replay.j));
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash, cashBefore - 2000);
  const st = await call('GET', '/api/game/state', null, tok);
  assert.ok(st.j.blindbox_items.some(x => x.item_key === r.j.item_key), JSON.stringify(st.j.blindbox_items));
  const store = await call('GET', '/api/game/store', null, tok);
  assert.equal(store.j.blindbox.series.length, 8, JSON.stringify(store.j.blindbox));
  assert.equal(store.j.blindbox.series.find(s => s.series_key === 'starwish').price_cash, 2000);
  assert.equal(store.j.blindbox.series.find(s => s.series_key === 'starwish').prizes.length, 3);
  assert.equal(store.j.blindbox.mythic.length, 4);
  assert.equal(store.j.blindbox.rates.common, 0.9);
});

test('盲盒开盒：重复奖品转星光碎片 ×5，不重复记拥有', async () => {
  // 先把星愿盒可能出的 7 件（系列 3 + 神秘 4）全部记为已拥有，再开星愿盒必定重复
  const all = ['starwish_keychain', 'starwish_bottle', 'starwish_bear', 'mythic_gold_teddy', 'mythic_silver_bunny', 'mythic_rainbow_unicorn', 'mythic_blackgold_robot'];
  for (const k of all) db().prepare('INSERT OR IGNORE INTO game_blindbox_items(user_id,item_key,obtained_at) VALUES(?,?,?)').run(uid, k, Date.now());
  const shardsBefore = (db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='star_shard'").get(uid) || {count: 0}).count;
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const r = await call('POST', '/api/game/shop/open-blindbox', {shop_key: 'toy', series: 'starwish', idem_key: idem()}, tok);
  assert.equal(r.j.is_duplicate, true, JSON.stringify(r.j));
  assert.equal(r.j.shards_gained, 5, JSON.stringify(r.j));
  assert.equal(r.j.cash, cashBefore - 2000, JSON.stringify(r.j));
  const shardsAfter = (db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='star_shard'").get(uid) || {count: 0}).count;
  assert.equal(shardsAfter - shardsBefore, 5);
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_blindbox_items WHERE user_id=? AND item_key=?').get(uid, r.j.item_key).n, 1, '重复不重复记拥有');
});

// ---- V1.4 新增 ----
test('V1.4 分段费率：99→100 级 ×1.10、100→101 级 ×1.05、500→501 级 ×1.02', async () => {
  const savedLevel = db().prepare('SELECT level FROM game_shops WHERE user_id=? AND shop_key=?').get(uid, 'fastfood').level;
  // 隔离派工加成：委派/打理加成受 capRate/base 封顶（base ×3 后封顶更紧，99→100 级 bonus 微降会打歪比值）；
  // 测比值先撤掉全部派工（不只林小满，苏棠派驻超市也委派全店），完事恢复
  const savedAssigns = db().prepare('SELECT staff_key, assigned_shop_key FROM game_staff WHERE user_id=? AND assigned_shop_key IS NOT NULL').all(uid);
  db().prepare('UPDATE game_staff SET assigned_shop_key=NULL WHERE user_id=?').run(uid);
  const epsAt = async lv => {
    db().prepare('UPDATE game_shops SET level=? WHERE user_id=? AND shop_key=?').run(lv, uid, 'fastfood');
    const st = await call('GET', '/api/game/state', null, tok);
    return st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  };
  try {
    const e99 = await epsAt(99), e100 = await epsAt(100), e101 = await epsAt(101);
    // 人才项是与等级无关的常数（人才总能力/1000），比值 = (底数(L+1)+常数)/(底数(L)+常数)，比名义段率低 <1e-5；
    // 容差 1e-4 仍能钉死段率（错一段差 0.01 以上），不按 1e-9 死抠
    assert.ok(Math.abs(e100 / e99 - 1.10) < 1e-4, `99→100 倍率 ${e100 / e99}`);
    assert.ok(Math.abs(e101 / e100 - 1.05) < 1e-4, `100→101 倍率 ${e101 / e100}`);
    const e500 = await epsAt(500), e501 = await epsAt(501);
    assert.ok(Math.abs(e501 / e500 - 1.02) < 1e-4, `500→501 倍率 ${e501 / e500}`);
  } finally {
    db().prepare('UPDATE game_shops SET level=? WHERE user_id=? AND shop_key=?').run(savedLevel, uid, 'fastfood');
    for (const r of savedAssigns) db().prepare('UPDATE game_staff SET assigned_shop_key=? WHERE user_id=? AND staff_key=?').run(r.assigned_shop_key, uid, r.staff_key);
  }
});

test('V1.4 进货：快餐店 BAD_SHOP；超市三星补 4 箱到满；满了 STOCK_FULL；次数用完 RESTOCK_NONE_LEFT；空货架不产钱', async () => {
  const cashSaved = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  db().prepare('UPDATE game_profiles SET cash=1000000 WHERE user_id=?').run(uid);
  const bad = await call('POST', '/api/game/shop/restock', {shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(bad.j.error.code, 'BAD_SHOP');
  // 真实经营 V2：补货只限生鲜超市，美妆精品店也不行（不再是框架店）
  const badBeauty = await call('POST', '/api/game/shop/restock', {shop_key: 'beauty', idem_key: idem()}, tok);
  assert.equal(badBeauty.j.error.code, 'BAD_SHOP');
  const st0 = await call('GET', '/api/game/state', null, tok);
  const epsSuper = st0.j.shops.find(s => s.shop_key === 'supermarket').eps_per_sec;
  const perMin = epsSuper * 60;
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(uid, 'supermarket');
  const rs = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(rs.s, 200, JSON.stringify(rs.j));
  assert.ok(rs.j.session_id); assert.equal(rs.j.boxes_max, 4); assert.equal(rs.j.restock_left, 9);
  const noRestock = await call('POST', '/api/game/minigame/start', {game_key: 'stock', shop_key: 'supermarket', purpose: 'restock', idem_key: idem()}, tok);
  assert.equal(noRestock.j.error.code, 'BAD_PARAM');
  // 三星：done 30 / 0 错 / 连击 0 = 3000 分；4 箱补 10 小时到满（2h→12h）
  const fin = await call('POST', '/api/game/minigame/finish', {session_id: rs.j.session_id, ops_summary: {done: 30, errors: 0, max_combo: 0}, score_claim: 3000, idem_key: idem()}, tok);
  assert.equal(fin.j.stars, 3, JSON.stringify(fin.j));
  assert.equal(fin.j.boxes_received, 4, JSON.stringify(fin.j));
  // 进货上架小游戏产新鲜度（结算 V1）：仅生鲜/美妆三星 ×2（旧“每局 ×2、三星 ×4”作废）
  assert.equal(fin.j.freshness_gained, 2, JSON.stringify(fin.j));
  assert.equal(fin.j.exp_gained, 20, '三星阅历 20 ' + JSON.stringify(fin.j));
  assert.equal(fin.j.stock_hours, 12, JSON.stringify(fin.j));
  assert.equal(fin.j.restock_cost, Math.ceil(perMin * 720 * 0.6 * (10 / 12)), JSON.stringify(fin.j));
  const full = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(full.j.error.code, 'STOCK_FULL');
  // 次数用完
  const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Shanghai'});
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(uid, 'supermarket');
  db().prepare('UPDATE game_profiles SET restock_left=0, restock_day=? WHERE user_id=?').run(today, uid);
  const none = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(none.j.error.code, 'RESTOCK_NONE_LEFT');
  db().prepare('UPDATE game_profiles SET restock_left=10, restock_day=? WHERE user_id=?').run(today, uid);
  // 空货架：1 小时不产钱；补满 12h 后 1 小时产 floor(eps×3600×1.2)（年卡仍有效；自动入账：拨 last_seen_at 1h、走 profile() 结算看 per_shop，不再读气泡）
  db().prepare('UPDATE game_shop_stock SET stock_hours=0 WHERE user_id=? AND shop_key=?').run(uid, 'supermarket');
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - H, uid);
  const pEmpty = await call('GET', '/api/game/profile', null, tok);
  assert.equal(pEmpty.j.offline.per_shop.find(s => s.shop_key === 'supermarket').cash, 0, JSON.stringify(pEmpty.j.offline));
  db().prepare('UPDATE game_shop_stock SET stock_hours=12 WHERE user_id=? AND shop_key=?').run(uid, 'supermarket');
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - H, uid);
  const pFull = await call('GET', '/api/game/profile', null, tok);
  assert.ok(Math.abs(pFull.j.offline.per_shop.find(s => s.shop_key === 'supermarket').cash - Math.floor(epsSuper * 3600 * 1.2)) <= 1, JSON.stringify(pFull.j.offline));
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(cashSaved, uid);
});

test('V1.4 每日结算：昨天收入 100 万 → 租金 5 万 + 工资 2.4 万 + 税 9.26 万，现金 50 万 → 333400；派驻等级 +1', async () => {
  const saved = db().prepare('SELECT cash, created_at FROM game_profiles WHERE user_id=?').get(uid);
  const savedAssign = db().prepare("SELECT staff_key, assigned_at FROM game_staff WHERE user_id=? AND assigned_shop_key IS NOT NULL").all(uid);
  db().prepare('UPDATE game_profiles SET created_at=?, cash=500000 WHERE user_id=?').run(Date.now() - 2 * 24 * H, uid);
  db().prepare('UPDATE game_staff SET assigned_at=? WHERE user_id=? AND assigned_shop_key IS NOT NULL').run(Date.now() - 2 * 24 * H, uid);
  db().prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(uid, 1000000, 0, 0, 0, 'collect', 'fastfood', 'settle-test-' + Date.now(), Date.now() - 24 * H);
  const p = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p.j.settlement_status.status, 'settled');
  assert.equal(p.j.settlement_status.loss_days, 0);
  const s = await call('GET', '/api/game/settlement', null, tok);
  const yday = s.j.settlements[0];
  assert.equal(yday.income, 1000000, JSON.stringify(yday));
  assert.equal(yday.rent, 50000, JSON.stringify(yday));
  assert.equal(yday.wages, 24000, JSON.stringify(yday));
  assert.equal(yday.tax, 92600, JSON.stringify(yday));
  assert.equal(yday.net_profit, 926000, JSON.stringify(yday));
  assert.equal(yday.cash_after, 333400, JSON.stringify(yday));
  assert.equal(yday.status, 'settled');
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.j.staff.find(x => x.staff_key === 'linxiaoman').dispatch_level, 2, JSON.stringify(st.j.staff));
  db().prepare('UPDATE game_profiles SET created_at=?, cash=? WHERE user_id=?').run(saved.created_at, saved.cash, uid);
  for (const r of savedAssign) db().prepare('UPDATE game_staff SET assigned_at=? WHERE user_id=? AND staff_key=?').run(r.assigned_at, uid, r.staff_key);
});

test('V1.4 加速卡：store 列 4 张；收益×2 买一次生效、再买 BOOST_ACTIVE、在线按双倍累积；免税卡当天；立即补货按小时折价；保护卡留待清算', async () => {
  const store = await call('GET', '/api/game/store', null, tok);
  assert.equal(store.j.boosts.length, 4);
  assert.deepEqual(store.j.boosts.map(b => b.sku).sort(), ['boost_income_x2', 'boost_instant_restock', 'boost_protection', 'boost_tax_free']);
  const vbBefore = db().prepare('SELECT vb FROM game_profiles WHERE user_id=?').get(uid).vb;
  await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 500, currency: 'vb', note: 'test', idem_key: idem()}, adminTok);
  const x2 = await call('POST', '/api/game/store/buy', {sku: 'boost_income_x2', idem_key: idem()}, tok);
  assert.equal(x2.s, 200, JSON.stringify(x2.j));
  assert.equal(x2.j.balances.vb, vbBefore + 500 - 20, JSON.stringify(x2.j));
  assert.equal(x2.j.boosts.find(b => b.boost_key === 'income_x2').expires_at > Date.now(), true);
  const again = await call('POST', '/api/game/store/buy', {sku: 'boost_income_x2', idem_key: idem()}, tok);
  assert.equal(again.j.error.code, 'BOOST_ACTIVE');
  // 在线双倍：快餐店 1 小时按 2 倍结算（自动入账：拨 last_seen_at 1h、走 profile() 看 per_shop；×2 只对与加速卡有效期重叠的时段生效，
  // 所以把加速卡创建时间也拨回窗口起点，让整 1h 都在卡期内；DB 拨表到调用之间有几毫秒，留 1 秒余量）
  const st = await call('GET', '/api/game/state', null, tok);
  const epsFF = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  db().prepare("UPDATE game_boosts SET created_at=? WHERE user_id=? AND boost_key='income_x2'").run(Date.now() - H, uid);
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - H, uid);
  const pr = await call('GET', '/api/game/profile', null, tok);
  const gotFF = pr.j.offline.per_shop.find(s => s.shop_key === 'fastfood').cash;
  // 年卡仍有效：离线段 ×1.2 与加速 ×2 叠乘（×2.4）
  assert.ok(gotFF >= Math.floor(epsFF * 2 * 3600 * 1.2) && gotFF <= Math.floor(epsFF * 2 * 3601 * 1.2), `双倍结算 ${gotFF} vs 预期 ${Math.floor(epsFF * 2 * 3600 * 1.2)}`);
  const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Shanghai'});
  const tf = await call('POST', '/api/game/store/buy', {sku: 'boost_tax_free', idem_key: idem()}, tok);
  assert.equal(tf.j.balances.vb, vbBefore + 500 - 20 - 15, JSON.stringify(tf.j));
  assert.equal(tf.j.boosts.find(b => b.boost_key === 'tax_free').data.day_key, today, JSON.stringify(tf.j));
  // 立即补货：超市 2h→12h，补 10 小时按基础价（不占免费次数、不扣次数）
  const st2 = await call('GET', '/api/game/state', null, tok);
  const epsSuper = st2.j.shops.find(s => s.shop_key === 'supermarket').eps_per_sec;
  const leftBefore = st2.j.restock.left;
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(uid, 'supermarket');
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const ir = await call('POST', '/api/game/store/buy', {sku: 'boost_instant_restock', idem_key: idem()}, tok);
  assert.equal(ir.j.balances.vb, vbBefore + 500 - 20 - 15 - 5, JSON.stringify(ir.j));
  assert.equal(ir.j.balances.cash, cashBefore - Math.ceil(epsSuper * 60 * 60 * 10 * 0.6), JSON.stringify(ir.j));
  const st3 = await call('GET', '/api/game/state', null, tok);
  // state() 先结算几毫秒在线销售，货架会扣掉零点零几秒，容差 0.01 小时
  assert.ok(Math.abs(st3.j.shops.find(s => s.shop_key === 'supermarket').stock_hours - 12) < 0.01, JSON.stringify(st3.j.shops));
  assert.equal(st3.j.restock.left, leftBefore, '立即补货不占免费次数');
  const prot = await call('POST', '/api/game/store/buy', {sku: 'boost_protection', idem_key: idem()}, tok);
  assert.equal(prot.j.balances.vb, vbBefore + 500 - 20 - 15 - 5 - 50, JSON.stringify(prot.j));
  assert.equal(prot.j.boosts.find(b => b.boost_key === 'protection').expires_at, null);
});

test('V1.4 清算：4 天连续亏损 → 第 4 天卖掉超市（变现 50% 升级投入）回正，商场等级 −5，状态 liquidated', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user2', email: 'g2@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok2 = reg.j.token, uid2 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok2);
  db().prepare('UPDATE game_profiles SET cash=2000000, level=10 WHERE user_id=?').run(uid2); // 线性费下 11 次快餐升级 66 万 + 10 次超市升级约 71.7 万，原 20 万不够升满
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, tok2);
  assert.equal(un.j.unlocked, 'supermarket');
  for (let i = 0; i < 11; i++) await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok2);
  for (let i = 0; i < 10; i++) await call('POST', '/api/game/shop/upgrade', {shop_key: 'supermarket', target: 'shop', idem_key: idem()}, tok2);
  const asg = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, tok2);
  assert.equal(asg.j.assigned_shop_key, 'fastfood');
  const spentSuper = db().prepare('SELECT total_upgrade_spent FROM game_shops WHERE user_id=? AND shop_key=?').get(uid2, 'supermarket').total_upgrade_spent;
  assert.ok(spentSuper > 1000, `超市累计升级投入 ${spentSuper}`);
  // 总资产（§E3 公式）：state() 直出 total_assets = 钞票余额 + Σ total_upgrade_spent
  const st0 = await call('GET', '/api/game/state', null, tok2);
  const cash0 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid2).cash;
  const spentAll = db().prepare('SELECT COALESCE(SUM(total_upgrade_spent),0) AS s FROM game_shops WHERE user_id=?').get(uid2).s;
  assert.equal(st0.j.total_assets, cash0 + spentAll, `总资产 ${st0.j.total_assets} vs 钞票 ${cash0} + 投入 ${spentAll}`);
  db().prepare('INSERT OR IGNORE INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,5,0,100000,6)').run(uid2);
  db().prepare('UPDATE game_profiles SET created_at=?, cash=100 WHERE user_id=?').run(Date.now() - 10 * 24 * H, uid2);
  db().prepare('UPDATE game_staff SET assigned_at=? WHERE user_id=? AND staff_key=?').run(Date.now() - 4 * 24 * H, uid2, 'linxiaoman');
  for (let k = 1; k <= 4; k++) {
    db().prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(uid2, 1000, 0, 0, 0, 'collect', 'fastfood', 'liq-test-' + Date.now() + '-' + k, Date.now() - k * 24 * H);
  }
  await call('GET', '/api/game/profile', null, tok2);
  const s = await call('GET', '/api/game/settlement', null, tok2);
  const rows = s.j.settlements;
  assert.equal(rows[0].status, 'liquidated', JSON.stringify(rows[0]));
  assert.equal(rows[0].loss_days, 0, JSON.stringify(rows[0]));
  assert.ok(rows[0].cash_after > 0, JSON.stringify(rows[0]));
  assert.equal(rows[0].detail.liquidated[0].shop_key, 'supermarket', JSON.stringify(rows[0].detail));
  assert.equal(rows[0].detail.liquidated[0].sale, spentSuper * 0.5, JSON.stringify(rows[0].detail));
  assert.equal(rows[1].status, 'warn_red', JSON.stringify(rows[1]));
  assert.equal(rows[1].loss_days, 3);
  assert.equal(rows[2].status, 'warn_yellow', JSON.stringify(rows[2]));
  assert.equal(rows[2].loss_days, 2);
  const st = await call('GET', '/api/game/state', null, tok2);
  assert.ok(st.j.shops.some(x => x.shop_key === 'fastfood' && x.level === 12), JSON.stringify(st.j.shops));
  assert.ok(!st.j.shops.some(x => x.shop_key === 'supermarket'), '超市已被清算卖掉');
  assert.equal(db().prepare('SELECT mall_level FROM game_mall WHERE user_id=?').get(uid2).mall_level, 1, '商场等级 5−5=1');
});

test('V1.4 破产保护卡：4 天连续亏损到清算日，保护卡免一次清算、亏损清零、店还在', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user3', email: 'g3@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok3 = reg.j.token, uid3 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok3);
  const asg = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, tok3);
  assert.equal(asg.j.assigned_shop_key, 'fastfood');
  await call('POST', '/api/admin/game/vb-grant', {user_id: uid3, amount: 50, currency: 'vb', note: 'test', idem_key: idem()}, adminTok);
  const buy = await call('POST', '/api/game/store/buy', {sku: 'boost_protection', idem_key: idem()}, tok3);
  assert.equal(buy.j.balances.vb, 0, JSON.stringify(buy.j));
  db().prepare('INSERT OR IGNORE INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,5,0,100000,6)').run(uid3);
  db().prepare('UPDATE game_profiles SET created_at=?, cash=100 WHERE user_id=?').run(Date.now() - 10 * 24 * H, uid3);
  db().prepare('UPDATE game_staff SET assigned_at=? WHERE user_id=? AND staff_key=?').run(Date.now() - 4 * 24 * H, uid3, 'linxiaoman');
  for (let k = 1; k <= 4; k++) {
    db().prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(uid3, 1000, 0, 0, 0, 'collect', 'fastfood', 'prot-test-' + Date.now() + '-' + k, Date.now() - k * 24 * H);
  }
  await call('GET', '/api/game/profile', null, tok3);
  const s = await call('GET', '/api/game/settlement', null, tok3);
  assert.equal(s.j.settlements[0].status, 'protected', JSON.stringify(s.j.settlements[0]));
  assert.equal(s.j.settlements[0].cash_after, 0, JSON.stringify(s.j.settlements[0]));
  assert.equal(s.j.settlements[0].loss_days, 0);
  assert.equal(s.j.settlements[0].detail.protected, true);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_boosts WHERE user_id=? AND boost_key='protection'").get(uid3).n, 0, '保护卡已消耗');
  const st = await call('GET', '/api/game/state', null, tok3);
  assert.ok(st.j.shops.some(x => x.shop_key === 'fastfood'), '快餐店还在，没被清算');
  assert.equal(db().prepare('SELECT mall_level FROM game_mall WHERE user_id=?').get(uid3).mall_level, 5, '没卖店，商场等级不动');
});

// ---- §E8 身份 100 级 ----
test('§E8 扣费升级（C）：读档不升、点到 3 级后赚速门卡住；店拉满后连点到 30 级扣光，称号换装各发一次', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user4', email: 'g4@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok4 = reg.j.token, uid4 = reg.j.user.id;
  const p0 = await call('GET', '/api/game/profile', null, tok4);
  assert.equal(p0.j.level, 1);
  assert.equal(p0.j.identity.next_level, 2);
  assert.equal(p0.j.identity.exp_threshold_next, 48, '下一级单级费用 48（第一种 ×0.8）');
  assert.equal(p0.j.identity.exp_gap, 48);
  assert.equal(p0.j.identity.income_threshold_next, 0.5, '升 2 级赚速门 0.5/秒（表②显示值）');
  assert.equal(p0.j.identity.income_gap, 0, '新号赚速 0.5542/秒过 L2 门（表值 0.5）');
  assert.equal(p0.j.identity.income_per_sec, 0.5542, '新号快餐店 1 级 + 林小满已派驻（委任 1.7% + 打理 0.85%）+ 商场 Lv.1 +1% + 人才总能力 2110/1000（2.3 羁绊 +100）');
  assert.deepEqual(p0.j.identity.next_unlock, {level: 5, text: '生鲜超市 + 自动经营'});
  assert.equal(p0.j.identity.unlock_at_level, '快餐店（初始店）');
  // 赚速门卡住：阅历 59856 够升到 30 级，但新号赚速 0.5542/秒只过 L3 门（0.55），L4 门 0.61 过不去
  // （人才项加入后新号赚速从 0.5178 涨到 0.5542，L3 门已过——锚点变化见报告；2.3 羁绊又 +0.0018）
  db().prepare('UPDATE game_profiles SET exp=59856 WHERE user_id=?').run(uid4);
  const pGate = await call('GET', '/api/game/profile', null, tok4);
  assert.equal(pGate.j.level, 1, '(C) 读档不再自动升');
  assert.equal(pGate.j.exp, 59856, '阅历不动');
  const c1 = await levelUp(tok4);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.level, 2);
  assert.equal(c1.j.exp, 59808, '只扣了 2 级费用 48，剩下 59808 等赚速上来再升');
  const p2 = await call('GET', '/api/game/profile', null, tok4);
  assert.equal(p2.j.level, 2, JSON.stringify(p2.j.identity));
  assert.equal(p2.j.exp, 59808);
  assert.equal(p2.j.identity.next_level, 3);
  assert.equal(p2.j.identity.exp_threshold_next, 48);
  assert.equal(p2.j.identity.exp_gap, 0, '阅历够，卡的是赚速');
  assert.equal(p2.j.identity.income_threshold_next, 0.55, 'L3 门 0.55/秒');
  assert.equal(p2.j.identity.income_gap, 0, '新号赚速 0.5524/秒已过 L3 门 0.55');
  const c2 = await levelUp(tok4);
  assert.equal(c2.s, 200, JSON.stringify(c2.j));
  assert.equal(c2.j.level, 3, 'L3 门已过，升 3 级成功');
  assert.equal(c2.j.exp, 59760, '扣了 3 级费用 48，剩下 59760');
  const p3 = await call('GET', '/api/game/profile', null, tok4);
  assert.equal(p3.j.level, 3, JSON.stringify(p3.j.identity));
  assert.equal(p3.j.exp, 59760);
  assert.equal(p3.j.identity.next_level, 4);
  assert.equal(p3.j.identity.exp_threshold_next, 64);
  assert.equal(p3.j.identity.exp_gap, 0, '阅历够，卡的是赚速');
  assert.equal(p3.j.identity.income_threshold_next, 0.61, 'L4 门 0.61/秒');
  assert.equal(p3.j.identity.income_gap, 0.0558, '还差 0.0558/秒（L4 门 0.61 − 新号赚速 0.5541650833，精确值算，2.3 羁绊）');
  const c3 = await levelUp(tok4);
  assert.equal(c3.s, 400, JSON.stringify(c3.j));
  assert.equal(c3.j.error.code, 'EPS_SHORT', 'L4 门过不去，第四按不升不扣');
  assert.equal(db().prepare('SELECT exp FROM game_profiles WHERE user_id=?').get(uid4).exp, 59760);
  // 快餐店拉到 100 级（赚速约 6264/秒，过 30 级门 43.26）→ 3 级剩的 59760 正好扣完 4–30 级费用（59760），连点到 30 级剩 0，发称号 + 换装
  db().prepare("UPDATE game_shops SET level=100 WHERE user_id=? AND shop_key='fastfood'").run(uid4);
  await levelUpTo(tok4, 30);
  const p30 = await call('GET', '/api/game/profile', null, tok4);
  assert.equal(p30.j.level, 30, JSON.stringify(p30.j.identity));
  assert.equal(p30.j.exp, 0, '30 级费用扣光');
  assert.equal(p30.j.identity.next_level, 31);
  assert.equal(p30.j.identity.exp_threshold_next, 6544);
  assert.equal(p30.j.identity.exp_gap, 6544);
  assert.equal(p30.j.identity.income_threshold_next, 43.26, 'L31 门 43.26/秒（31–34 级继承 30 级行）');
  assert.equal(p30.j.identity.income_gap, 0);
  assert.deepEqual(p30.j.identity.next_unlock, {level: 35, text: '宠物店（3 层首店）+ 艺人进阶'});
  assert.equal(p30.j.identity.unlock_at_level, '宴会系统 + 称号「百货传奇」+ 主角换装第 6 套');
  const title = db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='title:百货传奇'").get(uid4);
  assert.equal(title?.count, 1, '30 级称号发一次');
  const outfit = db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='outfit:6'").get(uid4);
  assert.equal(outfit?.count, 1, '30 级换装第 6 套记一次');
  await call('GET', '/api/game/profile', null, tok4);
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='title:百货传奇'").get(uid4).count, 1, '重复读档不重复发称号');
});

test('§E8 扣费留余 + 赚速门（C）：150 点 2 级扣 48 剩 102；1800 连点到 10 级剩 72（L11 费用 624 不够）', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user5', email: 'g5@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok5 = reg.j.token, uid5 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok5);
  // 先把快餐店拉到 100 级（赚速约 2087/秒），本测试只验扣费数学，不被赚速门卡住
  db().prepare("UPDATE game_shops SET level=100 WHERE user_id=? AND shop_key='fastfood'").run(uid5);
  db().prepare('UPDATE game_profiles SET exp=150 WHERE user_id=?').run(uid5);
  const p1 = await call('GET', '/api/game/profile', null, tok5);
  assert.equal(p1.j.level, 1, '(C) 读档不再自动升');
  assert.equal(p1.j.exp, 150, '阅历不动');
  const c1 = await levelUp(tok5);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.level, 2);
  assert.equal(c1.j.exp, 102, '150 − 2 级费用 48 = 102，多余留到下一级');
  const p1b = await call('GET', '/api/game/profile', null, tok5);
  assert.equal(p1b.j.level, 2, JSON.stringify(p1b.j.identity));
  assert.equal(p1b.j.exp, 102);
  assert.equal(p1b.j.identity.next_level, 3);
  assert.equal(p1b.j.identity.exp_threshold_next, 48);
  assert.equal(p1b.j.identity.exp_gap, 0);
  assert.equal(p1b.j.identity.income_threshold_next, 0.55, 'L3 门 0.55/秒');
  assert.equal(p1b.j.identity.income_gap, 0, '店已拉满，赚速够');
  // total_earned 不在这里断言：店拉到 100 级后两次读档之间几毫秒的离线结算也会进账（测试 3 专门验累计收入）
  // 1800 从 2 级起扣：3–10 级 48+64+96+144+208+288+384+496 = 1728 → 10 级剩 72（11 级费用 624 不够）
  db().prepare('UPDATE game_profiles SET exp=1800 WHERE user_id=?').run(uid5);
  await levelUpTo(tok5, 10);
  const p2 = await call('GET', '/api/game/profile', null, tok5);
  assert.equal(p2.j.level, 10, JSON.stringify(p2.j.identity));
  assert.equal(p2.j.exp, 72, '多余 72 留到 11 级');
  assert.equal(p2.j.identity.next_level, 11);
  assert.equal(p2.j.identity.exp_threshold_next, 624);
  assert.equal(p2.j.identity.exp_gap, 552);
  assert.equal(p2.j.identity.income_threshold_next, 3.54, 'L11 门 3.54/秒');
  assert.equal(p2.j.identity.income_gap, 0);
});

test('§E8 累计收入：收钱 + 小游戏计入，卖店变现不计', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user6', email: 'g6@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok6 = reg.j.token, uid6 = reg.j.user.id;
  const p0 = await call('GET', '/api/game/profile', null, tok6);
  assert.equal(p0.j.total_earned, 0);
  // 自动入账：开局 10 钞票已在现金里（不进累计收入）；拨回 last_seen_at 1h，collect 调用的 gameAuth 结 1h（店铺 1994 + 工厂 7200）
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - H, uid6);
  const c = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: idem()}, tok6);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  const got = c.j.collected_cash;
  assert.equal(got, 9194, '1h 结算 = 店铺 1994 + 工厂 7200');
  const p1 = await call('GET', '/api/game/profile', null, tok6);
  assert.equal(p1.j.total_earned, got, '收钱计入累计收入');
  // 小游戏前锚定 last_seen_at：否则 start/finish 两次调用的 gameAuth 会先结几毫秒收入进 total_earned，累计数就不再精确
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now(), uid6);
  const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, tok6);
  const fin = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done: 30, errors: 0, max_combo: 0}, score_claim: 3000, idem_key: idem()}, tok6);
  assert.equal(fin.j.stars, 3, JSON.stringify(fin.j));
  assert.equal(fin.j.double_reward, true, '当日首次小游戏双倍');
  // 结算 V1：新号快餐店 eps 0.5541650833，小时收入 1994.9943，三星 20% 向上取整 399，双倍 ×2 = 798（旧口径 score/10×2 = 600 作废；羁绊前 eps 0.55243925 时 796）
  assert.equal(fin.j.cash_earned, 798, JSON.stringify(fin.j));
  assert.equal(fin.j.reputation_gained, 10, '三星口碑 +10' + JSON.stringify(fin.j));
  assert.equal(fin.j.random_material_gained, 1, '三星随机材料 ×1' + JSON.stringify(fin.j));
  assert.equal(fin.j.exp_gained, 20, '三星阅历 20' + JSON.stringify(fin.j));
  const p2 = await call('GET', '/api/game/profile', null, tok6);
  assert.equal(p2.j.total_earned, got + 798, '小游戏收入计入累计收入');
  // 开超市（500）升 1 级（13028）再卖掉：变现 6514 钞票进现金，但不计累计收入（超市线性费 Lv.1 = ceil(10000×(54/30)^0.45) = 13028，旧式 ceil(55.458×10.1)=561 作废）
  db().prepare('UPDATE game_profiles SET level=5, cash=100000 WHERE user_id=?').run(uid6);
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, tok6);
  assert.equal(un.j.unlocked, 'supermarket');
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'supermarket', target: 'shop', idem_key: idem()}, tok6);
  assert.equal(up.j.level, 2, JSON.stringify(up.j));
  const sell = await call('POST', '/api/game/shop/sell', {shop_key: 'supermarket', idem_key: idem()}, tok6);
  assert.equal(sell.s, 200, JSON.stringify(sell.j));
  const p3 = await call('GET', '/api/game/profile', null, tok6);
  assert.equal(p3.j.cash, 92986, JSON.stringify(p3.j));
  assert.equal(p3.j.total_earned, got + 798, '卖店变现 6514 不计累计收入');
});

test('§E8 开店门：超市 5 / 服装 10 / 玩具 15 / 甜品 20 / 美妆 25；2 层 15', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user7', email: 'g7@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok7 = reg.j.token, uid7 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok7);
  db().prepare('UPDATE game_profiles SET cash=1000000 WHERE user_id=?').run(uid7);
  const tryUnlock = async (shopKey, level) => {
    db().prepare('UPDATE game_profiles SET level=? WHERE user_id=?').run(level, uid7);
    return call('POST', '/api/game/shop/unlock', {shop_key: shopKey, idem_key: idem()}, tok7);
  };
  assert.equal((await tryUnlock('floor_2', 14)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal((await tryUnlock('floor_2', 15)).j.unlocked, 'floor_2');
  assert.equal((await tryUnlock('supermarket', 4)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal((await tryUnlock('supermarket', 5)).j.unlocked, 'supermarket');
  assert.equal((await tryUnlock('clothing', 9)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal((await tryUnlock('clothing', 10)).j.unlocked, 'clothing');
  assert.equal((await tryUnlock('toy', 14)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal((await tryUnlock('toy', 15)).j.unlocked, 'toy');
  assert.equal((await tryUnlock('dessert', 19)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal((await tryUnlock('dessert', 20)).j.unlocked, 'dessert');
  assert.equal((await tryUnlock('beauty', 24)).j.error.code, 'LEVEL_TOO_LOW');
  assert.equal((await tryUnlock('beauty', 25)).j.unlocked, 'beauty');
  const p = await call('GET', '/api/game/profile', null, tok7);
  // 开店费合计 115500；毫秒级离线窗口可能攒出 1–2 钞票（美妆 8/秒，旧 2.67/秒时取整为 0），留容差
  assert.ok(Math.abs(p.j.cash - (1000000 - 500 - 2000 - 8000 - 25000 - 80000)) <= 5, JSON.stringify(p.j));
});

test('§E8 第 3 派工位：身份 20 级开（10 级只能 2 人）', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user8', email: 'g8@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok8 = reg.j.token, uid8 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok8);
  db().prepare('UPDATE game_profiles SET level=10, cash=100000 WHERE user_id=?').run(uid8);
  const a1 = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, tok8);
  assert.equal(a1.j.assigned_shop_key, 'fastfood');
  for (const k of ['qiaoyinuo', 'chengyu']) {
    db().prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,?,?,?,?)').run(uid8, k, 1, null, Date.now(), 'draw');
  }
  const a2 = await call('POST', '/api/game/staff/assign', {staff_key: 'qiaoyinuo', shop_key: 'fastfood', idem_key: idem()}, tok8);
  assert.equal(a2.j.assigned_shop_key, 'fastfood', '第 2 工位 10 级开');
  const locked = await call('POST', '/api/game/staff/assign', {staff_key: 'chengyu', shop_key: 'fastfood', idem_key: idem()}, tok8);
  assert.equal(locked.j.error.code, 'SLOT_LOCKED');
  db().prepare('UPDATE game_profiles SET level=20 WHERE user_id=?').run(uid8);
  const a3 = await call('POST', '/api/game/staff/assign', {staff_key: 'chengyu', shop_key: 'fastfood', idem_key: idem()}, tok8);
  assert.equal(a3.j.assigned_shop_key, 'fastfood', '第 3 工位 20 级开');
  assert.equal(a3.j.dispatch_level, 0);
});

test('§E8 满级（C）：100 级封顶无下一级，2514336 全段费用点光剩 0，两称号各发一次', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user9', email: 'g9@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok9 = reg.j.token, uid9 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok9);
  // 快餐店拉到 200 级（赚速约 82 万/秒，过 100 级门 43.26），否则赚速门卡在低级升不到满级
  db().prepare("UPDATE game_shops SET level=200 WHERE user_id=? AND shop_key='fastfood'").run(uid9);
  db().prepare('UPDATE game_profiles SET exp=2514336 WHERE user_id=?').run(uid9);
  const p0 = await call('GET', '/api/game/profile', null, tok9);
  assert.equal(p0.j.level, 1, '(C) 读档不再自动升');
  assert.equal(p0.j.exp, 2514336, '阅历不动');
  await levelUpTo(tok9, 100);
  const p = await call('GET', '/api/game/profile', null, tok9);
  assert.equal(p.j.level, 100, JSON.stringify(p.j.identity));
  assert.equal(p.j.exp, 0, '全段费用 2514336 正好扣光');
  assert.equal(p.j.identity.next_level, null);
  assert.equal(p.j.identity.exp_threshold_next, null);
  assert.equal(p.j.identity.income_threshold_next, null);
  assert.equal(p.j.identity.next_unlock, null);
  assert.equal(p.j.identity.unlock_at_level, '游戏厅 + 满级称号「百货传奇·满级」+ 纪念换装');
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='title:百货传奇'").get(uid9).count, 1);
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='title:百货传奇·满级'").get(uid9).count, 1);
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='outfit:6'").get(uid9).count, 1);
  db().prepare('UPDATE game_profiles SET exp=400000 WHERE user_id=?').run(uid9);
  const p2 = await call('GET', '/api/game/profile', null, tok9);
  assert.equal(p2.j.level, 100, '阅历再涨也不超 100 级');
  assert.equal(p2.j.exp, 400000, '满级后阅历无处可扣，原样留着');
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='title:百货传奇·满级'").get(uid9).count, 1, '满级称号不重复发');
  const cm = await levelUp(tok9);
  assert.equal(cm.s, 400, JSON.stringify(cm.j));
  assert.equal(cm.j.error.code, 'LEVEL_MAX', '满级后再点不升');
  // 收尾：快餐店恢复 1 级，别留一个 27 万/秒的赚速去挤后面 §E3 收益榜的前三（A 也是 200 级店，会打平）
  db().prepare("UPDATE game_shops SET level=1 WHERE user_id=? AND shop_key='fastfood'").run(uid9);
});

test('§E8 赚速门全表：identity 回显的 2–100 级门槛与表② 99 行逐行一致', async () => {
  // 表②（契约 §E8 21 行表展开，全表 99 行，2 位小数；主聊 2026-12-03 定梯子口径）：
  // 9 行稀疏梯子（行间继承：6–9 级 1.46、11–14 级 3.54、16–19 级 7.59、21–24 级 15.29、
  // 26–29 级 29.55、31–34 级 43.26）+ 30 级以上恒 43.26；L35+ 绝不按公式。
  const RATE_TABLE = [
    0.5, 0.55, 0.61, 1.46, 1.46, 1.46, 1.46, 1.46,
    3.54, 3.54, 3.54, 3.54, 3.54, 7.59, 7.59, 7.59,
    7.59, 7.59, 15.29, 15.29, 15.29, 15.29, 15.29, 29.55,
    29.55, 29.55, 29.55, 29.55, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26, 43.26,
    43.26, 43.26, 43.26];
  assert.equal(RATE_TABLE.length, 99, '表② 2–100 级共 99 行');
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user16', email: 'g16@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok = reg.j.token, uid = reg.j.user.id;
  const p1 = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p1.j.identity.income_per_sec, 0.5542, '新号赚速 0.5542/秒（林小满已派驻 + 商场 Lv.1 +1% + 人才总能力 2110/1000，2.3 羁绊 +100）');
  assert.equal(p1.j.identity.income_threshold_next, RATE_TABLE[0], 'L2 门 0.5');
  for (let L = 2; L <= 99; L++) {
    db().prepare('UPDATE game_profiles SET level=?, exp=0 WHERE user_id=?').run(L, uid);
    const p = await call('GET', '/api/game/profile', null, tok);
    assert.equal(p.j.level, L, `等级写库 ${L} 级不应变`);
    assert.equal(p.j.identity.next_level, L + 1);
    assert.equal(p.j.identity.income_threshold_next, RATE_TABLE[L - 1], `升 ${L + 1} 级的门应是表②第 ${L + 1} 行 ${RATE_TABLE[L - 1]}`);
  }
});

test('跟修 TEST-002/003：#18 响应补字段（boxes_max 是契约名）；年卡自动进货按实际补进小时收费', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user10', email: 'g10@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok10 = reg.j.token, uid10 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok10);
  db().prepare('UPDATE game_profiles SET level=5, cash=100000 WHERE user_id=?').run(uid10);
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, tok10);
  assert.equal(un.j.unlocked, 'supermarket');
  // TEST-002：#18 开局响应带齐字段
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(uid10, 'supermarket');
  const r = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, tok10);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.shop_key, 'supermarket');
  assert.equal(r.j.stock_hours, 2);
  assert.equal(r.j.boxes_max, 4, '契约名 boxes_max（boxes_per_session 已按主聊要求去掉）');
  assert.equal(r.j.cash, 99500, '100000 - 500 开店');
  assert.equal(r.j.restock_left, 9);
  // TEST-003：年卡自动进货按小时收费（余 2h 补 10h：满价 58.66224×432 ≈ 25342.1 × 10/12 ≈ 21119，不是按 4 箱收满价；
  // 超市每分钟 (54+3.12)×1.027 = 58.66224：人才总能力 3120/1000（林小满 2110 + 开店赠汪晓芸 1010，安琪羁绊 +100），含商场 Lv.1 +1%、林小满委任 +1.7%）
  db().prepare('UPDATE game_profiles SET yearly_expires_at=?, auto_restock_on=1, auto_restock_at=0 WHERE user_id=?').run(Date.now() + 30 * 86400000, uid10);
  const before = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid10).cash;
  const p = await call('GET', '/api/game/profile', null, tok10);
  const stockAfter = db().prepare('SELECT stock_hours FROM game_shop_stock WHERE user_id=? AND shop_key=?').get(uid10, 'supermarket').stock_hours;
  assert.ok(Math.abs(stockAfter - 12) < 0.01, `货架应补满 12h，实际 ${stockAfter}（profile 离线结算会卖掉毫秒级货，须容差）`);
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid10).cash, before - 21119);
  assert.equal(p.j.restock.left, 8, '手动进货 1 次 + 自动进货 1 次');
  const row = db().prepare("SELECT delta_cash FROM game_ledger WHERE user_id=? AND reason='restock' AND ref_id='auto:supermarket'").get(uid10);
  assert.equal(row.delta_cash, -21119);
});

test('跟修 TEST-004：小游戏阅历按星给（1★ 10 / 2★ 15 / 3★ 20 / 0★ 0），进货对局同规则', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user11', email: 'g11@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok11 = reg.j.token;
  const play = async (done, errors, combo, score) => {
    const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, tok11);
    assert.equal(st.s, 200, JSON.stringify(st.j));
    const fin = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done, errors, max_combo: combo}, score_claim: score, idem_key: idem()}, tok11);
    assert.equal(fin.s, 200, JSON.stringify(fin.j));
    return fin.j;
  };
  const f1 = await play(6, 0, 0, 600);
  assert.equal(f1.stars, 1);
  assert.equal(f1.exp, 10, '1★ 给 10，不是固定 20');
  const f2 = await play(18, 0, 0, 1800);
  assert.equal(f2.stars, 2);
  assert.equal(f2.exp, 25, '累计 10 + 15');
  const f3 = await play(0, 0, 0, 0);
  assert.equal(f3.stars, 0);
  assert.equal(f3.exp, 25, '0★ 给 0，失败局不刷阅历');
  // 进货对局同规则：1★ 给 10
  const reg2 = await call('POST', '/api/auth/register', {agree: true, username: 'game_user12', email: 'g12@x.test', password: 'Passw0rd123'});
  assert.equal(reg2.s, 200, JSON.stringify(reg2.j));
  const tok12 = reg2.j.token, uid12 = reg2.j.user.id;
  await call('GET', '/api/game/profile', null, tok12);
  db().prepare('UPDATE game_profiles SET level=5, cash=100000 WHERE user_id=?').run(uid12);
  await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, tok12);
  db().prepare('UPDATE game_shop_stock SET stock_hours=2 WHERE user_id=? AND shop_key=?').run(uid12, 'supermarket');
  const r = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, tok12);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const fin = await call('POST', '/api/game/minigame/finish', {session_id: r.j.session_id, ops_summary: {done: 6, errors: 0, max_combo: 0}, score_claim: 600, idem_key: idem()}, tok12);
  assert.equal(fin.j.stars, 1);
  assert.equal(fin.j.boxes_received, 2);
  assert.equal(fin.j.hours_added, 6);
  assert.equal(fin.j.exp, 10, '进货 1★ 也给 10');
});

test('§E3 排行榜 + 邮件：4 榜排序/1224 并列/轮次结算发邮件/领奖幂等/称号 7 天（增量口径：结算按轮内增长排名）', async () => {
  const mk = async n => {
    const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user' + n, email: `g${n}@x.test`, password: 'Passw0rd123'});
    assert.equal(reg.s, 200, JSON.stringify(reg.j));
    await call('GET', '/api/game/profile', null, reg.j.token);
    return {tok: reg.j.token, uid: reg.j.user.id};
  };
  const A = await mk(13), B = await mk(14), C = await mk(15);
  // 档位拉开：人气实时算（TEST-005），A/B/C 的店等级按超过当前榜首来定——
  // game_user1 是全套件共用老号（102 级店 + 20 多个人才，人气随套件积累而变），写死等级迟早又被它超
  const before = await call('GET', '/api/game/leaderboard?board=popularity', null, A.tok);
  const maxPop = Math.max(0, ...before.j.top.map(x => x.value));
  const lvC = Math.ceil((maxPop + 100000 - 5000) / 2000);
  const lvB = lvC + 50, lvA = lvC + 100;
  const popA = lvA * 2000 + 5000, popB = lvB * 2000 + 5000, popCVal = lvC * 2000 + 5000;
  // （收益榜同样拉开：C 的店等级已远高于 game_user1 的 102 级，A > B > C）
  const setMall = (u, level) => db().prepare(
    "INSERT INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,?,0,100000,6) ON CONFLICT(user_id) DO UPDATE SET mall_level=excluded.mall_level"
  ).run(u, level);
  setMall(A.uid, 50); setMall(B.uid, 50); setMall(C.uid, 40);
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(1000000, A.uid);
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(1000, B.uid);
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(1000, C.uid);
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(lvA, A.uid);
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(lvB, B.uid);
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(lvC, C.uid);
  // A、B 互为 VEXO 双向好友；C 无好友
  const lo = Math.min(A.uid, B.uid), hi = Math.max(A.uid, B.uid), t0 = Date.now();
  db().prepare("INSERT INTO friendships(user_lo,user_hi,status,created_at,updated_at) VALUES(?,?, 'accepted',?,?)").run(lo, hi, t0, t0);
  const rank1 = {diamond: 500, vb: 100, materials: {lottery_ticket: 10, star_shard: 50, war_coin: 500, hire_notice: 3, exp_card_large: 5, exp_card_small: 10}, title: '商场之星'};
  const rank23 = {diamond: 300, vb: 60, materials: {lottery_ticket: 5, star_shard: 30, war_coin: 300, hire_notice: 2, exp_card_large: 3, exp_card_small: 5}};

  // 未登录 401；坏榜 400；无轮次时邮件为空
  assert.equal((await call('GET', '/api/game/leaderboard?board=mall')).s, 401);
  assert.equal((await call('GET', '/api/game/mail')).s, 401);
  assert.equal((await call('GET', '/api/game/leaderboard?board=nope', null, A.tok)).j.error.code, 'BAD_BOARD');
  assert.deepEqual((await call('GET', '/api/game/mail', null, A.tok)).j.mail, []);

  // 商场榜：A/B 同级按总资产（A 100 万 > B 1 千），C 40 级第 3；B 与上一名同级，gap 0
  const mall = await call('GET', '/api/game/leaderboard?board=mall', null, B.tok);
  assert.equal(mall.s, 200, JSON.stringify(mall.j));
  assert.equal(mall.j.board, 'mall');
  assert.deepEqual(mall.j.top.slice(0, 3).map(x => x.user_id), [A.uid, B.uid, C.uid]);
  assert.equal(mall.j.top[0].nickname, 'game_user13');
  assert.equal(mall.j.top[0].value, 50, '商场榜 value 是商场等级');
  assert.equal(mall.j.my_rank, 2);
  assert.equal(mall.j.gap_to_prev, 0, '同级 gap 为 0');
  const mallC = await call('GET', '/api/game/leaderboard?board=mall', null, C.tok);
  assert.equal(mallC.j.my_rank, 3);
  assert.equal(mallC.j.gap_to_prev, 10, '40 级距 50 级差 10 级');
  // 人气榜：实时算 A > B > C，各差 100,000；gap = 上一名 − 自己
  const pop = await call('GET', '/api/game/leaderboard?board=popularity', null, B.tok);
  assert.deepEqual(pop.j.top.slice(0, 3).map(x => x.user_id), [A.uid, B.uid, C.uid]);
  assert.equal(pop.j.my_rank, 2);
  assert.equal(pop.j.gap_to_prev, 100000);
  assert.equal(pop.j.top[0].value, popA, 'A 人气 = 店等级×2000 + 1 人才×5000');
  assert.equal(pop.j.top[2].value, popCVal);
  const popC = await call('GET', '/api/game/leaderboard?board=popularity', null, C.tok);
  assert.equal(popC.j.my_rank, 3);
  // 收益榜：A/B/C 店等级远高于 game_user1 的 102 级，A > B > C；gap 与展示值一致
  const inc = await call('GET', '/api/game/leaderboard?board=income', null, C.tok);
  assert.deepEqual(inc.j.top.slice(0, 3).map(x => x.user_id), [A.uid, B.uid, C.uid]);
  assert.equal(inc.j.my_rank, 3);
  assert.ok(inc.j.top[0].value > 1000, 'A 收益 > 1000/s');
  assert.equal(inc.j.gap_to_prev, Math.round((inc.j.top[1].value - inc.j.top[2].value) * 10000) / 10000);
  // 好友榜：A 圈里 A 第 1、B 第 2；C 只有自己，第 1 名、gap 0
  const frA = await call('GET', '/api/game/leaderboard?board=friends', null, A.tok);
  assert.deepEqual(frA.j.top.map(x => x.user_id), [A.uid, B.uid]);
  assert.equal(frA.j.my_rank, 1); assert.equal(frA.j.gap_to_prev, 0);
  const frB = await call('GET', '/api/game/leaderboard?board=friends', null, B.tok);
  assert.equal(frB.j.my_rank, 2); assert.equal(frB.j.gap_to_prev, 100000);
  const frC = await call('GET', '/api/game/leaderboard?board=friends', null, C.tok);
  assert.deepEqual(frC.j.top.map(x => x.user_id), [C.uid]);
  assert.equal(frC.j.my_rank, 1);

  // 开轮：管理端开 4 榜 4 天；重复开 409；玩家 token 开 403；坏榜/过期时间 400
  const round = await call('POST', '/api/admin/game/leaderboard/start-round', {boards: ['mall', 'popularity', 'income', 'friends'], duration_days: 4}, adminTok);
  assert.equal(round.s, 200, JSON.stringify(round.j));
  assert.equal(round.j.round.status, 'active');
  assert.deepEqual(round.j.round.boards, ['mall', 'popularity', 'income', 'friends']);
  assert.equal(round.j.round.ends_at - round.j.round.starts_at, 4 * 86400 * 1000);
  assert.equal((await call('POST', '/api/admin/game/leaderboard/start-round', {}, adminTok)).j.error.code, 'ROUND_ACTIVE');
  assert.equal((await call('POST', '/api/admin/game/leaderboard/start-round', {}, A.tok)).s, 403);
  assert.equal((await call('POST', '/api/admin/game/leaderboard/start-round', {boards: ['mall', 'nope']}, adminTok)).j.error.code, 'BAD_BOARD');
  assert.equal((await call('POST', '/api/admin/game/leaderboard/start-round', {ends_at: Date.now() - 1000}, adminTok)).j.error.code, 'BAD_PARAM');

  // 增量口径：开轮时快照已记下当前值，结算按「结束值 − 快照」排名——开轮后再拉开数值造增量：
  // 商场 A 50→55（Δ5）、B 50→52（Δ2）、C 40 不动（Δ0）；快餐店 A +100 级、B +50 级、C 不动（人气/收益 Δ 同向拉开）
  setMall(A.uid, 55); setMall(B.uid, 52);
  db().prepare("UPDATE game_shops SET level=level+100 WHERE user_id=? AND shop_key='fastfood'").run(A.uid);
  db().prepare("UPDATE game_shops SET level=level+50 WHERE user_id=? AND shop_key='fastfood'").run(B.uid);

  // 强制轮次到期，读榜触发惰性结算一次；A 4 封（4 榜全第 1），B 4 封（全第 2），C 3 封（好友榜只有自己不发奖）
  db().prepare('UPDATE game_leaderboard_rounds SET ends_at=? WHERE id=?').run(Date.now() - 1000, round.j.round.id);
  assert.equal((await call('GET', '/api/game/leaderboard?board=mall', null, A.tok)).s, 200);
  assert.equal(db().prepare("SELECT status FROM game_leaderboard_rounds WHERE id=?").get(round.j.round.id).status, 'settled');
  const mailA = (await call('GET', '/api/game/mail', null, A.tok)).j.mail;
  const mailB = (await call('GET', '/api/game/mail', null, B.tok)).j.mail;
  const mailC = (await call('GET', '/api/game/mail', null, C.tok)).j.mail;
  assert.equal(mailA.length, 4, 'A 4 榜全第 1，应得 4 封');
  assert.equal(mailB.length, 4);
  assert.equal(mailC.length, 3, 'C 好友榜只有自己，不发奖');
  const frRank1 = {diamond: 100, vb: 100, materials: {lottery_ticket: 3, hire_notice: 3, exp_card_large: 5, exp_card_small: 10}};
  const frRank23 = {diamond: 50, vb: 60, materials: {lottery_ticket: 2, hire_notice: 2, exp_card_large: 3, exp_card_small: 5}};
  assert.deepEqual(mailA.find(m => m.body.includes('好友榜')).reward_json, frRank1, 'A 好友榜第 1 名是好友榜奖励（无商战币/称号）');
  assert.ok(mailA.filter(m => !m.body.includes('好友榜')).every(m => JSON.stringify(m.reward_json) === JSON.stringify(rank1)), JSON.stringify(mailA.map(m => m.reward_json)));
  assert.deepEqual(mailB.find(m => m.body.includes('好友榜')).reward_json, frRank23);
  assert.ok(mailB.filter(m => !m.body.includes('好友榜')).every(m => JSON.stringify(m.reward_json) === JSON.stringify(rank23)), JSON.stringify(mailB.map(m => m.reward_json)));
  assert.ok(mailC.every(m => JSON.stringify(m.reward_json) === JSON.stringify(rank23)));
  assert.ok(mailA.every(m => m.title === '排行榜结算奖励' && !m.claimed_at));
  // 老用户（game_user1）也按全量结算发了奖：3 封公共榜邮件（无好友不发好友榜）
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_mail WHERE user_id=?').get(uid).n, 3);
  // 再读榜不重复结算
  await call('GET', '/api/game/leaderboard?board=mall', null, A.tok);
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_mail WHERE user_id=?').get(A.uid).n, 4);

  // 领奖：A 领商场榜第 1 名邮件，到账钻石 500 + VB 100 + 材料 + 称号；流水 reason 具名
  const mallMail = mailA.find(m => m.body.includes('商场榜'));
  const claim = await call('POST', '/api/game/mail/claim', {mail_id: mallMail.mail_id, idem_key: idem()}, A.tok);
  assert.equal(claim.s, 200, JSON.stringify(claim.j));
  assert.deepEqual(claim.j.reward, rank1);
  assert.equal(claim.j.balances.diamond, 500);
  assert.equal(claim.j.balances.vb, 100);
  assert.equal(claim.j.balances.cash, 1000000);
  const mats = Object.fromEntries(db().prepare('SELECT material_key, count FROM game_materials WHERE user_id=?').all(A.uid).map(r => [r.material_key, r.count]));
  assert.equal(mats.lottery_ticket, 10); assert.equal(mats.star_shard, 50); assert.equal(mats.war_coin, 500); assert.equal(mats.hire_notice, 3, '领商场榜第 1 名邮件到账录用通知 ×3');
  assert.equal(mats['title:商场之星'], 1);
  const led = db().prepare("SELECT * FROM game_ledger WHERE user_id=? AND reason='leaderboard_round'").get(A.uid);
  assert.equal(led.delta_diamond, 500); assert.equal(led.delta_vb, 100);
  assert.ok((await call('GET', '/api/game/state', null, A.tok)).j.materials.some(m => m.material_key === 'title:商场之星'));
  // 重复领（换 idem_key）返回首次结果 + idempotent，不重复发奖；同 idem_key 重放亦然
  const again = await call('POST', '/api/game/mail/claim', {mail_id: mallMail.mail_id, idem_key: idem()}, A.tok);
  assert.equal(again.s, 200); assert.equal(again.j.idempotent, true);
  assert.deepEqual(again.j.reward, rank1);
  assert.equal(db().prepare('SELECT diamond FROM game_profiles WHERE user_id=?').get(A.uid).diamond, 500, '重复领不重复发钻石');
  const k = idem();
  await call('POST', '/api/game/mail/claim', {mail_id: mailA.find(m => m.body.includes('人气榜')).mail_id, idem_key: k}, A.tok);
  const replay = await call('POST', '/api/game/mail/claim', {mail_id: mailA.find(m => m.body.includes('人气榜')).mail_id, idem_key: k}, A.tok);
  assert.equal(replay.j.idempotent, true);
  assert.equal(db().prepare('SELECT diamond FROM game_profiles WHERE user_id=?').get(A.uid).diamond, 1000, '两封第 1 名各发 500');
  // 冒领他人邮件 404；不存在的邮件 404；缺 mail_id 400
  assert.equal((await call('POST', '/api/game/mail/claim', {mail_id: mallMail.mail_id, idem_key: idem()}, B.tok)).s, 404);
  assert.equal((await call('POST', '/api/game/mail/claim', {mail_id: 999999, idem_key: idem()}, A.tok)).s, 404);
  assert.equal((await call('POST', '/api/game/mail/claim', {idem_key: idem()}, A.tok)).s, 400);
  // 称号 7 天（LB-06）：过期后 state 里消失；重得（领收益榜第 1 名邮件）后回来，有效期重算 7 天、count 仍为 1
  db().prepare('UPDATE game_titles SET expires_at=? WHERE user_id=? AND title=?').run(Date.now() - 1000, A.uid, '商场之星');
  assert.ok(!(await call('GET', '/api/game/state', null, A.tok)).j.materials.some(m => m.material_key === 'title:商场之星'), '过期称号不再展示');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_materials WHERE user_id=? AND material_key='title:商场之星'").get(A.uid).n, 0, '过期称号行惰性清掉');
  const incMail = mailA.find(m => m.body.includes('收益榜'));
  const claim2 = await call('POST', '/api/game/mail/claim', {mail_id: incMail.mail_id, idem_key: idem()}, A.tok);
  assert.equal(claim2.s, 200);
  const exp = db().prepare('SELECT expires_at FROM game_titles WHERE user_id=? AND title=?').get(A.uid, '商场之星').expires_at;
  assert.ok(exp - Date.now() > 6.9 * 86400 * 1000 && exp - Date.now() <= 7 * 86400 * 1000, `称号有效期重算 7 天，实际 ${exp - Date.now()}ms`);
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='title:商场之星'").get(A.uid).count, 1, '重得称号 count 仍为 1，不叠加');
  // 结算完可开新轮：默认参数 = 4 榜全上、3 天（默认轮次 4 天 → 3 天，时光第一批）
  const round2 = await call('POST', '/api/admin/game/leaderboard/start-round', {}, adminTok);
  assert.equal(round2.s, 200, JSON.stringify(round2.j));
  assert.deepEqual(round2.j.round.boards, ['mall', 'popularity', 'income', 'friends']);
  assert.equal(round2.j.round.ends_at - round2.j.round.starts_at, 3 * 86400 * 1000);
});

test('§E3 跟修 VB V6 + 轮次状态接口：51–100 名去 VB（公共榜钻石 50/好友榜钻石 10）、GET /api/game/leaderboard/round', async () => {
  // 先把上一个测试结尾留下的默认轮次结掉（改 ends_at 到过去，下面 GET 轮次接口触发惰性结算）
  db().prepare("UPDATE game_leaderboard_rounds SET ends_at=? WHERE status='active'").run(Date.now() - 1000);
  const mkVb = async n => {
    const reg = await call('POST', '/api/auth/register', {agree: true, username: 'vbuser' + n, email: `vb${n}@x.test`, password: 'Passw0rd123'});
    assert.equal(reg.s, 200, JSON.stringify(reg.j));
    await call('GET', '/api/game/profile', null, reg.j.token);
    return {tok: reg.j.token, uid: reg.j.user.id};
  };
  const first = await mkVb(1);
  // 轮次状态：无进行中轮次时 round 为 null、各榜 idle；401 未登录
  assert.equal((await call('GET', '/api/game/leaderboard/round')).s, 401);
  const noRound = await call('GET', '/api/game/leaderboard/round', null, first.tok);
  assert.equal(noRound.s, 200, JSON.stringify(noRound.j));
  assert.equal(noRound.j.round, null, '上一轮已结掉，无进行中轮次');
  assert.ok(noRound.j.boards.every(b => b.in_round === false && b.status === 'idle'), JSON.stringify(noRound.j.boards));
  // 60 个假用户，快餐店 60..1 级逐个拉开，人气 125,000..7,000；F = vbuser60（1 级店，人气 7,000，最低）
  // （TEST-005：人气实时算，game_mall 列不再作数，改用店等级拉开）
  const users = [first];
  for (let i = 2; i <= 60; i++) users.push(await mkVb(i));
  const F = users[59];
  const setLevel = (u, lv) => db().prepare(
    "UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'"
  ).run(lv, u.uid);
  users.forEach((u, i) => setLevel(u, 60 - i));
  // 好友：vbuser1 连其余 59 人；F 连其余 59 人（F 的朋友圈 60 人，F 人气最低排第 60）
  const t0 = Date.now();
  const addFriend = (a, b) => db().prepare(
    "INSERT OR IGNORE INTO friendships(user_lo,user_hi,status,created_at,updated_at) VALUES(?,?, 'accepted',?,?)"
  ).run(Math.min(a, b), Math.max(a, b), t0, t0);
  for (let i = 1; i < 60; i++) addFriend(users[0].uid, users[i].uid);
  for (let i = 0; i < 59; i++) addFriend(F.uid, users[i].uid);
  // F 的名次：人气榜 F 人气 7,000 最低；名次 = 1 + 全榜比它高的人数（1224 排法）；
  // 好友榜 F 在自己 60 人圈里最后，第 60
  const popF = await call('GET', '/api/game/leaderboard?board=popularity', null, F.tok);
  const fEntry = popF.j.top.find(x => x.user_id === F.uid);
  assert.equal(fEntry.value, 7000, 'F 人气 = 1 级店 2000 + 1 人才 5000');
  assert.equal(popF.j.my_rank, 1 + popF.j.top.filter(x => x.value > 7000).length, JSON.stringify(popF.j.top.slice(0, 5)));
  // 并列：再注册一个新号也是 7,000，与 F 同名次（1224 共享）
  const tie = await mkVb(61);
  const popTie = await call('GET', '/api/game/leaderboard?board=popularity', null, tie.tok);
  assert.equal(popTie.j.my_rank, popF.j.my_rank, '同值共享名次');
  const frF = await call('GET', '/api/game/leaderboard?board=friends', null, F.tok);
  assert.equal(frF.j.my_rank, 60, JSON.stringify(frF.j.top.map(x => x.user_id)));
  // 只开 2 个榜的轮次：轮次接口只显示这两榜 active，其余 idle
  const part = await call('POST', '/api/admin/game/leaderboard/start-round', {boards: ['mall', 'popularity']}, adminTok);
  assert.equal(part.s, 200, JSON.stringify(part.j));
  const roundPart = await call('GET', '/api/game/leaderboard/round', null, F.tok);
  assert.equal(roundPart.s, 200, JSON.stringify(roundPart.j));
  assert.deepEqual(roundPart.j.round.boards, ['mall', 'popularity']);
  assert.equal(roundPart.j.round.ends_at - roundPart.j.round.starts_at, 3 * 86400 * 1000, '默认轮次 3 天（时光第一批）');
  // 增量口径：开轮后才改值——每人快餐店等级翻倍，增量人气 = 原等级×2000，排名顺序与绝对值一致，F 仍最低
  users.forEach((u, i) => db().prepare("UPDATE game_shops SET level=level+? WHERE user_id=? AND shop_key='fastfood'").run(60 - i, u.uid));
  assert.ok(Math.abs(roundPart.j.now - Date.now()) < 10000, `now 应接近服务器时间，实际 ${roundPart.j.now}`);
  assert.ok(roundPart.j.now >= roundPart.j.round.starts_at && roundPart.j.now < roundPart.j.round.ends_at, 'now 在轮次内');
  const byBoard = Object.fromEntries(roundPart.j.boards.map(b => [b.board, b]));
  assert.equal(byBoard.mall.in_round, true); assert.equal(byBoard.mall.status, 'active'); assert.equal(byBoard.mall.name, '商场榜');
  assert.equal(byBoard.popularity.in_round, true); assert.equal(byBoard.popularity.status, 'active');
  assert.equal(byBoard.income.in_round, false); assert.equal(byBoard.income.status, 'idle');
  assert.equal(byBoard.friends.in_round, false); assert.equal(byBoard.friends.status, 'idle');
  // 把部分轮次结掉：GET 轮次接口本身就能触发惰性结算，结完 round 回 null
  db().prepare("UPDATE game_leaderboard_rounds SET ends_at=? WHERE status='active'").run(Date.now() - 1000);
  const afterPart = await call('GET', '/api/game/leaderboard/round', null, F.tok);
  assert.equal(afterPart.j.round, null, '部分轮次已结算，无进行中轮次');
  assert.ok(afterPart.j.boards.every(b => b.in_round === false && b.status === 'idle'));
  // 开满 4 榜的新轮并结掉：F 应得两轮人气榜 51–100 邮件 + 一封好友榜 51–100 邮件
  const full = await call('POST', '/api/admin/game/leaderboard/start-round', {}, adminTok);
  assert.equal(full.s, 200, JSON.stringify(full.j));
  // 增量口径：本轮快照在上面翻倍后取，再加 (60-i) 级，增量排名与上一轮一致，F 仍最低
  users.forEach((u, i) => db().prepare("UPDATE game_shops SET level=level+? WHERE user_id=? AND shop_key='fastfood'").run(60 - i, u.uid));
  const roundFull = await call('GET', '/api/game/leaderboard/round', null, F.tok);
  assert.ok(roundFull.j.boards.every(b => b.in_round === true && b.status === 'active'), JSON.stringify(roundFull.j.boards));
  db().prepare("UPDATE game_leaderboard_rounds SET ends_at=? WHERE status='active'").run(Date.now() - 1000);
  const afterFull = await call('GET', '/api/game/leaderboard/round', null, F.tok);
  assert.equal(afterFull.j.round, null, '满榜轮次已结算');
  const mailF = (await call('GET', '/api/game/mail', null, F.tok)).j.mail;
  const popMails = mailF.filter(m => m.body.includes('人气榜'));
  assert.equal(popMails.length, 2, '两轮各一封人气榜邮件');
  const pub51100 = {diamond: 50, materials: {lottery_ticket: 1, war_coin: 50}}; // V6：51–100 名不发 VB
  assert.ok(popMails.every(m => JSON.stringify(m.reward_json) === JSON.stringify(pub51100)), JSON.stringify(popMails.map(m => m.reward_json)));
  const frMails = mailF.filter(m => m.body.includes('好友榜'));
  assert.equal(frMails.length, 1, '只有满榜轮开了好友榜');
  assert.deepEqual(frMails[0].reward_json, {diamond: 10}, 'V6 好友榜 51–100 名钻石 10');
  // 领一封人气榜 51–100 邮件：钻石 50、券 1、商战币 50 实发（V6 去 VB）
  const claim = await call('POST', '/api/game/mail/claim', {mail_id: popMails[0].mail_id, idem_key: idem()}, F.tok);
  assert.equal(claim.s, 200, JSON.stringify(claim.j));
  assert.deepEqual(claim.j.reward, pub51100);
  assert.equal(claim.j.balances.diamond, 50, '只领了这一封，钻石 50');
  assert.equal(claim.j.balances.vb, 0, 'V6：51–100 名不发 VB');
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='lottery_ticket'").get(F.uid).count, 1);
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='war_coin'").get(F.uid).count, 50);
});

// ---- 系列系统 V1.5（#28–#31）----
const grantMat = (uidX, key, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=game_materials.count+excluded.count").run(uidX, key, n);
const matCount = (uidX, key) => { const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uidX, key); return r ? r.count : 0; };
const regUser = async (n) => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user' + n, email: 'g' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  return {tok: reg.j.token, uid: reg.j.user.id};
};

test('§系列 #28 一览：14 系各 4 人、碎片 0、兑换目录 52 人才 + 41 艺人', async () => {
  const {tok: tok17, uid: uid17} = await regUser(17);
  await call('GET', '/api/game/profile', null, tok17);
  const r = await call('GET', '/api/game/series', null, tok17);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.series.length, 14);
  for (const s of r.j.series) {
    assert.equal(s.members.length, 4, s.series_id);
    assert.equal(s.fragments, 0); assert.equal(s.fragments_needed, 20);
    assert.equal(s.completed, false); assert.equal(s.bonus_active, false);
  }
  const guofeng = r.j.series.find(s => s.series_id === 'guofeng');
  assert.equal(guofeng.fragment_id, 101041);
  // #28 bonus 读口（契约 §A10）：人才系 ability、艺人系 charm，未集齐 active/effective 均为 false
  const zhiye = r.j.series.find(s => s.series_id === 'zhiyeliren');
  assert.deepEqual(zhiye.bonus, {type: 'ability', multiplier: 1.1, active: false, effective: false});
  assert.deepEqual(guofeng.bonus, {type: 'charm', multiplier: 1.1, active: false, effective: false});
  assert.deepEqual(guofeng.members.map(m => m.artist_key), ['houwanqing', 'linxiaowan', 'chensisi', 'zhouyutong']);
  assert.deepEqual(guofeng.members.map(m => m.tier), [3, 3, 4, 3]);
  assert.equal(r.j.exchange.starlight.length, 52, '52 名人才可换（20 现有 + 32 新）');
  assert.equal(r.j.exchange.charm.length, 41, '41 名艺人可换（24 新 + 17 现有非固定）');
  const suqing = r.j.exchange.starlight.find(x => x.target_key === 'suqing');
  assert.equal(suqing.price, 200); assert.equal(suqing.tier, 4); assert.equal(suqing.owned, false);
  const tian = r.j.exchange.charm.find(x => x.target_key === 'tianxinyue');
  assert.equal(tian.price, 200); assert.equal(tian.tier, 5);
  assert.equal(r.j.exchange.charm.some(x => x.target_key === 'muxinglan'), false, '固定人表艺人不进魅力卡目录');
  assert.equal(r.j.exchange.starlight.find(x => x.target_key === 'linxiaoman').owned, true, '开局送的林小满已拥有');
  assert.equal((await call('GET', '/api/game/series')).s, 401, '未登录 401');
});

test('§系列 #29 换卡：人才系 4 人 + 艺人系 4 人（魅力按档），重复换幂等', async () => {
  const {tok: tok18, uid: uid18} = await regUser(18);
  await call('GET', '/api/game/profile', null, tok18);
  const short = await call('POST', '/api/game/series/exchange', {series_id: 'zhiyeliren', idem_key: idem()}, tok18);
  assert.equal(short.s, 400); assert.equal(short.j.error.code, 'SERIES_FRAGMENTS_SHORT');
  const bad = await call('POST', '/api/game/series/exchange', {series_id: 'nope', idem_key: idem()}, tok18);
  assert.equal(bad.s, 400); assert.equal(bad.j.error.code, 'BAD_SERIES');
  grantMat(uid18, 'series_fragment:zhiyeliren', 20);
  const ex = await call('POST', '/api/game/series/exchange', {series_id: 'zhiyeliren', idem_key: idem()}, tok18);
  assert.equal(ex.s, 200, JSON.stringify(ex.j));
  assert.equal(ex.j.card_obtained, true);
  assert.deepEqual(ex.j.members_obtained, ['suqing', 'tangyouyou', 'chensiyu', 'linmengyao']);
  assert.deepEqual(ex.j.members_new, ['suqing', 'tangyouyou', 'chensiyu', 'linmengyao']);
  assert.deepEqual(ex.j.compensation, {});
  assert.equal(ex.j.fragments_left, 0); assert.equal(ex.j.bonus_active, true);
  assert.equal(db().prepare("SELECT count FROM game_materials WHERE user_id=? AND material_key='series_card:zhiyeliren'").get(uid18).count, 1);
  const row = db().prepare('SELECT * FROM game_series WHERE user_id=? AND series_id=?').get(uid18, 'zhiyeliren');
  assert.equal(row.card_obtained, 1); assert.equal(row.completed, 1); assert.equal(row.bonus_active, 1);
  // 重复换（新 idem_key）：幂等，不扣碎片、不重复发人
  grantMat(uid18, 'series_fragment:zhiyeliren', 20);
  const again = await call('POST', '/api/game/series/exchange', {series_id: 'zhiyeliren', idem_key: idem()}, tok18);
  assert.equal(again.s, 200, JSON.stringify(again.j));
  assert.equal(again.j.idempotent, true); assert.equal(again.j.fragments_left, 20);
  assert.equal(db().prepare("SELECT COUNT(*) n FROM game_staff WHERE user_id=? AND staff_key IN ('suqing','tangyouyou','chensiyu','linmengyao')").get(uid18).n, 4);
  // 艺人系：国风 4 人，魅力按档门槛
  grantMat(uid18, 'series_fragment:guofeng', 20);
  const ex2 = await call('POST', '/api/game/series/exchange', {series_id: 'guofeng', idem_key: idem()}, tok18);
  assert.equal(ex2.s, 200, JSON.stringify(ex2.j));
  assert.deepEqual(ex2.j.members_obtained, ['houwanqing', 'linxiaowan', 'chensisi', 'zhouyutong']);
  const artists = db().prepare('SELECT artist_key, charm FROM game_artists WHERE user_id=? ORDER BY artist_key').all(uid18);
  assert.deepEqual(artists.map(a => [a.artist_key, a.charm]), [['anqi', 0], ['chensisi', 1800], ['houwanqing', 800], ['linxiaowan', 800], ['zhouyutong', 800]]);
});

test('§系列 #29 已有人补偿：先 #31 换苏晴，再换职业丽人卡补 200 星光碎片', async () => {
  const {tok: tok19, uid: uid19} = await regUser(19);
  await call('GET', '/api/game/profile', null, tok19);
  grantMat(uid19, 'star_shard', 200);
  const one = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'suqing', idem_key: idem()}, tok19);
  assert.equal(one.s, 200, JSON.stringify(one.j));
  grantMat(uid19, 'series_fragment:zhiyeliren', 20);
  const ex = await call('POST', '/api/game/series/exchange', {series_id: 'zhiyeliren', idem_key: idem()}, tok19);
  assert.equal(ex.s, 200, JSON.stringify(ex.j));
  assert.deepEqual(ex.j.members_new, ['tangyouyou', 'chensiyu', 'linmengyao']);
  assert.deepEqual(ex.j.compensation, {star_shard: 200}, '苏晴 T4 按档价补 200');
  assert.equal(matCount(uid19, 'star_shard'), 200);
  assert.equal(db().prepare("SELECT COUNT(*) n FROM game_staff WHERE user_id=? AND staff_key='suqing'").get(uid19).n, 1, '不重复发人');
});

test('§系列 #31 个人兑换：价目/种类校验/固定人表除外/重复幂等/已有不扣', async () => {
  const {tok: tok20, uid: uid20} = await regUser(20);
  await call('GET', '/api/game/profile', null, tok20);
  const mismatch1 = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'anqi', idem_key: idem()}, tok20);
  assert.equal(mismatch1.s, 400); assert.equal(mismatch1.j.error.code, 'BAD_TARGET');
  const mismatch2 = await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: 'suqing', idem_key: idem()}, tok20);
  assert.equal(mismatch2.s, 400); assert.equal(mismatch2.j.error.code, 'BAD_TARGET');
  const badCard = await call('POST', '/api/game/cards/exchange', {card: 'gold', target_key: 'suqing', idem_key: idem()}, tok20);
  assert.equal(badCard.s, 400); assert.equal(badCard.j.error.code, 'BAD_PARAM');
  const unknown = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'nope', idem_key: idem()}, tok20);
  assert.equal(unknown.s, 400); assert.equal(unknown.j.error.code, 'BAD_TARGET');
  const fixed = await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: 'muxinglan', idem_key: idem()}, tok20);
  assert.equal(fixed.s, 400); assert.equal(fixed.j.error.code, 'NOT_EXCHANGEABLE');
  const short = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'gaoyongnian', idem_key: idem()}, tok20);
  assert.equal(short.s, 400); assert.equal(short.j.error.code, 'CARD_FRAGMENTS_SHORT');
  // 现有人才 苏棠 T3 150
  grantMat(uid20, 'star_shard', 150);
  const t1 = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'sutang', idem_key: idem()}, tok20);
  assert.equal(t1.s, 200, JSON.stringify(t1.j));
  assert.deepEqual([t1.j.kind, t1.j.tier, t1.j.fragments_left], ['staff', 3, 0]);
  assert.equal(db().prepare("SELECT obtained_via FROM game_staff WHERE user_id=? AND staff_key='sutang'").get(uid20).obtained_via, 'card');
  // 现有艺人 洛雨霏 1 档 20 魅力碎片，获得魅力 0
  grantMat(uid20, 'charm_fragment', 20);
  const a1 = await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: 'luoyufei', idem_key: idem()}, tok20);
  assert.equal(a1.s, 200, JSON.stringify(a1.j));
  assert.deepEqual([a1.j.kind, a1.j.tier, a1.j.fragments_left], ['artist', 1, 0]);
  assert.equal(db().prepare("SELECT charm FROM game_artists WHERE user_id=? AND artist_key='luoyufei'").get(uid20).charm, 0);
  // 新艺人 甜心玥 5 档 200，获得魅力 3500（V3 档门槛值）
  grantMat(uid20, 'charm_fragment', 200);
  const a2 = await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: 'tianxinyue', idem_key: idem()}, tok20);
  assert.equal(a2.s, 200, JSON.stringify(a2.j));
  assert.equal(db().prepare("SELECT charm FROM game_artists WHERE user_id=? AND artist_key='tianxinyue'").get(uid20).charm, 3500);
  // 重复换（新 idem_key）：幂等不扣
  grantMat(uid20, 'charm_fragment', 200);
  const again = await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: 'tianxinyue', idem_key: idem()}, tok20);
  assert.equal(again.s, 200); assert.equal(again.j.idempotent, true); assert.equal(again.j.fragments_left, 200);
  // 已拥有（开局送林小满）：不扣碎片
  grantMat(uid20, 'star_shard', 100);
  const owned = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'linxiaoman', idem_key: idem()}, tok20);
  assert.equal(owned.s, 200); assert.equal(owned.j.idempotent, true); assert.equal(owned.j.already_owned, true); assert.equal(owned.j.fragments_left, 100);
  // 同一 idem_key 重放：只扣一次
  grantMat(uid20, 'star_shard', 150);
  const k = idem();
  const first = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'tangyouyou', idem_key: k}, tok20);
  assert.equal(first.s, 200, JSON.stringify(first.j));
  assert.equal(matCount(uid20, 'star_shard'), 100, '250 碎片换唐悠悠 T3（150）应剩 100');
  const replay = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'tangyouyou', idem_key: k}, tok20);
  assert.equal(replay.s, 200); assert.equal(replay.j.idempotent, true);
  assert.equal(matCount(uid20, 'star_shard'), 100, '重放不重复扣');
});

test('§系列 #30 活动领奖：未开/开活动/每日上限/跨天/关活动', async () => {
  const {tok: tok21, uid: uid21} = await regUser(21);
  await call('GET', '/api/game/profile', null, tok21);
  const closed = await call('POST', '/api/game/series/event/claim', {series_id: 'guofeng', idem_key: idem()}, tok21);
  assert.equal(closed.s, 400); assert.equal(closed.j.error.code, 'SERIES_EVENT_CLOSED');
  const forbidden = await call('POST', '/api/admin/game/series/event', {series_id: 'guofeng', status: 'active'}, tok21);
  assert.equal(forbidden.s, 403, '玩家调管理端 403');
  const badSeries = await call('POST', '/api/admin/game/series/event', {series_id: 'nope', status: 'active'}, adminTok);
  assert.equal(badSeries.s, 400); assert.equal(badSeries.j.error.code, 'BAD_SERIES');
  const open = await call('POST', '/api/admin/game/series/event', {series_id: 'guofeng', status: 'active', daily_cap: 3}, adminTok);
  assert.equal(open.s, 200, JSON.stringify(open.j));
  assert.equal(open.j.daily_cap, 3);
  const aud = db().prepare("SELECT target FROM audit_log WHERE action='admin.game.series.event' ORDER BY id DESC LIMIT 1").get();
  assert.equal(aud.target, 'series:guofeng', 'audit 目标须是 series:<id>（契约 §A14）');
  assert.equal(open.j.ends_at - open.j.starts_at, 7 * 86400 * 1000, '不传 ends_at 默认 7 天（契约 §A14）');
  for (let i = 1; i <= 3; i++) {
    const c = await call('POST', '/api/game/series/event/claim', {series_id: 'guofeng', idem_key: idem()}, tok21);
    assert.equal(c.s, 200, JSON.stringify(c.j));
    assert.equal(c.j.fragments_gained, 1); assert.equal(c.j.fragments, i); assert.equal(c.j.task_done, true);
  }
  const capped = await call('POST', '/api/game/series/event/claim', {series_id: 'guofeng', idem_key: idem()}, tok21);
  assert.equal(capped.s, 400); assert.equal(capped.j.error.code, 'SERIES_EVENT_DAILY_CAP');
  // 跨天：把当日领取记录改成昨天，再领 1 张
  db().prepare("UPDATE game_series_event_claims SET day_key='2000-01-01' WHERE user_id=? AND series_id='guofeng'").run(uid21);
  const nextDay = await call('POST', '/api/game/series/event/claim', {series_id: 'guofeng', idem_key: idem()}, tok21);
  assert.equal(nextDay.s, 200, JSON.stringify(nextDay.j));
  assert.equal(nextDay.j.fragments, 4);
  assert.equal(matCount(uid21, 'series_fragment:guofeng'), 4);
  // 关活动 → 再领报关闭
  await call('POST', '/api/admin/game/series/event', {series_id: 'guofeng', status: 'ended'}, adminTok);
  const afterEnd = await call('POST', '/api/game/series/event/claim', {series_id: 'guofeng', idem_key: idem()}, tok21);
  assert.equal(afterEnd.s, 400); assert.equal(afterEnd.j.error.code, 'SERIES_EVENT_CLOSED');
});

test('§系列 #28 events 字段：活动列表 + 今日领取进度（入口 V1 §1.2）', async () => {
  const {tok, uid} = await regUser(112);
  await call('GET', '/api/game/profile', null, tok);
  // 无活动时 events 为空数组（#30 测试里开过/关掉的 guofeng 行还在表里：status ended，open false）
  let r = await call('GET', '/api/game/series', null, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.ok(Array.isArray(r.j.events));
  const gf = r.j.events.find(e => e.series_id === 'guofeng');
  assert.equal(gf.status, 'ended'); assert.equal(gf.open, false);
  assert.equal(gf.daily_cap, 3); assert.equal(gf.claimed_today, 0); assert.equal(gf.remaining_today, 3);
  // 管理端开职业丽人活动（daily_cap 2）→ events 里 open true、今日进度 0/2
  const open = await call('POST', '/api/admin/game/series/event', {series_id: 'zhiyeliren', status: 'active', daily_cap: 2}, adminTok);
  assert.equal(open.s, 200, JSON.stringify(open.j));
  r = await call('GET', '/api/game/series', null, tok);
  const zy = r.j.events.find(e => e.series_id === 'zhiyeliren');
  assert.equal(zy.status, 'active'); assert.equal(zy.open, true);
  assert.equal(zy.starts_at, open.j.starts_at); assert.equal(zy.ends_at, open.j.ends_at);
  assert.equal(zy.daily_cap, 2); assert.equal(zy.claimed_today, 0); assert.equal(zy.remaining_today, 2);
  // 领 1 张 → 今日进度 1/2
  const c = await call('POST', '/api/game/series/event/claim', {series_id: 'zhiyeliren', idem_key: idem()}, tok);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  r = await call('GET', '/api/game/series', null, tok);
  const zy2 = r.j.events.find(e => e.series_id === 'zhiyeliren');
  assert.equal(zy2.claimed_today, 1); assert.equal(zy2.remaining_today, 1);
  // 关活动 → open false（行保留，页面可显示已结束）
  await call('POST', '/api/admin/game/series/event', {series_id: 'zhiyeliren', status: 'ended'}, adminTok);
  r = await call('GET', '/api/game/series', null, tok);
  assert.equal(r.j.events.find(e => e.series_id === 'zhiyeliren').open, false);
});

test('§系列 集齐加成：匠心职人集齐后高永年专精加成 ×1.1 进 eps', async () => {
  const {tok: tok22, uid: uid22} = await regUser(22);
  await call('GET', '/api/game/profile', null, tok22);
  // 高永年 T7 500 碎片换来，派到主场快餐店（餐饮），集齐前 eps = (30 + 人才总能力/1000)/60 × 1.085
  // （高永年委任 0.033 + 打理 0.0165 + 林小满委任 0.017 + 打理 0.0085 + 商场 Lv.1 0.01；人才总能力 3020/1000 = 3.02：林小满 2010 + 高永年 1010）
  grantMat(uid22, 'star_shard', 500);
  const g = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'gaoyongnian', idem_key: idem()}, tok22);
  assert.equal(g.s, 200, JSON.stringify(g.j));
  // 开局林小满已占快餐店 1 号位，高永年是 2 号位，要身份 10 级才派得上
  db().prepare('UPDATE game_profiles SET level=10 WHERE user_id=?').run(uid22);
  const asg = await call('POST', '/api/game/staff/assign', {staff_key: 'gaoyongnian', shop_key: 'fastfood', idem_key: idem()}, tok22);
  assert.equal(asg.s, 200, JSON.stringify(asg.j));
  const st1 = await call('GET', '/api/game/state', null, tok22);
  const epsBefore = st1.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.ok(Math.abs(epsBefore - (30 + st1.j.total_ability / 1000) / 60 * 1.085) < 1e-9, `集齐前 eps ${epsBefore}`);
  // 换齐其余 3 人 → 集齐
  grantMat(uid22, 'star_shard', 350);
  for (const key of ['zhangjinsong', 'cuijianjun', 'zhaodahai']) {
    const r = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: key, idem_key: idem()}, tok22);
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  const list = await call('GET', '/api/game/series', null, tok22);
  const jx = list.j.series.find(s => s.series_id === 'jiangxinzhiren');
  assert.equal(jx.completed, true); assert.equal(jx.bonus_active, true);
  const st2 = await call('GET', '/api/game/state', null, tok22);
  const epsAfter = st2.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.ok(Math.abs(epsAfter - (30 + st2.j.total_ability / 1000) / 60 * 1.08995) < 1e-9, `集齐后 eps ${epsAfter}`);
  assert.ok(epsAfter > epsBefore);
});

test('TEST-005 人气实时算：店等级×2000 + 人才数×5000 + 艺人总魅力；game_mall 列写 0 也不影响', async () => {
  const u = await regUser(24);
  const popVal = async () => {
    const r = await call('GET', '/api/game/leaderboard?board=popularity', null, u.tok);
    return r.j.top.find(x => x.user_id === u.uid)?.value;
  };
  // 新号：快餐 1 级 + 林小满 1 人 = 7,000
  assert.equal(await popVal(), 7000);
  // 店升 9 级 → 9×2000 + 5000 = 23,000
  db().prepare("UPDATE game_shops SET level=9 WHERE user_id=? AND shop_key='fastfood'").run(u.uid);
  assert.equal(await popVal(), 23000);
  // 再得 1 人才 → +5,000 = 28,000
  db().prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,NULL,?,?)').run(u.uid, 'qiaoyinuo', Date.now(), 'test');
  assert.equal(await popVal(), 28000);
  // 艺人魅力 300 → +300；同时把 game_mall.popularity 写 0，证明读口不再看它
  // （安琪开局已送、魅力 0，直接把她的魅力改成 300，不用 INSERT）
  db().prepare('UPDATE game_artists SET charm=300 WHERE user_id=? AND artist_key=?').run(u.uid, 'anqi');
  db().prepare('UPDATE game_mall SET popularity=0 WHERE user_id=?').run(u.uid);
  assert.equal(await popVal(), 28300);
});

test('伙伴 V2 技能升级 + 能力值新公式：委任/打理各 1–10 级，花资质经验 10×当前级；能力值=(派驻+星级)×1000+人才等级×10+晋升×500+羁绊（2.3 affinity）', async () => {
  const {tok, uid: u25} = await regUser(25);
  // 开局字段：人才等级 1、晋升 0、两技能 1 级；能力值 (0+1)×1000+10 = 1010
  const st0 = await call('GET', '/api/game/state', null, tok);
  const lx0 = st0.j.staff.find(x => x.staff_key === 'linxiaoman');
  assert.equal(lx0.talent_level, 1); assert.equal(lx0.promotions, 0);
  assert.equal(lx0.skill_delegate, 1); assert.equal(lx0.skill_manage, 1);
  assert.equal(lx0.sales_ability, 2110, JSON.stringify(lx0));
  assert.deepEqual(lx0.ability_breakdown, {base: 2000, talent_level: 10, promotions: 0, outfit: 0, affinity: 100, temp: 0}); // 2.3：安琪 L1 羁绊 +100
  // 未拥有伙伴 → STAFF_NOT_OWNED；skill 取值错 → BAD_PARAM；没资质经验 → INSUFFICIENT_MATERIAL
  const notOwned = await call('POST', '/api/game/staff/skill/upgrade', {staff_key: 'sutang', skill: 'delegate', idem_key: idem()}, tok);
  assert.equal(notOwned.j.error.code, 'STAFF_NOT_OWNED');
  const badSkill = await call('POST', '/api/game/staff/skill/upgrade', {staff_key: 'linxiaoman', skill: 'dance', idem_key: idem()}, tok);
  assert.equal(badSkill.j.error.code, 'BAD_PARAM');
  const noMat = await call('POST', '/api/game/staff/skill/upgrade', {staff_key: 'linxiaoman', skill: 'delegate', idem_key: idem()}, tok);
  assert.equal(noMat.j.error.code, 'INSUFFICIENT_MATERIAL');
  // 发 100 资质经验：委派 1→2 花 10；重放同一 idem_key 不重复扣
  grantMat(u25, 'aptitude_exp', 100);
  const k1 = idem();
  const up1 = await call('POST', '/api/game/staff/skill/upgrade', {staff_key: 'linxiaoman', skill: 'delegate', idem_key: k1}, tok);
  assert.equal(up1.s, 200, JSON.stringify(up1.j));
  assert.equal(up1.j.level, 2); assert.equal(up1.j.cost, 10); assert.equal(up1.j.aptitude_exp_left, 90);
  assert.equal(up1.j.sales_ability, 2110, JSON.stringify(up1.j));
  const replay = await call('POST', '/api/game/staff/skill/upgrade', {staff_key: 'linxiaoman', skill: 'delegate', idem_key: k1}, tok);
  assert.equal(replay.j.idempotent, true); assert.equal(replay.j.level, 2);
  const st1 = await call('GET', '/api/game/state', null, tok);
  assert.equal((st1.j.materials.find(m => m.material_key === 'aptitude_exp') || {count: 0}).count, 90);
  // 打理 1→2 花 10；委派 2→3 花 20
  const up2 = await call('POST', '/api/game/staff/skill/upgrade', {staff_key: 'linxiaoman', skill: 'manage', idem_key: idem()}, tok);
  assert.equal(up2.j.level, 2); assert.equal(up2.j.cost, 10); assert.equal(up2.j.aptitude_exp_left, 80);
  const up3 = await call('POST', '/api/game/staff/skill/upgrade', {staff_key: 'linxiaoman', skill: 'delegate', idem_key: idem()}, tok);
  assert.equal(up3.j.level, 3); assert.equal(up3.j.cost, 20); assert.equal(up3.j.aptitude_exp_left, 60);
  // 满级：DB 置打理 10 级再升 → SKILL_MAXED（用完恢复 1 级）
  db().prepare('UPDATE game_staff SET skill_manage=10 WHERE user_id=? AND staff_key=?').run(u25, 'linxiaoman');
  const maxed = await call('POST', '/api/game/staff/skill/upgrade', {staff_key: 'linxiaoman', skill: 'manage', idem_key: idem()}, tok);
  assert.equal(maxed.j.error.code, 'SKILL_MAXED');
  db().prepare('UPDATE game_staff SET skill_manage=1 WHERE user_id=? AND staff_key=?').run(u25, 'linxiaoman');
  // 派驻快餐店后 eps：委任 3 级 85×1×0.02%×3=5.1%、打理 1 级 0.85% + 商场 Lv.1 1% → ×1.0695；人才总能力 2110/1000 = 2.11 进底数（2.3 羁绊 +100）
  const asg = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(asg.s, 200, JSON.stringify(asg.j));
  const st2 = await call('GET', '/api/game/state', null, tok);
  const epsFF = st2.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.ok(Math.abs(epsFF - (30 + st2.j.total_ability / 1000) / 60 * 1.0695) < 1e-9, `快餐店 eps ${epsFF}`);
  // 能力值公式：DB 置派驻 3 级、星 2、人才等级 5、晋升 1 → (3+2)×1000+50+500+安琪羁绊 100=5650
  db().prepare('UPDATE game_staff SET dispatch_level=3, star=2, talent_level=5, promotions=1 WHERE user_id=? AND staff_key=?').run(u25, 'linxiaoman');
  const st3 = await call('GET', '/api/game/state', null, tok);
  const lx3 = st3.j.staff.find(x => x.staff_key === 'linxiaoman');
  assert.equal(lx3.sales_ability, 5650, JSON.stringify(lx3));
  assert.deepEqual(lx3.ability_breakdown, {base: 5000, talent_level: 50, promotions: 500, outfit: 0, affinity: 100, temp: 0});
});

test('艺人星级 V3 配置：11 档 + 15 星表（§C2，拍戏 V1.2）', () => {
  const t = GAME_CONFIG.artistTiers, s = GAME_CONFIG.artistStars;
  assert.equal(Object.keys(t).length, 11);
  assert.deepEqual(Object.values(t).map(x => x.name), ['新人', '新锐', '明星', '当红', '巨星', '超巨星', '传奇', '殿堂', '国家级', '世界级', '宇宙级']);
  assert.deepEqual(t[2], {name: '新锐', color: '蓝紫', charm: 300, works: {count: 3, minStars: 2}, starlight: 100, cash: 50000, filmBonusPct: 10, shopBonusPct: 2});
  assert.equal(t[6].works.count, 60, '超巨星 60 部 5 星作品');
  assert.equal(t[7].charm, 10000); assert.equal(t[8].charm, 10000, '传奇与殿堂同魅力阈值，作品条件不同');
  assert.equal(t[11].filmBonusPct, 300); assert.equal(t[11].shopBonusPct, 25);
  assert.equal(s.length, 15); assert.equal(s[7], 10000);
  const starsFor = c => s.filter(x => c >= x).length;
  assert.equal(starsFor(10000), 8, '10,000 魅力 = 8 星（V2 的 9 星作废）');
  assert.equal(starsFor(9999), 7); assert.equal(starsFor(50000), 9);
  // 获得时魅力 = 档门槛值（V3 11 档，与 mock ARTIST_CHARM_AT_TIER 同值；V2 旧值 0/100/300/800/1800 作废）
  assert.deepEqual(GAME_CONFIG.artistCharmAtTier, {1: 0, 2: 300, 3: 800, 4: 1800, 5: 3500, 6: 6000, 7: 10000, 8: 10000, 9: 50000, 10: 100000, 11: 400000});
  for (let tier = 1; tier <= 11; tier++) assert.equal(GAME_CONFIG.artistCharmAtTier[tier], t[tier].charm, `获得魅力与 artistTiers[${tier}] 阈值一致`);
  // 拍戏算例（V1.2 §三）：10,000 魅力 8 星大制作收入 23,040,000、利润 +15,141,324
  assert.equal(10000 * 8 * 8 * 2.0 * 1.2 * 1.5 * 10, 23040000);
  assert.equal(23040000 - 7898676, 15141324);
});

test('profile() 称号字段：无称号 null；最新未过期称号；过期惰性清除；年卡端到端', async () => {
  const {tok, uid} = await regUser(113);
  let p = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p.j.title, null, '无称号时前端显示默认「新晋店长」');
  db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,1)").run(uid, 'title:时尚大亨');
  p = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p.j.title, '时尚大亨');
  db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,1)").run(uid, 'title:钻石大亨');
  db().prepare('INSERT INTO game_titles(user_id,title,expires_at) VALUES(?,?,?)').run(uid, '钻石大亨', Date.now() + 30 * 86400 * 1000);
  p = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p.j.title, '钻石大亨', '最新获得的未过期称号优先');
  db().prepare('UPDATE game_titles SET expires_at=? WHERE user_id=? AND title=?').run(Date.now() - 1000, uid, '钻石大亨');
  p = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p.j.title, '时尚大亨', '过期后回落到上一个未过期称号');
  assert.equal(db().prepare("SELECT COUNT(*) n FROM game_materials WHERE user_id=? AND material_key='title:钻石大亨'").get(uid).n, 0, '过期称号材料行应被惰性清除');
  assert.equal(db().prepare("SELECT COUNT(*) n FROM game_titles WHERE user_id=? AND title='钻石大亨'").get(uid).n, 0, '过期称号到期行应被惰性清除');
  const y = await regUser(114);
  await call('GET', '/api/game/profile', null, y.tok); // 先建档：裸 UPDATE 在无档时静默 0 行
  db().prepare('UPDATE game_profiles SET vb=? WHERE user_id=?').run(1000, y.uid);
  const buyY = await call('POST', '/api/game/store/buy', {sku: 'card_yearly', idem_key: idem()}, y.tok);
  assert.equal(buyY.s, 200, JSON.stringify(buyY.j));
  p = await call('GET', '/api/game/profile', null, y.tok);
  assert.equal(p.j.title, '时尚大亨', '买年卡当场得称号，profile 应透传');
});

test('主线任务阅历：40 个全有 exp 20–50（§E8 准表），合计 1,330；钻石每个 20（§E10），合计 800', () => {
  const m = GAME_CONFIG.mainTasks;
  assert.equal(m.length, 40);
  for (const t of m) assert.ok(t.reward.exp >= 20 && t.reward.exp <= 50, t.key + ' exp ' + t.reward.exp);
  for (const t of m) assert.equal(t.reward.diamond, 20, t.key + ' diamond ' + t.reward.diamond);
  const byKey = Object.fromEntries(m.map(t => [t.key, t.reward.exp]));
  assert.equal(byKey.unlock_fastfood, 20); assert.equal(byKey.fastfood_lv30, 50);
  assert.equal(byKey.level_15, 50); assert.equal(byKey.staff_10, 40); assert.equal(byKey.earn_1000000, 50);
  assert.equal(byKey.draw_first, 20); assert.equal(byKey.star3_cook, 30);
  assert.equal(m.reduce((a, t) => a + t.reward.exp, 0), 1330);
  assert.equal(m.reduce((a, t) => a + t.reward.diamond, 0), 800);
});

test('结算邮件 1 天领奖窗口：过期领返回 MAIL_EXPIRED、邮件保留；未过期/无过期照常领（§E3）', async () => {
  const cash0 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  // 自动入账：先锚定 last_seen_at，之后三次领奖调用的 gameAuth 才不会先结入上次调用到现在的零星收入
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now(), uid);
  const ins = db().prepare("INSERT INTO game_mail(user_id,title,body,reward_json,created_at,expires_at) VALUES(?,?,?,?,?,?)");
  const expiredId = ins.run(uid, '排行榜结算奖励', 'test', JSON.stringify({cash: 100}), Date.now(), Date.now() - 1000).lastInsertRowid;
  const expired = await call('POST', '/api/game/mail/claim', {mail_id: expiredId, idem_key: idem()}, tok);
  assert.equal(expired.j.error.code, 'MAIL_EXPIRED', JSON.stringify(expired.j));
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash, cash0, '过期不发奖');
  assert.equal(db().prepare('SELECT claimed_at FROM game_mail WHERE id=?').get(expiredId).claimed_at, null, '过期邮件保留，未删、未标已领');
  const liveId = ins.run(uid, '排行榜结算奖励', 'test', JSON.stringify({cash: 100}), Date.now(), Date.now() + 86400 * 1000).lastInsertRowid;
  const live = await call('POST', '/api/game/mail/claim', {mail_id: liveId, idem_key: idem()}, tok);
  assert.equal(live.j.reward.cash, 100, JSON.stringify(live.j));
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash, cash0 + 100);
  const noExpId = ins.run(uid, '通知', 'test', JSON.stringify({cash: 50}), Date.now(), null).lastInsertRowid;
  const noExp = await call('POST', '/api/game/mail/claim', {mail_id: noExpId, idem_key: idem()}, tok);
  assert.equal(noExp.j.reward.cash, 50, JSON.stringify(noExp.j));
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash, cash0 + 150, '无过期邮件照常领');
});

// ---- 管理端接口 #34–#59 + 礼包码 #37–#40（2026-12-02）----
let adminRoundId = null;
test('管理端 #34–#35 轮次列表/详情：开轮快照 V6、未结算 settlement 为 null', async () => {
  // 先把前面测试留下的进行中轮次结掉（改 ends_at 到过去 + 读口触发惰性结算）
  db().prepare("UPDATE game_leaderboard_rounds SET ends_at=? WHERE status='active'").run(Date.now() - 1000);
  await call('GET', '/api/game/leaderboard/round', null, tok);
  const st = await call('POST', '/api/admin/game/leaderboard/start-round', {boards: ['mall'], duration_days: 4, idem_key: idem()}, adminTok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  adminRoundId = st.j.round.id;
  const list = await call('GET', '/api/admin/game/leaderboard/rounds', null, adminTok);
  assert.equal(list.s, 200, JSON.stringify(list.j));
  assert.ok(list.j.total >= 1 && list.j.rounds.some(r => r.id === adminRoundId), JSON.stringify(list.j));
  assert.equal(list.j.rounds.find(r => r.id === adminRoundId).status, 'active');
  const det = await call('GET', `/api/admin/game/leaderboard/rounds/${adminRoundId}`, null, adminTok);
  assert.equal(det.s, 200, JSON.stringify(det.j));
  assert.equal(det.j.settlement, null);
  assert.equal(det.j.round.rewards_snapshot.mall[0].vb, 100, '快照是 V6（第 1 名 VB 100）');
  assert.equal(det.j.round.rewards_snapshot.popularity[0].vb, 100, '快照三榜各一套，默认同值');
  assert.equal(det.j.round.rewards_snapshot.income[0].vb, 100);
  assert.equal(det.j.round.rewards_snapshot.beyond.mall.cash, 10000);
  assert.equal(det.j.round.rewards_snapshot.beyond.popularity.cash, 10000);
  assert.equal(det.j.round.rewards_snapshot.beyond.income.cash, 10000);
  assert.equal(det.j.round.rewards_snapshot.beyond.friends.cash, 1000);
  assert.equal((await call('GET', '/api/admin/game/leaderboard/rounds/999999', null, adminTok)).j.error.code, 'ROUND_NOT_FOUND');
  assert.equal((await call('GET', '/api/admin/game/leaderboard/rounds', null, tok)).s, 403, '玩家 token 调管理端口 403');
});

test('管理端 #44 看板：today 口径、进行中轮次、三榜前 5', async () => {
  const d = await call('GET', '/api/admin/game/dashboard?period=today', null, adminTok);
  assert.equal(d.s, 200, JSON.stringify(d.j));
  assert.equal(d.j.period, 'today');
  assert.ok(d.j.players.total >= 1 && d.j.players.new_in_period >= 1, JSON.stringify(d.j.players));
  assert.ok(d.j.online.count >= 1, JSON.stringify(d.j.online));
  assert.equal(d.j.online.window_min, 15);
  assert.ok(typeof d.j.economy.cash_in === 'number' && typeof d.j.economy.vb_out === 'number', JSON.stringify(d.j.economy));
  assert.equal(d.j.rounds.active.id, adminRoundId, JSON.stringify(d.j.rounds));
  assert.ok(Array.isArray(d.j.leaderboard.mall) && d.j.leaderboard.mall.length >= 1, JSON.stringify(d.j.leaderboard));
  assert.equal((await call('GET', '/api/admin/game/dashboard?period=nope', null, adminTok)).j.error.code, 'BAD_PARAM');
});

test('管理端 #41 发放记录：vb-grant 写 note，?ai= 过滤', async () => {
  const g = await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 10, currency: 'vb', note: '测试发放备注', idem_key: idem()}, adminTok);
  assert.equal(g.s, 200, JSON.stringify(g.j));
  const list = await call('GET', `/api/admin/game/grants?user_id=${uid}&currency=vb`, null, adminTok);
  assert.equal(list.s, 200, JSON.stringify(list.j));
  const row = list.j.grants.find(x => x.reason === 'vb_grant_official' && x.amount === 10);
  assert.ok(row, JSON.stringify(list.j.grants.slice(0, 3)));
  assert.equal(row.note, '测试发放备注');
  assert.equal(typeof row.granted_by, 'number');
  const ai1 = await call('GET', `/api/admin/game/grants?user_id=${uid}&ai=1`, null, adminTok);
  assert.equal(ai1.j.grants.length, 0, '真实玩家不在 ai=1 里');
  const ai0 = await call('GET', `/api/admin/game/grants?user_id=${uid}&ai=0`, null, adminTok);
  assert.ok(ai0.j.grants.length >= 1, '真实玩家在 ai=0 里');
});

let rewardsDefaults = null;
test('管理端 #42/#43 档位：读 V6 默认、单榜改、守门 BAD_TIER/VB_TOO_LARGE', async () => {
  const read = await call('GET', '/api/admin/game/leaderboard/rewards', null, adminTok);
  assert.equal(read.s, 200, JSON.stringify(read.j));
  assert.equal(read.j.rewards.mall[0].vb, 100);
  assert.equal(read.j.rewards.popularity[0].vb, 100, '三榜各一套，默认同值');
  assert.equal(read.j.rewards.income[0].vb, 100);
  assert.equal(read.j.defaults.mall[0].vb, 100);
  assert.equal(read.j.rewards.beyond.mall.cash, 10000);
  assert.equal(read.j.updated_at, null, '没改过时 updated_at 为 null');
  rewardsDefaults = read.j.defaults;
  // 单榜改：mall 榜第 1 名钻石 500→400（为后面的快照结算测试留口子）；人气/收益榜不动
  const mallTiers = JSON.parse(JSON.stringify(rewardsDefaults.mall));
  mallTiers[0].diamond = 400;
  const w1 = await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'mall', mall: mallTiers, idem_key: idem()}, adminTok);
  assert.equal(w1.s, 200, JSON.stringify(w1.j));
  assert.equal(w1.j.rewards.mall[0].diamond, 400);
  assert.equal(w1.j.rewards.popularity[0].diamond, 500, '单榜改不动人气榜');
  assert.equal(w1.j.rewards.income[0].diamond, 500, '单榜改不动收益榜');
  assert.equal(w1.j.rewards.friends[0].vb, 100, '单榜改不动 friends');
  // 旧键 public 是单榜别名：只改该榜，不再连带三榜（再改回 400 供结算快照测试用）
  const pubAlias = JSON.parse(JSON.stringify(rewardsDefaults.mall));
  pubAlias[0].diamond = 300;
  const wAlias = await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'mall', public: pubAlias, idem_key: idem()}, adminTok);
  assert.equal(wAlias.j.rewards.mall[0].diamond, 300, '旧键 public 单榜仍可用');
  assert.equal(wAlias.j.rewards.popularity[0].diamond, 500, '旧键 public 不再连带人气榜');
  const wBack400 = await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'mall', mall: mallTiers, idem_key: idem()}, adminTok);
  assert.equal(wBack400.j.rewards.mall[0].diamond, 400);
  // 守门：末档不是 1000
  const bad1 = JSON.parse(JSON.stringify(mallTiers)); bad1[bad1.length - 1].maxRank = 999;
  assert.equal((await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'mall', mall: bad1, idem_key: idem()}, adminTok)).j.error.code, 'BAD_TIER');
  // 守门：含 VB 的档 maxRank 超 50
  const bad2 = JSON.parse(JSON.stringify(mallTiers)); bad2[5].vb = 1;
  assert.equal((await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'mall', mall: bad2, idem_key: idem()}, adminTok)).j.error.code, 'BAD_TIER');
  // 守门：单档 VB 超 100
  const fr = JSON.parse(JSON.stringify(rewardsDefaults.friends)); fr[0].vb = 150;
  assert.equal((await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'friends', friends: fr, idem_key: idem()}, adminTok)).j.error.code, 'VB_TOO_LARGE');
  const frOk = await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'friends', friends: fr, confirm_over_limit: true, idem_key: idem()}, adminTok);
  assert.equal(frOk.s, 200, JSON.stringify(frOk.j));
  // friends 恢复默认（mall 的 400 先留着，给结算快照测试用）
  const frBack = await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'friends', friends: rewardsDefaults.friends, idem_key: idem()}, adminTok);
  assert.equal(frBack.j.rewards.friends[0].vb, 100);
});

test('旧快照展开：public 形状的 rewards_json 读成三榜', async () => {
  const old = {public: rewardsDefaults.mall, friends: rewardsDefaults.friends, beyond: {public: {cash: 10000}, friends: {cash: 1000}}};
  db().prepare('UPDATE game_leaderboard_rounds SET rewards_json=? WHERE id=?').run(JSON.stringify(old), adminRoundId);
  const det = await call('GET', `/api/admin/game/leaderboard/rounds/${adminRoundId}`, null, adminTok);
  assert.equal(det.j.round.rewards_snapshot.mall[0].vb, 100);
  assert.equal(det.j.round.rewards_snapshot.popularity[0].diamond, 500, '旧 public 展开成人气榜');
  assert.equal(det.j.round.rewards_snapshot.income[0].diamond, 500, '旧 public 展开成收益榜');
  assert.equal(det.j.round.rewards_snapshot.beyond.mall.cash, 10000);
  assert.equal(det.j.round.rewards_snapshot.beyond.friends.cash, 1000);
  // 恢复快照为新形状 V6 默认（结算测试要快照钻石 500）
  const cur = JSON.parse(JSON.stringify(rewardsDefaults));
  db().prepare('UPDATE game_leaderboard_rounds SET rewards_json=? WHERE id=?').run(JSON.stringify({mall: cur.mall, popularity: cur.popularity, income: cur.income, friends: cur.friends, beyond: cur.beyond}), adminRoundId);
  const det2 = await call('GET', `/api/admin/game/leaderboard/rounds/${adminRoundId}`, null, adminTok);
  assert.equal(det2.j.round.rewards_snapshot.mall[0].diamond, 500);
});

test('管理端 #45/#46 G1 配置：ai 110、staff 32 人、开关、economy 读写恢复', async () => {
  const all = await call('GET', '/api/admin/game/config', null, adminTok);
  assert.equal(all.s, 200, JSON.stringify(all.j));
  assert.equal(all.j.config.ai.target_count, 110);
  assert.equal(Object.keys(all.j.config.staff).length, 32, '32 名系列人才映射');
  assert.equal(all.j.config.switches.film, true);
  assert.equal(all.j.config.switches.rounds, true);
  assert.equal(all.j.config.economy.grantMaxAmount, 100000);
  const sec = await call('GET', '/api/admin/game/config?section=ai', null, adminTok);
  assert.deepEqual(Object.keys(sec.j.config), ['ai']);
  assert.equal((await call('GET', '/api/admin/game/config?section=nope', null, adminTok)).j.error.code, 'BAD_SECTION');
  const w1 = await call('POST', '/api/admin/game/config', {section: 'ai', key: 'target_count', value: 120, idem_key: idem()}, adminTok);
  assert.equal(w1.s, 200, JSON.stringify(w1.j));
  assert.equal(w1.j.value, 120);
  assert.equal((await call('GET', '/api/admin/game/config?section=ai', null, adminTok)).j.config.ai.target_count, 120);
  await call('POST', '/api/admin/game/config', {section: 'ai', key: 'target_count', value: 110, idem_key: idem()}, adminTok);
  assert.equal((await call('POST', '/api/admin/game/config', {section: 'economy', key: 'nope', value: 1, idem_key: idem()}, adminTok)).j.error.code, 'BAD_CONFIG');
  assert.equal((await call('POST', '/api/admin/game/config', {section: 'ai', key: 'target_count', value: -1, idem_key: idem()}, adminTok)).j.error.code, 'BAD_CONFIG');
  const w2 = await call('POST', '/api/admin/game/config', {section: 'economy', key: 'grantMaxAmount', value: 5, idem_key: idem()}, adminTok);
  assert.equal(w2.s, 200, JSON.stringify(w2.j));
  assert.equal((await call('GET', '/api/admin/game/config?section=economy', null, adminTok)).j.config.economy.grantMaxAmount, 5);
  await call('POST', '/api/admin/game/config', {section: 'economy', key: 'grantMaxAmount', value: 100000, idem_key: idem()}, adminTok);
  const w3 = await call('POST', '/api/admin/game/config', {section: 'switches', key: 'film', value: false, idem_key: idem()}, adminTok);
  assert.equal(w3.s, 200, JSON.stringify(w3.j));
  assert.equal((await call('GET', '/api/admin/game/config?section=switches', null, adminTok)).j.config.switches.film, false);
  await call('POST', '/api/admin/game/config', {section: 'switches', key: 'film', value: true, idem_key: idem()}, adminTok);
});

test('管理端 #47 给道具：单人/守门/补偿原因/通知邮件/幂等/全服', async () => {
  const prof = () => db().prepare('SELECT cash, diamond FROM game_profiles WHERE user_id=?').get(uid);
  const before = prof();
  const r1 = await call('POST', '/api/admin/game/grant-items', {user_id: uid, items: {diamond: 100, cash: 500}, reason: '活动奖励', note: '测试给道具', idem_key: idem()}, adminTok);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  assert.equal(r1.j.granted, 1);
  const after = prof();
  assert.equal(after.diamond, before.diamond + 100);
  assert.equal(after.cash, before.cash + 500);
  const mail = db().prepare("SELECT * FROM game_mail WHERE user_id=? AND title LIKE '官方发放：%' ORDER BY id DESC LIMIT 1").get(uid);
  assert.ok(mail && mail.claimed_at != null, '通知邮件纯通知、claimed_at 置创建时');
  assert.equal(JSON.parse(mail.reward_json || '{}').diamond, undefined);
  const led = db().prepare("SELECT reason, note FROM game_ledger WHERE user_id=? AND ref_id LIKE 'admin:%' ORDER BY id DESC LIMIT 1").get(uid);
  assert.equal(led.reason, 'admin_grant_items');
  assert.equal(led.note, '测试给道具');
  assert.equal((await call('POST', '/api/admin/game/grant-items', {user_id: uid, items: {diamond: 600}, reason: 'x', idem_key: idem()}, adminTok)).j.error.code, 'ITEMS_TOO_LARGE');
  const big = await call('POST', '/api/admin/game/grant-items', {user_id: uid, items: {diamond: 600}, reason: 'x', confirm_over_limit: true, idem_key: idem()}, adminTok);
  assert.equal(big.s, 200, JSON.stringify(big.j));
  assert.equal(prof().diamond, after.diamond + 600);
  const comp = await call('POST', '/api/admin/game/grant-items', {user_id: uid, items: {cash: 100}, reason: 'compensation:测试补偿', idem_key: idem()}, adminTok);
  assert.equal(comp.s, 200, JSON.stringify(comp.j));
  const led2 = db().prepare("SELECT reason FROM game_ledger WHERE user_id=? AND delta_cash=100 ORDER BY id DESC LIMIT 1").get(uid);
  assert.equal(led2.reason, 'compensation');
  const k = idem();
  const once = await call('POST', '/api/admin/game/grant-items', {user_id: uid, items: {cash: 7}, reason: '幂等测试', idem_key: k}, adminTok);
  assert.equal(once.s, 200, JSON.stringify(once.j));
  const cashMid = prof().cash;
  const twice = await call('POST', '/api/admin/game/grant-items', {user_id: uid, items: {cash: 7}, reason: '幂等测试', idem_key: k}, adminTok);
  assert.equal(twice.j.idempotent, true, JSON.stringify(twice.j));
  assert.equal(prof().cash, cashMid, '重放不重复发');
  const all = await call('POST', '/api/admin/game/grant-items', {items: {cash: 10}, reason: '全服测试', idem_key: idem()}, adminTok);
  assert.equal(all.j.granted, db().prepare('SELECT COUNT(*) AS n FROM game_profiles').get().n, JSON.stringify(all.j));
});

test('管理端 #48 发邮件：单人/领奖流水 admin_mail_reward/幂等/全服', async () => {
  const cash0 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const s1 = await call('POST', '/api/admin/game/mail/send', {user_id: uid, title: '测试邮件', body: '内容', rewards: {cash: 777}, idem_key: idem()}, adminTok);
  assert.equal(s1.s, 200, JSON.stringify(s1.j));
  assert.equal(s1.j.count, 1);
  assert.equal(s1.j.mail_ids.length, 1);
  const mid = s1.j.mail_ids[0];
  const claim = await call('POST', '/api/game/mail/claim', {mail_id: mid, idem_key: idem()}, tok);
  assert.equal(claim.s, 200, JSON.stringify(claim.j));
  assert.equal(claim.j.reward.cash, 777);
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash, cash0 + 777);
  const led = db().prepare("SELECT reason FROM game_ledger WHERE ref_id=? AND delta_cash=777").get(`mail:${mid}`);
  assert.equal(led.reason, 'admin_mail_reward', '管理端邮件领奖流水原因');
  assert.equal((await call('POST', '/api/admin/game/mail/send', {user_id: uid, items: {}, title: 'x', body: 'y', rewards: {diamond: 600}, idem_key: idem()}, adminTok)).j.error.code, 'ITEMS_TOO_LARGE');
  const k = idem();
  const a = await call('POST', '/api/admin/game/mail/send', {user_id: uid, title: '幂等邮件', body: '内容', idem_key: k}, adminTok);
  assert.equal(a.s, 200, JSON.stringify(a.j));
  const b = await call('POST', '/api/admin/game/mail/send', {user_id: uid, title: '幂等邮件', body: '内容', idem_key: k}, adminTok);
  assert.equal(b.j.idempotent, true, JSON.stringify(b.j));
  assert.deepEqual(b.j.mail_ids, a.j.mail_ids);
  const all = await call('POST', '/api/admin/game/mail/send', {title: '全服邮件', body: '内容', idem_key: idem()}, adminTok);
  assert.equal(all.j.count, db().prepare('SELECT COUNT(*) AS n FROM game_profiles').get().n, JSON.stringify(all.j));
});

test('管理端 #49–#53 公告：发布/玩家读/改/撤回，草稿玩家看不到', async () => {
  const c1 = await call('POST', '/api/admin/game/announcements', {title: '测试公告', body: '内容', idem_key: idem()}, adminTok);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.status, 'published');
  const aid = c1.j.announcement_id;
  const pr1 = await call('GET', '/api/game/announcements', null, tok);
  assert.ok(pr1.j.announcements.some(a => a.announcement_id === aid), JSON.stringify(pr1.j.announcements));
  const c2 = await call('POST', '/api/admin/game/announcements', {title: '草稿公告', body: '内容', status: 'draft', idem_key: idem()}, adminTok);
  const pr2 = await call('GET', '/api/game/announcements', null, tok);
  assert.ok(!pr2.j.announcements.some(a => a.announcement_id === c2.j.announcement_id), '草稿玩家看不到');
  const up = await call('POST', `/api/admin/game/announcements/${aid}`, {title: '测试公告改', idem_key: idem()}, adminTok);
  assert.equal(up.s, 200, JSON.stringify(up.j));
  const li = await call('GET', '/api/admin/game/announcements?status=published', null, adminTok);
  assert.ok(li.j.announcements.some(a => a.announcement_id === aid && a.title === '测试公告改'), JSON.stringify(li.j.announcements));
  const rt = await call('POST', `/api/admin/game/announcements/${aid}/retract`, {idem_key: idem()}, adminTok);
  assert.equal(rt.j.status, 'retracted');
  const pr3 = await call('GET', '/api/game/announcements', null, tok);
  assert.ok(!pr3.j.announcements.some(a => a.announcement_id === aid), '撤回后玩家看不到');
  assert.equal((await call('POST', '/api/admin/game/announcements/999999/retract', {idem_key: idem()}, adminTok)).j.error.code, 'ANNOUNCEMENT_NOT_FOUND');
});

test('管理端 #54–#55 玩家列表/详情', async () => {
  const li = await call('GET', '/api/admin/game/players?q=game_user1', null, adminTok);
  assert.equal(li.s, 200, JSON.stringify(li.j));
  const me = li.j.players.find(p => p.user_id === uid);
  assert.ok(me, JSON.stringify(li.j.players));
  assert.equal(me.status, 'active');
  assert.equal(me.level, db().prepare('SELECT level FROM game_profiles WHERE user_id=?').get(uid).level);
  const det = await call('GET', `/api/admin/game/players/${uid}`, null, adminTok);
  assert.equal(det.s, 200, JSON.stringify(det.j));
  assert.equal(det.j.level, db().prepare('SELECT level FROM game_profiles WHERE user_id=?').get(uid).level);
  assert.equal(det.j.shops_count, db().prepare('SELECT COUNT(*) AS n FROM game_shops WHERE user_id=?').get(uid).n);
  assert.ok(det.j.staff_count >= 1);
  assert.equal(det.j.banned, null);
  assert.equal(typeof det.j.total_earned, 'number');
  assert.equal((await call('GET', '/api/admin/game/players/999999', null, adminTok)).j.error.code, 'USER_NOT_FOUND');
});

test('管理端 #56–#57 封禁：游戏口 403 ACCOUNT_BANNED、VEXO 登录不受影响、解封恢复', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_ban1', email: 'ban1@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok2 = reg.j.token, uid2 = reg.j.user.id;
  assert.equal((await call('POST', `/api/admin/game/players/${uid2}/ban`, {idem_key: idem()}, adminTok)).j.error.code, 'BAD_PARAM', 'reason 必填');
  const ban = await call('POST', `/api/admin/game/players/${uid2}/ban`, {reason: '测试封禁', idem_key: idem()}, adminTok);
  assert.equal(ban.s, 200, JSON.stringify(ban.j));
  assert.equal(ban.j.status, 'banned');
  assert.equal(ban.j.banned_until, null, '不传天数 = 永久');
  const blocked = await call('GET', '/api/game/profile', null, tok2);
  assert.equal(blocked.s, 403, JSON.stringify(blocked.j));
  assert.equal(blocked.j.error.code, 'ACCOUNT_BANNED');
  assert.equal(blocked.j.error.reason, '测试封禁');
  const blockedBp = await call('GET', '/api/game/backpack', null, tok2);
  assert.equal(blockedBp.s, 403, JSON.stringify(blockedBp.j));
  assert.equal(blockedBp.j.error.code, 'ACCOUNT_BANNED', '新口背包也被封禁拦住');
  const me = await call('GET', '/api/me', null, tok2);
  assert.equal(me.s, 200, 'VEXO 登录本身不受影响');
  const li = await call('GET', '/api/admin/game/players?status=banned', null, adminTok);
  assert.ok(li.j.players.some(p => p.user_id === uid2), '封禁列表里有他');
  const un = await call('POST', `/api/admin/game/players/${uid2}/unban`, {idem_key: idem()}, adminTok);
  assert.equal(un.j.status, 'active');
  assert.equal((await call('GET', '/api/game/profile', null, tok2)).s, 200, '解封后游戏口恢复');
});

test('管理端 #58 AI 账号 + #59 操作日志', async () => {
  const ai = await call('GET', '/api/admin/game/ai-accounts', null, adminTok);
  assert.equal(ai.s, 200, JSON.stringify(ai.j));
  assert.ok(Array.isArray(ai.j.accounts) && typeof ai.j.total === 'number', JSON.stringify(ai.j));
  assert.ok(!ai.j.accounts.some(a => a.user_id === uid), '真实玩家不在 AI 列表里');
  const logs = await call('GET', '/api/admin/game/logs?action=admin.game.grant', null, adminTok);
  assert.equal(logs.s, 200, JSON.stringify(logs.j));
  assert.ok(logs.j.total >= 1 && logs.j.logs.length >= 1, JSON.stringify(logs.j));
  assert.equal(logs.j.logs[0].action, 'admin.game.grant');
  assert.equal(typeof logs.j.logs[0].admin_id, 'number');
  assert.ok(logs.j.logs[0].created_at > 0);
});

test('管理端 #37–#40 礼包码：建码/守门/自动生成/列表导出/详情/作废', async () => {
  const c1 = await call('POST', '/api/admin/game/gift-codes', {code: 'ABCDEF', rewards: {diamond: 100, cash: 1000}, max_uses: 10, idem_key: idem()}, adminTok);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.code, 'ABCDEF');
  assert.equal(c1.j.status, 'active');
  assert.equal(c1.j.used_count, 0);
  assert.equal(c1.j.per_user_limit, 1);
  assert.equal((await call('POST', '/api/admin/game/gift-codes', {code: 'ABCDEF', rewards: {}, idem_key: idem()}, adminTok)).j.error.code, 'CODE_EXISTS');
  assert.equal((await call('POST', '/api/admin/game/gift-codes', {code: 'BAD!', rewards: {}, idem_key: idem()}, adminTok)).j.error.code, 'BAD_CODE');
  assert.equal((await call('POST', '/api/admin/game/gift-codes', {code: 'OOOOOO', rewards: {}, idem_key: idem()}, adminTok)).j.error.code, 'BAD_CODE', '字母含 O');
  assert.equal((await call('POST', '/api/admin/game/gift-codes', {code: 'GHIJKL', rewards: {diamond: 600}, idem_key: idem()}, adminTok)).j.error.code, 'CODE_REWARD_TOO_LARGE');
  const big = await call('POST', '/api/admin/game/gift-codes', {code: 'GHJKMP', rewards: {diamond: 600}, confirm_over_limit: true, idem_key: idem()}, adminTok);
  assert.equal(big.s, 200, JSON.stringify(big.j));
  const auto6 = await call('POST', '/api/admin/game/gift-codes', {rewards: {cash: 100}, idem_key: idem()}, adminTok);
  assert.match(auto6.j.code, /^[A-HJ-KM-NP-Z2-9]{6}$/, JSON.stringify(auto6.j));
  assert.equal(auto6.j.expires_at, null, '无过期 = 6 位通用码');
  const auto8 = await call('POST', '/api/admin/game/gift-codes', {rewards: {cash: 100}, expires_at: Date.now() + 86400000, idem_key: idem()}, adminTok);
  assert.match(auto8.j.code, /^[A-HJ-KM-NP-Z2-9]{8}$/, JSON.stringify(auto8.j));
  const li = await call('GET', '/api/admin/game/gift-codes?q=ABC', null, adminTok);
  assert.ok(li.j.codes.some(c => c.code === 'ABCDEF'), JSON.stringify(li.j.codes));
  const csv = await call('GET', '/api/admin/game/gift-codes?format=csv', null, adminTok);
  assert.equal(csv.j.format, 'csv');
  assert.ok(csv.j.csv.startsWith('code,rewards,max_uses,used_count,per_user_limit,expires_at,status,note,created_by,created_at'), csv.j.csv.slice(0, 120));
  assert.ok(csv.j.csv.includes('ABCDEF'));
  const det = await call('GET', '/api/admin/game/gift-codes/ABCDEF', null, adminTok);
  assert.equal(det.s, 200, JSON.stringify(det.j));
  assert.deepEqual(det.j.claims, []);
  assert.equal(det.j.claims_total, 0);
  assert.equal((await call('GET', '/api/admin/game/gift-codes/ZZZZZZ', null, adminTok)).j.error.code, 'CODE_NOT_FOUND');
  const inv = await call('POST', '/api/admin/game/gift-codes/ABCDEF/invalidate', {idem_key: idem()}, adminTok);
  assert.equal(inv.j.status, 'invalidated');
  assert.ok(inv.j.invalidated_at > 0);
  const inv2 = await call('POST', '/api/admin/game/gift-codes/ABCDEF/invalidate', {idem_key: idem()}, adminTok);
  assert.equal(inv2.j.idempotent, true, '重复作废返回当前状态');
  assert.equal((await call('GET', '/api/admin/game/gift-codes/ABCDEF', null, adminTok)).j.status, 'invalidated');
});

test('功能开关：rounds 关 → 开轮 403 FEATURE_DISABLED；series_events 关 → 领奖 SERIES_EVENT_CLOSED', async () => {
  await call('POST', '/api/admin/game/config', {section: 'switches', key: 'rounds', value: false, idem_key: idem()}, adminTok);
  const blocked = await call('POST', '/api/admin/game/leaderboard/start-round', {boards: ['mall'], idem_key: idem()}, adminTok);
  assert.equal(blocked.s, 403, JSON.stringify(blocked.j));
  assert.equal(blocked.j.error.code, 'FEATURE_DISABLED');
  await call('POST', '/api/admin/game/config', {section: 'switches', key: 'rounds', value: true, idem_key: idem()}, adminTok);
  await call('POST', '/api/admin/game/config', {section: 'switches', key: 'series_events', value: false, idem_key: idem()}, adminTok);
  const sid = GAME_CONFIG.seriesConfig[0].id;
  const closed = await call('POST', '/api/game/series/event/claim', {series_id: sid, idem_key: idem()}, tok);
  assert.equal(closed.j.error.code, 'SERIES_EVENT_CLOSED', JSON.stringify(closed.j));
  await call('POST', '/api/admin/game/config', {section: 'switches', key: 'series_events', value: true, idem_key: idem()}, adminTok);
});

test('管理端 #36 手动结算：按开轮快照发奖（不受 #43 事后改档影响）、重放幂等', async () => {
  const before = db().prepare('SELECT COUNT(*) AS n FROM game_mail WHERE round_id=?').get(adminRoundId).n;
  assert.equal(before, 0, '结算前该轮没发过邮件');
  const k = idem();
  const s1 = await call('POST', `/api/admin/game/leaderboard/rounds/${adminRoundId}/settle`, {idem_key: k}, adminTok);
  assert.equal(s1.s, 200, JSON.stringify(s1.j));
  assert.equal(s1.j.settled, true);
  assert.ok(s1.j.mails_issued >= 1, JSON.stringify(s1.j));
  const mailed = db().prepare('SELECT COUNT(*) AS n FROM game_mail WHERE round_id=?').get(adminRoundId).n;
  assert.equal(mailed, s1.j.mails_issued, '邮件数与返回一致');
  const first = db().prepare('SELECT reward_json FROM game_mail WHERE round_id=? ORDER BY id ASC LIMIT 1').get(adminRoundId);
  assert.equal(JSON.parse(first.reward_json).diamond, 500, '第 1 名钻石仍是快照的 500，不是 #43 事后改的 400');
  const s2 = await call('POST', `/api/admin/game/leaderboard/rounds/${adminRoundId}/settle`, {idem_key: k}, adminTok);
  assert.equal(s2.j.idempotent, true, JSON.stringify(s2.j));
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_mail WHERE round_id=?').get(adminRoundId).n, mailed, '重放不重复发邮件');
  const det = await call('GET', `/api/admin/game/leaderboard/rounds/${adminRoundId}`, null, adminTok);
  assert.equal(det.j.settlement.mails_issued, mailed);
  assert.equal(det.j.settlement.per_board[0].board, 'mall');
  assert.equal(det.j.settlement.per_board[0].mails_issued, mailed);
  assert.equal((await call('POST', '/api/admin/game/leaderboard/rounds/999999/settle', {idem_key: idem()}, adminTok)).j.error.code, 'ROUND_NOT_FOUND');
  // 档位恢复 V6 默认（新键）；旧键 public 在 all 分支一次写三榜（旧管理端兼容）
  const back = await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'all', mall: rewardsDefaults.mall, popularity: rewardsDefaults.popularity, income: rewardsDefaults.income, friends: rewardsDefaults.friends, beyond: rewardsDefaults.beyond, idem_key: idem()}, adminTok);
  assert.equal(back.j.rewards.mall[0].diamond, 500, '档位已恢复默认');
  assert.equal(back.j.rewards.popularity[0].diamond, 500);
  assert.equal(back.j.rewards.income[0].diamond, 500);
  const legacyAll = await call('POST', '/api/admin/game/leaderboard/rewards', {board: 'all', public: rewardsDefaults.mall, friends: rewardsDefaults.friends, beyond: rewardsDefaults.beyond, idem_key: idem()}, adminTok);
  assert.equal(legacyAll.j.rewards.mall[0].diamond, 500, '旧 all 写法仍可用');
  assert.equal(legacyAll.j.rewards.popularity[0].diamond, 500, '旧 all 写法一次写三榜');
  assert.equal(legacyAll.j.rewards.income[0].diamond, 500);
});

test('背包 GET /api/game/backpack：52 项定表 + 实时数量 + 锁定格 + 盲盒/称号', async () => {
  const bp = await call('GET', '/api/game/backpack', null, tok);
  assert.equal(bp.s, 200, JSON.stringify(bp.j));
  assert.equal(bp.j.materials.length, 52, '定表 52 项（50 项 + 阅历卡 2 种 V3 §15）');
  const byKey = Object.fromEntries(bp.j.materials.map(m => [m.key, m]));
  for (const k of ['lottery_ticket', 'star_shard', 'freshness', 'partner_exp', 'aptitude_exp', 'war_coin']) assert.ok(byKey[k], k);
  for (const k of ['challenge_card', 'renovation_blueprint', 'hire_notice', 'film_roll', 'outfit_low', 'fish_small', 'gift_pack_small', 'banquet_coin']) assert.ok(byKey[k], '商城新增材料 ' + k);
  assert.equal(byKey.banquet_coin.locked, true);
  assert.equal(byKey.banquet_coin.lock_text, '30级开');
  assert.equal(byKey.lottery_ticket.count, db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, 'lottery_ticket')?.count || 0);
  assert.equal(byKey.club_coin.locked, true);
  assert.equal(byKey.club_coin.lock_text, '未解锁');
  assert.equal(byKey.war_coin.locked, true);
  assert.equal(byKey.war_coin.lock_text, '3名人才开');
  assert.ok(byKey.lottery_ticket.icon && byKey.lottery_ticket.desc !== undefined, 'view 要 icon/desc');
  assert.ok(Array.isArray(bp.j.blindbox_items) && Array.isArray(bp.j.titles));
  // 反馈 #3 ②：背包加 cards（与 state().gacha.cards 同形）；3 卡不进 materialDefs（materials 定表仍 49 项）
  assert.deepEqual(bp.j.cards, {starlight_card: 0, charm_card: 0, hr_card: 0}, '新号 3 卡全 0');
  grantMat(uid, 'starlight_card', 2); grantMat(uid, 'charm_card', 1);
  const bp2 = await call('GET', '/api/game/backpack', null, tok);
  assert.deepEqual(bp2.j.cards, {starlight_card: 2, charm_card: 1, hr_card: 0}, '发卡后 cards 同步');
  assert.equal(bp2.j.materials.length, 52, '发卡不进定表，仍 52 项');
});

test('TEST-006 星光碎片统一键：授 1 个 star_shard 后背包必须显示（旧键 starlight_fragment 曾导致背包看不见）', async () => {
  const {tok: tokT6, uid: uidT6} = await regUser(100);
  await call('GET', '/api/game/profile', null, tokT6);
  grantMat(uidT6, 'star_shard', 1); // 模拟每日任务 random_material 抽中星光碎片
  const bp = await call('GET', '/api/game/backpack', null, tokT6);
  assert.equal(bp.s, 200, JSON.stringify(bp.j));
  const byKey = Object.fromEntries(bp.j.materials.map(m => [m.key, m]));
  assert.ok(byKey.star_shard, '背包定表必须含 star_shard');
  assert.equal(byKey.star_shard.count, 1, '授 1 个背包就该显示 1 个');
  assert.equal(byKey.star_shard.name, '星光碎片');
  assert.ok(!byKey.starlight_fragment, '旧键 starlight_fragment 不得再出现');
});

test('商场 GET /api/game/mall：#19 读口，人气实时算、升级费按当前收益', async () => {
  const st = await call('GET', '/api/game/state', null, tok);
  const epsTotal = st.j.shops.reduce((a, s) => a + (s.eps_per_sec || 0), 0);
  const m = await call('GET', '/api/game/mall', null, tok);
  assert.equal(m.s, 200, JSON.stringify(m.j));
  assert.equal(m.j.mall_level, 1);
  assert.equal(m.j.popularity_cap, 100000);
  assert.equal(m.j.shop_limit, 6);
  assert.equal(m.j.shop_limit_defined, 20, '已定义店 20 家（2026-12-03 20 店全上）');
  assert.equal(m.j.income_bonus_pct, 1, '商场等级 ×1% 进 eps（商场升级 V1，主聊 2026-12-02 22:23 定）');
  const pop = db().prepare(`SELECT (SELECT COALESCE(SUM(level),0)*2000 FROM game_shops WHERE user_id=?) + (SELECT COUNT(*)*5000 FROM game_staff WHERE user_id=?) + (SELECT COALESCE(SUM(charm),0) FROM game_artists WHERE user_id=?) AS p`).get(uid, uid, uid).p;
  assert.equal(m.j.popularity, pop, '人气与库里实时算的一致');
  assert.equal(m.j.upgrade.cash_cost, Math.ceil(epsTotal * 60 * 60), '升级费 = 全店每分钟收益 × 60 分钟');
  assert.equal(m.j.upgrade.diamond_cost, 0, 'Lv.1–9 钻石 0');
  assert.equal(m.j.upgrade.popularity_required, 50000);
  const prof = db().prepare('SELECT cash, diamond FROM game_profiles WHERE user_id=?').get(uid);
  assert.equal(m.j.upgrade.can_upgrade, Math.min(pop, 100000) >= 50000 && prof.cash >= m.j.upgrade.cash_cost && prof.diamond >= 0);
});

test('关卡 GET /api/game/levels：单厂初始态 + 公式值', async () => {
  // 用新号测初始态：共享号在买卡测试里已开年卡，levels() 会自动研发按压，presses 不再是 0
  const {tok: tokL} = await regUser(111);
  await call('GET', '/api/game/profile', null, tokL);
  const lv = await call('GET', '/api/game/levels', null, tokL);
  assert.equal(lv.s, 200, JSON.stringify(lv.j));
  assert.deepEqual(lv.j.research, []);
  assert.equal(lv.j.factories.length, 1);
  const f = lv.j.factories[0];
  assert.equal(f.factory_key, 'factory_1');
  assert.equal(f.name, '生鲜食品厂');
  assert.equal(f.level, 1);
  assert.equal(f.presses, 0);
  assert.equal(f.presses_per_level, 120);
  assert.equal(f.income_per_sec, 2);
  assert.equal(f.next_press_cost, 1);
  assert.equal(f.level_total_cost, 834);
  assert.equal(f.state, 'open');
  assert.equal(f.accrued_cash, undefined, '工厂单独的待收池已去掉（2026-12-02 用户定），收入进总 eps、只走主收取');
});

test('工厂收入进总收入（2026-12-02 用户定）：自动入账——工厂 2/秒进总 eps，离线/在线都按总 eps 结，不再单设待收池', async () => {
  // levels/collect 路由不存在了（旧客户端调它会 404）
  const gone = await call('POST', '/api/game/levels/collect', {idem_key: idem()}, tok);
  assert.equal(gone.s, 404, JSON.stringify(gone.j));
  // state() 总收入 = 店铺 + 工厂（工厂 2/秒 × 1 级），工厂待收恒 0
  await call('GET', '/api/game/levels', null, tok); // 确保工厂行存在
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.equal(st.j.factory_eps_per_sec, 2, '工厂 2/秒 × 1 级');
  assert.equal(st.j.factory_accrued_cash, 0, '待收池已废，恒 0');
  const shopEps = st.j.shops.reduce((a, s) => a + (s.eps_per_sec || 0), 0);
  assert.ok(Math.abs(st.j.total_eps_per_sec - (shopEps + 2)) < 1e-9, '总收入 = 店铺 + 工厂: ' + JSON.stringify({total: st.j.total_eps_per_sec, shopEps}));
  // 旧工厂待收迁移：last_collect_at 拨回 1h、last_seen_at 置当前，profile() 一次性把 [last_collect_at, last_seen_at] 的 7200 并入
  // 结算 <1s 早退会跳过迁移：last_seen_at 拨回 2s（过 1s 门槛），last_collect_at 与它同锚点 -1h，迁移工厂恰好 7200
  const t0 = Date.now() - 2000;
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(t0, uid);
  db().prepare('UPDATE game_levels SET last_collect_at=? WHERE user_id=? AND factory_key=?').run(t0 - 3600 * 1000, uid, 'factory_1');
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const pr = await call('GET', '/api/game/profile', null, tok);
  assert.equal(pr.j.offline.migrated_cash, 7200, JSON.stringify(pr.j.offline));
  // 窗口收入不拿 total_eps 推：有店货架为空（state 计 eps、结算 0 收入），只断言响应自洽——
  // 迁移精确 7200、窗口 >0、入账数 = 报告的离线收入（窗口精确值由下面的 pr2 1h 窗口断言覆盖）
  assert.ok(pr.j.offline.cash > 7200, '迁移 7200 + 2s 窗口收入应 > 7200' + JSON.stringify(pr.j.offline));
  assert.equal(pr.j.cash - cashBefore, pr.j.offline.cash, '结算入账 = 报告的离线收入' + JSON.stringify(pr.j));
  // 窗口收入也走同一结算：last_seen_at 拨回 1h，profile() 的 factory_1 项 = 7200
  const st2 = await call('GET', '/api/game/state', null, tok);
  const epsFF = st2.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  // 快餐货架先补满 12h：不然 take 受货架余量卡（余量在 3600s 边界附近抖，±1 断言会随机红）
  db().prepare('UPDATE game_shop_stock SET stock_hours=12 WHERE user_id=? AND shop_key=?').run(uid, 'fastfood');
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - 3600 * 1000, uid);
  const pr2 = await call('GET', '/api/game/profile', null, tok);
  // 年卡仍有效（赠礼测试买过年卡）：窗口结算 ×1.2，工厂 2×3600×1.2=8640（工厂不吃加速 ×2）；
  // 加速卡仍在有效期内且 created_at 被拨回 1h，整窗重叠 ×2，快餐 = eps×3600×1.2×2。
  // 与 x2 测试同款：DB 拨表到调用之间有几毫秒，窗口是 3600s + δ，eps×2.4×δ 在毫秒级就超 ±1，
  // 所以用 [3600, 3601] 区间（快餐）、[8640, 8642] 区间（工厂），不钉精确值。
  const ff2 = pr2.j.offline.per_shop.find(s => s.shop_key === 'fastfood').cash;
  assert.ok(ff2 >= Math.floor(epsFF * 3600 * 1.2 * 2) && ff2 <= Math.floor(epsFF * 3601 * 1.2 * 2), `快餐 1h 窗口应为 eps×3600×1.2×2 ± 1s 余量，实测 ${ff2}` + JSON.stringify(pr2.j.offline));
  const fac2 = pr2.j.offline.per_shop.find(s => s.shop_key === 'factory_1').cash;
  assert.ok(fac2 >= 8640 && fac2 <= 8642, `工厂 1h 窗口应为 8640 ± 1s 余量，实测 ${fac2}` + JSON.stringify(pr2.j.offline));
  // collect 口已退役：刚结过，再调只回 0 + deprecated
  const c1 = await call('POST', '/api/game/collect', {idem_key: idem(), shop_key: 'all'}, tok);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.deprecated, true);
  assert.equal(c1.j.collected_cash, 0, '刚结过，无新收入');
});

test('影视城 GET /api/game/film：开局送安琪（1 档新人、魅力 0）；艺人行含档位名/星级/作品数', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_film1', email: 'film1@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tokF = reg.j.token, uidF = reg.j.user.id;
  const empty = await call('GET', '/api/game/film', null, tokF);
  assert.equal(empty.s, 200, JSON.stringify(empty.j));
  assert.deepEqual(empty.j.artists, [{artist_key: 'anqi', charm: 0, name: '安琪', stars: 0, tier: 1, tier_name: '新人', works_count: 0}]);
  assert.deepEqual(empty.j.works, []);
  db().prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)').run(uidF, 'suke', 2, 300, 'test', Date.now());
  const f = await call('GET', '/api/game/film', null, tokF);
  assert.equal(f.j.artists.length, 2);
  const suke = f.j.artists.find(a => a.artist_key === 'suke');
  assert.equal(suke.name, '苏可');
  assert.equal(suke.tier, 2);
  assert.equal(suke.tier_name, '新锐');
  assert.equal(suke.charm, 300);
  assert.equal(suke.stars, 2, '300 魅力 = 2 星');
  assert.equal(suke.works_count, 0);
});

test('拍戏 shoot：单艺人小成本收入公式 + 魅力得数 + 幂等 + 错码', async () => {
  const tokF = (await call('POST', '/api/auth/login', {account: 'film1@x.test', password: 'Passw0rd123'})).j.token;
  const uidF = db().prepare('SELECT id FROM users WHERE email=?').get('film1@x.test').id;
  // P1 ③ 起拍戏耗胶卷 ×1：本文件 4 次成功拍戏（s1/s2/大制作/开关恢复后），先发 10 张
  db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uidF, 'film_roll', 10);
  // 开局送的安琪会进配角随机池，先删掉，保证“单艺人、无配角”的前提
  db().prepare('DELETE FROM game_artists WHERE user_id=? AND artist_key=?').run(uidF, 'anqi');
  // 苏可 2 档 300 魅力 2 星，无配角：300×2×2×1.0×1.0×1.0×10 = 12,000，部门默认 1 级 +7%（宣传 5% + 剪辑 2%）→ 12,840（档位效果只用序号，不乘 filmBonusPct）；魅力 +10+10×2 = 30
  // 自动入账：先锚定 last_seen_at，否则 shoot 调用的 gameAuth 会先结几毫秒收入，现金断言就不再精确
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now(), uidF);
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uidF).cash;
  const k = idem();
  const s1 = await call('POST', '/api/game/film/shoot', {artist_key: 'suke', idem_key: k}, tokF);
  assert.equal(s1.s, 200, JSON.stringify(s1.j));
  assert.equal(s1.j.work.stars, 2);
  assert.equal(s1.j.work.income, 12840, JSON.stringify(s1.j));
  assert.equal(s1.j.dept_bonus_pct, 7, '部门默认 1 级：小成本 +7%');
  assert.equal(s1.j.work.charm_gained, 30);
  assert.deepEqual(s1.j.work.supporting, []);
  assert.equal(s1.j.cash, cashBefore + 12840);
  assert.equal(db().prepare('SELECT charm FROM game_artists WHERE user_id=? AND artist_key=?').get(uidF, 'suke').charm, 330);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_works WHERE user_id=?").get(uidF).n, 1);
  const led = db().prepare("SELECT * FROM game_ledger WHERE user_id=? AND reason='film_shoot' ORDER BY id DESC LIMIT 1").get(uidF);
  assert.equal(led.delta_cash, 12840, JSON.stringify(led));
  const s1r = await call('POST', '/api/game/film/shoot', {artist_key: 'suke', idem_key: k}, tokF);
  assert.equal(s1r.j.work.work_id, s1.j.work.work_id, '重放返回同一作品');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_works WHERE user_id=?").get(uidF).n, 1, '重放不重复拍片');
  assert.equal((await call('POST', '/api/game/film/shoot', {artist_key: 'suke', script_key: 'epic', idem_key: idem()}, tokF)).j.error.code, 'BAD_SCRIPT');
  assert.equal((await call('POST', '/api/game/film/shoot', {artist_key: 'nobody', idem_key: idem()}, tokF)).j.error.code, 'ARTIST_NOT_OWNED');
  assert.equal((await call('POST', '/api/game/film/shoot', {artist_key: 'suke'}, tokF)).j.error.code, 'BAD_IDEM_KEY');
  // 第二部：魅力 330 仍 2 星，收入 330×2×2×10 = 13,200，+7% → 14,124
  const s2 = await call('POST', '/api/game/film/shoot', {artist_key: 'suke', idem_key: idem()}, tokF);
  assert.equal(s2.j.work.income, 14124, JSON.stringify(s2.j));
  assert.equal(s2.j.cash, cashBefore + 12840 + 14124);
  const f = await call('GET', '/api/game/film', null, tokF);
  assert.equal(f.j.artists.find(a => a.artist_key === 'suke').works_count, 2);
  assert.equal(f.j.works.length, 2);
  assert.equal(f.j.works[0].work_id, s2.j.work.work_id, '作品最新在前');
});

test('拍戏 shoot：殿堂 8 星大制作 + 2 配角，收入按 V1.2 公式（不乘拍戏加成）', async () => {
  const tokF = (await call('POST', '/api/auth/login', {account: 'film1@x.test', password: 'Passw0rd123'})).j.token;
  const uidF = db().prepare('SELECT id FROM users WHERE email=?').get('film1@x.test').id;
  // 开局送的安琪会进配角随机池，先删掉，保证配角池只有苏可+秦雪、结果确定
  db().prepare('DELETE FROM game_artists WHERE user_id=? AND artist_key=?').run(uidF, 'anqi');
  db().prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)').run(uidF, 'qinxue', 2, 300, 'test', Date.now());
  db().prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)').run(uidF, 'tianxinyue', 8, 10000, 'test', Date.now());
  // 10,000 魅力 × 8 档 × 8 星 × 大制作 2.0 × 2 配角 1.2 × 票房 10 = 15,360,000（才艺 0），部门默认 1 级 +7%（美工 5% + 剪辑 2%）→ 16,435,200；
  // V1.2 算例 5 同条件才艺 10 时 ×1.5 = 23,040,000（准数）；filmBonusPct 不乘
  const s = await call('POST', '/api/game/film/shoot', {artist_key: 'tianxinyue', script_key: 'big', idem_key: idem()}, tokF);
  assert.equal(s.s, 200, JSON.stringify(s.j));
  assert.equal(s.j.work.stars, 8, '10,000 魅力 = 8 星');
  assert.equal(s.j.work.income, 16435200, JSON.stringify(s.j));
  assert.equal(s.j.dept_bonus_pct, 7, '大制作部门加成 +7%');
  assert.equal(s.j.work.charm_gained, 90);
  assert.equal(s.j.work.supporting.length, 2);
  assert.deepEqual(new Set(s.j.work.supporting), new Set(['suke', 'qinxue']));
});

test('艺人店铺加成进 eps：无艺人 0.55243925，有 2 档艺人 +2% → 0.56310925', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_film2', email: 'film2@x.test', password: 'Passw0rd123'});
  const tok2 = reg.j.token, uid2 = reg.j.user.id;
  const st0 = await call('GET', '/api/game/state', null, tok2);
  const eps0 = st0.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.ok(Math.abs(eps0 - (30 + st0.j.total_ability / 1000) / 60 * (1 + 0.0255 + 0.01)) < 1e-9, `无艺人快餐 eps ${eps0}`);
  db().prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)').run(uid2, 'suke', 2, 300, 'test', Date.now());
  const st1 = await call('GET', '/api/game/state', null, tok2);
  const eps1 = st1.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.ok(Math.abs(eps1 - (30 + st1.j.total_ability / 1000) / 60 * (1 + 0.0255 + 0.01 + 0.02)) < 1e-9, `2 档艺人快餐 eps ${eps1}`);
});

test('艺人晋升 promote：四条件缺一不可；成功扣星光 + 钞票、升一档；满级拒绝', async () => {
  const tokF = (await call('POST', '/api/auth/login', {account: 'film1@x.test', password: 'Passw0rd123'})).j.token;
  const uidF = db().prepare('SELECT id FROM users WHERE email=?').get('film1@x.test').id;
  // 苏可现 2 档、魅力 360（300+30+30）、2 部 2 星作品；升 3 档要魅力 800 + 3 部 3 星 + 星光 200 + 钞票 100,000；
  // 先把上一测试殿堂大制作的 1,536 万钞票清 0，保证四项全缺
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(0, uidF);
  const no = await call('POST', '/api/game/film/promote', {artist_key: 'suke', idem_key: idem()}, tokF);
  assert.equal(no.j.error.code, 'PROMOTE_NOT_ELIGIBLE', JSON.stringify(no.j));
  assert.ok(no.j.error.missing.charm && no.j.error.missing.works && no.j.error.missing.starlight && no.j.error.missing.cash, JSON.stringify(no.j.error));
  assert.equal((await call('POST', '/api/game/film/promote', {artist_key: 'nobody', idem_key: idem()}, tokF)).j.error.code, 'ARTIST_NOT_OWNED');
  db().prepare('UPDATE game_artists SET charm=? WHERE user_id=? AND artist_key=?').run(800, uidF, 'suke');
  for (let i = 0; i < 3; i++) {
    db().prepare('INSERT INTO game_works(user_id,artist_key,script_key,stars,income,charm_gained,supporting_json,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(uidF, 'suke', 'small', 3, 1000, 10, '[]', 'test-work-' + i, Date.now());
  }
  db().prepare('INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?)').run(uidF, 'star_shard', 200);
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(100000, uidF);
  const k = idem();
  const p1 = await call('POST', '/api/game/film/promote', {artist_key: 'suke', idem_key: k}, tokF);
  assert.equal(p1.s, 200, JSON.stringify(p1.j));
  assert.equal(p1.j.tier, 3);
  assert.equal(p1.j.tier_name, '明星');
  assert.equal(db().prepare('SELECT tier FROM game_artists WHERE user_id=? AND artist_key=?').get(uidF, 'suke').tier, 3);
  assert.equal(db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uidF, 'star_shard').count, 0, '星光已扣');
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uidF).cash, 0, '钞票已扣');
  const p1r = await call('POST', '/api/game/film/promote', {artist_key: 'suke', idem_key: k}, tokF);
  assert.equal(p1r.j.tier, 3, '重放仍 3 档');
  assert.equal(db().prepare('SELECT tier FROM game_artists WHERE user_id=? AND artist_key=?').get(uidF, 'suke').tier, 3, '重放不重复升档');
  db().prepare('UPDATE game_artists SET tier=? WHERE user_id=? AND artist_key=?').run(11, uidF, 'suke');
  assert.equal((await call('POST', '/api/game/film/promote', {artist_key: 'suke', idem_key: idem()}, tokF)).j.error.code, 'TIER_MAXED');
});

test('功能开关：film 关 → shoot/promote 403 FEATURE_DISABLED，GET 仍可读；恢复后可用', async () => {
  const tokF = (await call('POST', '/api/auth/login', {account: 'film1@x.test', password: 'Passw0rd123'})).j.token;
  await call('POST', '/api/admin/game/config', {section: 'switches', key: 'film', value: false, idem_key: idem()}, adminTok);
  const blocked = await call('POST', '/api/game/film/shoot', {artist_key: 'suke', idem_key: idem()}, tokF);
  assert.equal(blocked.s, 403, JSON.stringify(blocked.j));
  assert.equal(blocked.j.error.code, 'FEATURE_DISABLED');
  assert.equal((await call('POST', '/api/game/film/promote', {artist_key: 'suke', idem_key: idem()}, tokF)).j.error.code, 'FEATURE_DISABLED');
  assert.equal((await call('GET', '/api/game/film', null, tokF)).s, 200, '读口不受开关影响');
  await call('POST', '/api/admin/game/config', {section: 'switches', key: 'film', value: true, idem_key: idem()}, adminTok);
  assert.equal((await call('POST', '/api/game/film/shoot', {artist_key: 'qinxue', idem_key: idem()}, tokF)).s, 200, '开关恢复后可拍');
});

// ---- 2026-12-02 后端补口：福利领取 / 抽奖 / 工厂按压 / 开局安琪 / 设备等级 / 街区/头像 ----
const shanghaiDay = (ts) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(ts));
const shanghaiMonday = (ts) => {
  const parts = new Intl.DateTimeFormat('en-US', {timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short'}).formatToParts(new Date(ts));
  const get = t => parts.find(p => p.type === t).value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const d = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day'))));
  d.setUTCDate(d.getUTCDate() - ((wd + 6) % 7));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};
const prof = (uidX) => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uidX);

test('开局送安琪：新档 film 里有安琪（1 档新人、魅力 0）；state 有 gacha 段（免费 10、券 0、卡 0、奖池 13）', async () => {
  const {tok: tokA, uid: uidA} = await regUser(101);
  await call('GET', '/api/game/profile', null, tokA);
  const f = await call('GET', '/api/game/film', null, tokA);
  assert.equal(f.s, 200, JSON.stringify(f.j));
  const anqi = f.j.artists.find(a => a.artist_key === 'anqi');
  assert.ok(anqi, JSON.stringify(f.j.artists));
  assert.equal(anqi.tier, 1); assert.equal(anqi.charm, 0); assert.equal(anqi.tier_name, '新人'); assert.equal(anqi.name, '安琪');
  const st = await call('GET', '/api/game/state', null, tokA);
  assert.equal(st.j.gacha.free_left, 10);
  assert.equal(st.j.gacha.tickets, 0);
  assert.deepEqual(st.j.gacha.cards, {starlight_card: 0, charm_card: 0, hr_card: 0});
  assert.equal(st.j.gacha.pool.length, 13, '奖池 13 项（P1 ② +普通香水）');
  assert.equal(st.j.gacha.pool.filter(p => p.tier === 'common').length, 9, '普通 9 项（7 种 + 随机材料 + 普通香水）');
  assert.equal(st.j.gacha.pool.filter(p => p.tier === 'rare').length, 1);
  assert.equal(st.j.gacha.pool.filter(p => p.tier === 'epic').length, 3);
  assert.ok(st.j.gacha.pool.some(p => p.key === 'talent_fragment' && p.count === 2 && p.tier === 'rare'));
});

test('设备等级进 state：新档快餐店 5 件全 Lv.0；升 1 件后 state 里该件 Lv.1、其余仍 0', async () => {
  const {tok: tokB, uid: uidB} = await regUser(102);
  await call('GET', '/api/game/profile', null, tokB);
  const st1 = await call('GET', '/api/game/state', null, tokB);
  const ff1 = st1.j.shop_items.filter(i => i.shop_key === 'fastfood');
  assert.equal(ff1.length, 5, JSON.stringify(st1.j.shop_items));
  assert.ok(ff1.every(i => i.level === 0));
  assert.deepEqual(ff1.map(i => i.item_key).sort(), ['item_1', 'item_2', 'item_3', 'item_4', 'item_5']);
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(100000, uidB);
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'item', item_key: 'item_1', idem_key: idem()}, tokB);
  assert.equal(up.s, 200, JSON.stringify(up.j));
  assert.equal(up.j.level, 1);
  const st2 = await call('GET', '/api/game/state', null, tokB);
  const ff2 = st2.j.shop_items.filter(i => i.shop_key === 'fastfood');
  assert.equal(ff2.find(i => i.item_key === 'item_1').level, 1);
  assert.ok(ff2.filter(i => i.item_key !== 'item_1').every(i => i.level === 0));
});

test('福利在线领取（主聊 2026-12-03 07:16 定，服务端验时长）：0 分钟领 TASK_NOT_DONE；攒够 5 分钟领 2000 钞 + 随机材料 1；当天重领 ALREADY_CLAIMED；攒够 90 分钟领钻石 5', async () => {
  const {tok: tokC, uid: uidC} = await regUser(103);
  await call('GET', '/api/game/profile', null, tokC);
  // 0 分钟：5 分钟档拒
  const c0 = await call('POST', '/api/game/task/claim', {task_key: 'online_5min', idem_key: idem()}, tokC);
  assert.equal(c0.j.error.code, 'TASK_NOT_DONE', JSON.stringify(c0.j));
  // 服务端记的在线时长直接注 5 分钟（与“在线时长服务端记”测试同款 DB 写法）
  const dayFmt = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'});
  const todayKey = dayFmt.format(new Date());
  db().prepare('INSERT INTO game_online_daily(user_id,day_key,seconds,last_seen_at) VALUES(?,?,300,?) ON CONFLICT(user_id,day_key) DO UPDATE SET seconds=300, last_seen_at=?').run(uidC, todayKey, Date.now(), Date.now());
  // 自动入账：先锚定 last_seen_at，否则 claim 调用的 gameAuth 会先结几毫秒收入，现金断言就不再精确（开局 10 + 奖励 2000 = 2010）
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now(), uidC);
  const c1 = await call('POST', '/api/game/task/claim', {task_key: 'online_5min', idem_key: idem()}, tokC);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.reward.cash, 2000);
  assert.equal(c1.j.reward.materials.random_material, 1);
  assert.equal(prof(uidC).cash, 2010);
  const c1b = await call('POST', '/api/game/task/claim', {task_key: 'online_5min', idem_key: idem()}, tokC);
  assert.equal(c1b.j.error.code, 'ALREADY_CLAIMED');
  // 90 分钟档：先注 89 分钟仍拒，再注 90 分钟过
  db().prepare('UPDATE game_online_daily SET seconds=5340, last_seen_at=? WHERE user_id=? AND day_key=?').run(Date.now(), uidC, todayKey);
  const c2x = await call('POST', '/api/game/task/claim', {task_key: 'online_90min', idem_key: idem()}, tokC);
  assert.equal(c2x.j.error.code, 'TASK_NOT_DONE', JSON.stringify(c2x.j));
  db().prepare('UPDATE game_online_daily SET seconds=5400, last_seen_at=? WHERE user_id=? AND day_key=?').run(Date.now(), uidC, todayKey);
  const c2 = await call('POST', '/api/game/task/claim', {task_key: 'online_90min', idem_key: idem()}, tokC);
  assert.equal(c2.s, 200, JSON.stringify(c2.j));
  assert.equal(c2.j.reward.diamond, 5);
  assert.equal(prof(uidC).diamond, 5);
  assert.equal(db().prepare("SELECT reason FROM game_ledger WHERE user_id=? AND ref_id='online_90min' AND delta_diamond=5").get(uidC).reason, 'welfare');
});

test('福利签到：checkin_d1 领钻石 5 + 券 1；当天再领别的格子 ALREADY_CLAIMED（每天 1 次）', async () => {
  const {tok: tokD, uid: uidD} = await regUser(104);
  await call('GET', '/api/game/profile', null, tokD);
  const c1 = await call('POST', '/api/game/task/claim', {task_key: 'checkin_d1', idem_key: idem()}, tokD);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.reward.diamond, 5);
  assert.equal(c1.j.reward.materials.lottery_ticket, 1);
  assert.equal(db().prepare("SELECT reason FROM game_ledger WHERE user_id=? AND ref_id='checkin_d1' AND delta_diamond=5").get(uidD).reason, 'checkin');
  const c2 = await call('POST', '/api/game/task/claim', {task_key: 'checkin_d2', idem_key: idem()}, tokD);
  assert.equal(c2.j.error.code, 'ALREADY_CLAIMED');
});

test('福利补签：钻石不足 INSUFFICIENT_DIAMOND；有钻领成功扣 20；当天重领 ALREADY_CLAIMED；本周 2 次后 MAKEUP_LIMIT', async () => {
  const {tok: tokE, uid: uidE} = await regUser(105);
  await call('GET', '/api/game/profile', null, tokE);
  const noDia = await call('POST', '/api/game/task/claim', {task_key: 'checkin_makeup', idem_key: idem()}, tokE);
  assert.equal(noDia.j.error.code, 'INSUFFICIENT_DIAMOND');
  db().prepare('UPDATE game_profiles SET diamond=? WHERE user_id=?').run(100, uidE);
  const today = shanghaiDay(Date.now());
  const monday = shanghaiMonday(Date.now());
  // 第 1 次补签（今天）
  const m1 = await call('POST', '/api/game/task/claim', {task_key: 'checkin_makeup', idem_key: idem()}, tokE);
  assert.equal(m1.s, 200, JSON.stringify(m1.j));
  assert.equal(prof(uidE).diamond, 80);
  const m1b = await call('POST', '/api/game/task/claim', {task_key: 'checkin_makeup', idem_key: idem()}, tokE);
  assert.equal(m1b.j.error.code, 'ALREADY_CLAIMED');
  // 把今天这条挪到本周一，再领一次（第 2 次），再挪到本周二，第 3 次应触周 cap
  db().prepare("UPDATE game_tasks SET day_key=? WHERE user_id=? AND task_key='checkin_makeup' AND day_key=?").run(monday, uidE, today);
  await call('GET', '/api/game/profile', null, tokE); // 重新生成今天的补签任务
  const m2 = await call('POST', '/api/game/task/claim', {task_key: 'checkin_makeup', idem_key: idem()}, tokE);
  assert.equal(m2.s, 200, JSON.stringify(m2.j));
  assert.equal(prof(uidE).diamond, 60);
  const tuesday = shanghaiDay(new Date(monday + 'T00:00:00+08:00').getTime() + 86400 * 1000);
  db().prepare("UPDATE game_tasks SET day_key=? WHERE user_id=? AND task_key='checkin_makeup' AND day_key=?").run(tuesday, uidE, today);
  await call('GET', '/api/game/profile', null, tokE);
  const m3 = await call('POST', '/api/game/task/claim', {task_key: 'checkin_makeup', idem_key: idem()}, tokE);
  assert.equal(m3.j.error.code, 'MAKEUP_LIMIT');
  assert.equal(prof(uidE).diamond, 60, '触 cap 不扣钻');
});

test('抽奖 draw：count 只能 1/10；免费单抽扣免费次数不扣券；免费耗尽后单抽扣 1 券；券不足 TICKET_SHORT；10 连 9 券且必出稀有+', async () => {
  const {tok: tokF, uid: uidF} = await regUser(106);
  await call('GET', '/api/game/profile', null, tokF);
  assert.equal((await call('POST', '/api/game/gacha/draw', {count: 5, idem_key: idem()}, tokF)).j.error.code, 'BAD_PARAM');
  const d1 = await call('POST', '/api/game/gacha/draw', {count: 1, idem_key: idem()}, tokF);
  assert.equal(d1.s, 200, JSON.stringify(d1.j));
  assert.equal(d1.j.free_used, 1); assert.equal(d1.j.ticket_cost, 0); assert.equal(d1.j.free_left, 9);
  assert.equal(d1.j.results.length, 1);
  assert.ok(['common', 'rare', 'epic'].includes(d1.j.results[0].tier));
  // 免费耗尽：直接把免费次数写满；先把免费单抽可能抽到的券清掉，保证券数确定
  db().prepare('INSERT INTO game_gacha_free(user_id,day_key,free_used) VALUES(?,?,?) ON CONFLICT(user_id,day_key) DO UPDATE SET free_used=excluded.free_used').run(uidF, shanghaiDay(Date.now()), 10);
  db().prepare("DELETE FROM game_materials WHERE user_id=? AND material_key='lottery_ticket'").run(uidF);
  grantMat(uidF, 'lottery_ticket', 1);
  const d2 = await call('POST', '/api/game/gacha/draw', {count: 1, idem_key: idem()}, tokF);
  assert.equal(d2.s, 200, JSON.stringify(d2.j));
  assert.equal(d2.j.free_used, 0); assert.equal(d2.j.ticket_cost, 1);
  // 单抽也可能抽回 1 张券：只断言余券 = 实际库存，不要求 0（与下面 10 连同一写法）
  assert.equal(d2.j.tickets_left, matCount(uidF, 'lottery_ticket'));
  // d2 若抽回了券先清掉，保证 d3 券数为 0、必定 TICKET_SHORT
  db().prepare("DELETE FROM game_materials WHERE user_id=? AND material_key='lottery_ticket'").run(uidF);
  const d3 = await call('POST', '/api/game/gacha/draw', {count: 1, idem_key: idem()}, tokF);
  assert.equal(d3.j.error.code, 'TICKET_SHORT');
  // 10 连
  grantMat(uidF, 'lottery_ticket', 9);
  const d10 = await call('POST', '/api/game/gacha/draw', {count: 10, idem_key: idem()}, tokF);
  assert.equal(d10.s, 200, JSON.stringify(d10.j));
  assert.equal(d10.j.results.length, 10);
  assert.equal(d10.j.ticket_cost, 9);
  assert.ok(d10.j.results.some(r => r.tier !== 'common'), '10 连必出稀有及以上');
  // 10 连可能抽回券：只断言余券 = 实际库存（9 券 − 9 券 + 抽回的券），不要求 0
  assert.equal(d10.j.tickets_left, matCount(uidF, 'lottery_ticket'));
});

test('工厂按压：0 钞 CASH_SHORT；按压扣费 + 伙伴经验；第 20 次阅历 +10；第 120 次进 Boss 战（不升关）；门口再按 400 BOSS_GATE；打赢 Boss 升关 +20 阅历；重放不重复扣；升关后继续按仍成功（无每日上限）', async () => {
  const {tok: tokG, uid: uidG} = await regUser(107);
  await call('GET', '/api/game/profile', null, tokG);
  // 自动入账：先把现金清 0 并锚定 last_seen_at，否则 press 调用的 gameAuth 会先结几毫秒收入、按压就不再是“0 钞”
  db().prepare('UPDATE game_profiles SET cash=0, last_seen_at=? WHERE user_id=?').run(Date.now(), uidG);
  assert.equal((await call('POST', '/api/game/levels/press', {idem_key: idem()}, tokG)).j.error.code, 'CASH_SHORT');
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(100000, uidG);
  const p1 = await call('POST', '/api/game/levels/press', {idem_key: idem()}, tokG);
  assert.equal(p1.s, 200, JSON.stringify(p1.j));
  assert.equal(p1.j.press_cost, 1); assert.equal(p1.j.presses, 1); assert.equal(p1.j.partner_exp_gained, 10);
  assert.equal(p1.j.exp_gained, 0); assert.equal(p1.j.leveled_up, false); assert.equal(p1.j.level, 1);
  assert.equal(matCount(uidG, 'partner_exp'), 10);
  let p20, p120, k120;
  for (let i = 2; i <= 120; i++) {
    const k = idem();
    const r = await call('POST', '/api/game/levels/press', {idem_key: k}, tokG);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    if (i === 20) p20 = r.j;
    if (i === 120) { p120 = r.j; k120 = k; }
  }
  assert.equal(p20.exp_gained, 10, '第 20 次按压完成一条线，阅历 +10');
  assert.equal(p20.presses, 20);
  // Boss 战 V1：第 120 次进 Boss 战，不直接升关
  assert.equal(p120.leveled_up, false);
  assert.equal(p120.boss_gate, true);
  assert.equal(p120.level, 1); assert.equal(p120.presses, 120);
  assert.equal(p120.exp_gained, 10, '第 120 次也是 20 的倍数，阅历 +10');
  assert.equal(matCount(uidG, 'partner_exp'), 1200, 'L1 每次 +10，120 次 = 1200');
  const lv = await call('GET', '/api/game/levels', null, tokG);
  assert.equal(lv.j.factories[0].level, 1); assert.equal(lv.j.factories[0].presses, 120);
  assert.equal(lv.j.factories[0].boss.boss_name, '生鲜大亨');
  assert.equal(lv.j.factories[0].income_per_sec, 2);
  // 幂等重放（重放第 120 次的 key：不重复按压、不重复扣费）
  const cashAfter = prof(uidG).cash;
  const r2 = await call('POST', '/api/game/levels/press', {idem_key: k120}, tokG);
  assert.equal(r2.j.presses, p120.presses, '重放不重复按压');
  assert.equal(r2.j.level, p120.level);
  assert.equal(r2.j.boss_gate, true);
  assert.equal(prof(uidG).cash, cashAfter, '重放不重复扣费');
  // 门口再按压：400 BOSS_GATE，不扣费
  const gated = await call('POST', '/api/game/levels/press', {idem_key: idem()}, tokG);
  assert.equal(gated.s, 400);
  assert.equal(gated.j.error.code, 'BOSS_GATE');
  assert.equal(prof(uidG).cash, cashAfter, '门口按压不扣费');
  // 打赢 Boss：升 1 关，按压清零，+20 阅历（奸商对决 V2：攻击 = 最高单人才能力 / 200，从 boss 视图读）
  const fac = (await call('GET', '/api/game/levels', null, tokG)).j.factories[0];
  const n = Math.ceil(fac.boss.boss_hp_max / fac.boss.player_attack);
  let win;
  for (let i = 0; i < n; i++) {
    win = await call('POST', '/api/game/boss/attack', {idem_key: idem()}, tokG);
    assert.equal(win.s, 200, JSON.stringify(win.j));
  }
  assert.equal(win.j.status, 'won');
  assert.equal(win.j.leveled_up, true);
  assert.equal(win.j.level, 2); assert.equal(win.j.presses, 0);
  assert.equal(win.j.exp_gained, 20, '打赢 Boss +20 阅历');
  const lv2 = await call('GET', '/api/game/levels', null, tokG);
  assert.equal(lv2.j.factories[0].level, 2); assert.equal(lv2.j.factories[0].presses, 0);
  assert.equal(lv2.j.factories[0].boss, null);
  assert.equal(lv2.j.factories[0].income_per_sec, 4);
  // 无每日上限（用户 2026-12-02 23:44 定：120 次是每关的按压数，不是每天的上限；
  // PRESS_DAILY_CAP 已删）：升关后第 121 次（新关第 1 次）仍成功，继续给经验
  const over = await call('POST', '/api/game/levels/press', {idem_key: idem()}, tokG);
  assert.equal(over.s, 200, JSON.stringify(over.j));
  assert.equal(over.j.level, 2); assert.equal(over.j.presses, 1);
  assert.equal(over.j.partner_exp_gained, 10, 'L1–10 档，升关后继续 +10');
  assert.equal(matCount(uidG, 'partner_exp'), 1210);
});

test('工厂按压伙伴经验随关卡涨（L1–10 +10 / L21–30 +1000 / L61–70 +20000）+ 特训翻倍', async () => {
  const {tok: tokI, uid: uidI} = await regUser(110);
  await call('GET', '/api/game/profile', null, tokI);
  await call('GET', '/api/game/levels', null, tokI); // 建工厂行 L1
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(100000000, uidI);
  const p1 = await call('POST', '/api/game/levels/press', {idem_key: idem()}, tokI);
  assert.equal(p1.j.partner_exp_gained, 10, 'L1–10 +10');
  db().prepare('UPDATE game_levels SET level=25, presses=0 WHERE user_id=?').run(uidI);
  const p25 = await call('POST', '/api/game/levels/press', {idem_key: idem()}, tokI);
  assert.equal(p25.j.partner_exp_gained, 1000, 'L21–30 +1000（二十多关一千多）');
  db().prepare('UPDATE game_levels SET level=65, presses=0 WHERE user_id=?').run(uidI);
  const p65 = await call('POST', '/api/game/levels/press', {idem_key: idem()}, tokI);
  assert.equal(p65.j.partner_exp_gained, 20000, 'L61–70 +20000（六十多关几万）');
  // 特训翻倍：L65 + 特训感悟 ×1 → +40000，感悟扣 1
  db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,1) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+1").run(uidI, 'training_insight');
  const pt = await call('POST', '/api/game/levels/press', {idem_key: idem(), training: true}, tokI);
  assert.equal(pt.s, 200, JSON.stringify(pt.j));
  assert.equal(pt.j.partner_exp_gained, 40000, '特训翻倍');
  assert.equal(pt.j.training_doubled, true);
  assert.equal(matCount(uidI, 'training_insight'), 0);
  // 特训感悟不足 → TRAINING_INSIGHT_SHORT，不扣费
  const cashBefore = prof(uidI).cash;
  const ps = await call('POST', '/api/game/levels/press', {idem_key: idem(), training: true}, tokI);
  assert.equal(ps.s, 400);
  assert.equal(ps.j.error.code, 'TRAINING_INSIGHT_SHORT');
  assert.equal(prof(uidI).cash, cashBefore, '失败不扣费');
});

test('街区/设置/兑换码/头像：street 读口；settings 存开关；redeem 兑码（重兑 CODE_USED、错码 CODE_NOT_FOUND）；avatar 校验', async () => {
  const {tok: tokH, uid: uidH} = await regUser(108);
  await call('GET', '/api/game/profile', null, tokH);
  const st = await call('GET', '/api/game/street', null, tokH);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.equal(st.j.settings.music_on, true);
  assert.equal(st.j.gift_codes.redeemed_count, 0);
  assert.equal(st.j.entries.length, 6);
  const ss = await call('POST', '/api/game/street/settings', {music_on: false, sfx_on: false}, tokH);
  assert.equal(ss.s, 200, JSON.stringify(ss.j));
  assert.equal(ss.j.settings.music_on, false);
  assert.equal((await call('GET', '/api/game/profile', null, tokH)).j.music_on, false);
  // 建码（管理端）再兑
  const code = await call('POST', '/api/admin/game/gift-codes', {rewards: {cash: 1000, materials: {lottery_ticket: 1}}, idem_key: idem()}, adminTok);
  assert.equal(code.s, 200, JSON.stringify(code.j));
  const c = code.j.code;
  const r1 = await call('POST', '/api/game/street/redeem', {code: c, idem_key: idem()}, tokH);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  assert.equal(r1.j.rewards.cash, 1000);
  assert.equal(r1.j.rewards.materials.lottery_ticket, 1);
  assert.equal(matCount(uidH, 'lottery_ticket'), 1);
  assert.equal((await call('GET', '/api/game/street', null, tokH)).j.gift_codes.redeemed_count, 1);
  const r2 = await call('POST', '/api/game/street/redeem', {code: c, idem_key: idem()}, tokH);
  assert.equal(r2.j.error.code, 'CODE_USED');
  assert.equal((await call('POST', '/api/game/street/redeem', {code: 'ZZZZZZ', idem_key: idem()}, tokH)).j.error.code, 'CODE_NOT_FOUND');
  // 头像
  assert.equal((await call('POST', '/api/game/profile/avatar', {avatar_id: 'protagonist', idem_key: idem()}, tokH)).s, 200);
  assert.equal((await call('POST', '/api/game/profile/avatar', {avatar_id: 'staff:linxiaoman', idem_key: idem()}, tokH)).s, 200);
  assert.equal(prof(uidH).avatar_id, 'staff:linxiaoman');
  assert.equal((await call('POST', '/api/game/profile/avatar', {avatar_id: 'artist:anqi', idem_key: idem()}, tokH)).s, 200);
  assert.equal((await call('POST', '/api/game/profile/avatar', {avatar_id: 'artist:suke', idem_key: idem()}, tokH)).j.error.code, 'AVATAR_NOT_OWNED');
  assert.equal((await call('POST', '/api/game/profile/avatar', {avatar_id: 'staff:nope', idem_key: idem()}, tokH)).j.error.code, 'BAD_AVATAR');
  assert.equal((await call('POST', '/api/game/profile/avatar', {avatar_id: 'bogus', idem_key: idem()}, tokH)).j.error.code, 'BAD_AVATAR');
});

test('在线时长服务端记：新档 0 分钟；间隔 2 分钟再调累积 120 秒；间隔超 5 分钟不计；隔天归零', async () => {
  const {tok: tokO, uid: uidO} = await regUser(109);
  await call('GET', '/api/game/profile', null, tokO);
  const st0 = await call('GET', '/api/game/state', null, tokO);
  assert.equal(st0.s, 200, JSON.stringify(st0.j));
  assert.ok('online_seconds_today' in st0.j && 'online_minutes_today' in st0.j, JSON.stringify(Object.keys(st0.j)));
  assert.ok(st0.j.online_seconds_today <= 5, '新档在线秒数应约 0，实测 ' + st0.j.online_seconds_today);
  assert.equal(st0.j.online_minutes_today, 0);
  // 模拟 2 分钟前最后一次调用、已累 60 秒：再调 state 应 +120 秒（间隔 <= 5 分钟计入）
  const dayFmt = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'});
  const todayKey = dayFmt.format(new Date());
  db().prepare('UPDATE game_online_daily SET last_seen_at=?, seconds=60 WHERE user_id=? AND day_key=?').run(Date.now() - 120000, uidO, todayKey);
  const st1 = await call('GET', '/api/game/state', null, tokO);
  assert.ok(st1.j.online_seconds_today >= 180 && st1.j.online_seconds_today <= 185, '应 60+120=180 秒，实测 ' + st1.j.online_seconds_today);
  assert.equal(st1.j.online_minutes_today, 3);
  const secsAfter2min = st1.j.online_seconds_today;
  // 模拟 10 分钟没调用：再调 state 不应再加秒（间隔 > 5 分钟不计，只更新 last_seen_at）
  db().prepare('UPDATE game_online_daily SET last_seen_at=? WHERE user_id=? AND day_key=?').run(Date.now() - 600000, uidO, todayKey);
  const st2 = await call('GET', '/api/game/state', null, tokO);
  assert.equal(st2.j.online_seconds_today, secsAfter2min, '超 5 分钟间隔不应累积');
  assert.equal(st2.j.online_minutes_today, 3);
  // 隔天：删掉今天行、昨天的行留 999 秒；再调 state 应从 0 起（昨天的行不动）
  const yestKey = dayFmt.format(new Date(Date.now() - 24 * 3600 * 1000));
  db().prepare("INSERT INTO game_online_daily(user_id,day_key,seconds,last_seen_at) VALUES(?,?,999,?) ON CONFLICT(user_id,day_key) DO UPDATE SET seconds=999").run(uidO, yestKey, Date.now());
  db().prepare('DELETE FROM game_online_daily WHERE user_id=? AND day_key=?').run(uidO, todayKey);
  const st3 = await call('GET', '/api/game/state', null, tokO);
  assert.ok(st3.j.online_seconds_today <= 5, '隔天应从 0 起，实测 ' + st3.j.online_seconds_today);
  assert.equal(st3.j.online_minutes_today, 0);
  assert.equal(db().prepare('SELECT seconds FROM game_online_daily WHERE user_id=? AND day_key=?').get(uidO, yestKey).seconds, 999, '昨天的行不应被动');
});
