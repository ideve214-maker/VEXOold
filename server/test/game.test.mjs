// 时尚都市 · 后端自测（契约 V1.3 + 卡权益方案 V1.1）
// 跑法：node --test test/game.test.mjs（:memory: 库，不碰线上）
// 覆盖：建档、离线无卡/分段/年卡 +20%/双卡分段、收钱幂等、升级/解锁、派工/升星/抽奖、
// 加成相加不连乘、小游戏验分与双倍、事件、任务、商店/双卡/买礼包/开卡赠礼、vb-grant 鉴权与铁律、纪录。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let srv, base, tok, uid, adminTok, seq = 0;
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

test('未登录 401；首次 profile 自动建档 cash=0、快餐店 1 级 accrued=10、拥有林小满', async () => {
  assert.equal((await call('GET', '/api/game/profile')).s, 401);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.level, 1); assert.equal(r.j.cash, 0); assert.equal(r.j.vb, 0); assert.equal(r.j.diamond, 0);
  assert.equal(r.j.offline.cash, 0);
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.j.shops.length, 1);
  assert.equal(st.j.shops[0].shop_key, 'fastfood'); assert.equal(st.j.shops[0].level, 1); assert.equal(st.j.shops[0].accrued_cash, 10);
  assert.ok(st.j.staff.some(s => s.staff_key === 'linxiaoman'), JSON.stringify(st.j.staff));
  assert.equal(st.j.tasks.filter(t => t.day_key === 'main').length, 40);
  assert.equal(st.j.tasks.filter(t => t.day_key !== 'main').length, 5);
});

test('离线无卡 10h 按 6h 截断：3600 钞票；月卡过期分段：前 8h 按 12h、后 2h 按 6h，共 6000 钞票', async () => {
  db().prepare('UPDATE game_profiles SET last_seen_at=? WHERE user_id=?').run(Date.now() - 10 * H, uid);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.j.offline.cash, 3600, JSON.stringify(r.j.offline));
  assert.equal(r.j.offline.segments.length, 1);
  assert.equal(r.j.offline.segments[0].segment, 'none');
  assert.equal(r.j.offline.segments[0].hours_settled, 6);
  assert.equal(r.j.cash, 3600);
  // 月卡：2 小时前过期，离线 10h → A 段 8h（旧卡 12h 上限不截）+ B 段 2h（6h 上限不截）
  // 同一 now 取两个时刻，避免两次 Date.now() 跨毫秒导致段长差 1ms
  const now2 = Date.now();
  db().prepare('UPDATE game_profiles SET monthly_expires_at=?, last_seen_at=? WHERE user_id=?').run(now2 - 2 * H, now2 - 10 * H, uid);
  const r2 = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r2.j.offline.cash, 6000, JSON.stringify(r2.j.offline));
  assert.equal(r2.j.offline.segments.length, 2);
  assert.equal(r2.j.offline.segments[0].segment, 'monthly');
  assert.equal(r2.j.offline.segments[0].hours_settled, 8);
  assert.equal(r2.j.offline.segments[1].segment, 'none');
  assert.equal(r2.j.offline.segments[1].hours_settled, 2);
  assert.equal(r2.j.cash, 9600);
  db().prepare('UPDATE game_profiles SET monthly_expires_at=NULL WHERE user_id=?').run(uid);
});

test('离线年卡 30h 按 24h 截断且 +20%：17280 钞票', async () => {
  const now3 = Date.now();
  db().prepare('UPDATE game_profiles SET yearly_expires_at=?, last_seen_at=? WHERE user_id=?').run(now3 + 300 * 24 * H, now3 - 30 * H, uid);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.j.offline.cash, 17280, JSON.stringify(r.j.offline));
  assert.equal(r.j.offline.segments.length, 1);
  assert.equal(r.j.offline.segments[0].segment, 'yearly');
  assert.equal(r.j.offline.segments[0].hours_settled, 24);
  assert.equal(r.j.cash, 26880);
  db().prepare('UPDATE game_profiles SET yearly_expires_at=NULL WHERE user_id=?').run(uid);
});

test('离线双卡分段：月卡中途过期、年卡全程生效，两段都按年卡 24h 上限 +20%，10h 共 7200 钞票', async () => {
  const now4 = Date.now();
  db().prepare('UPDATE game_profiles SET monthly_expires_at=?, yearly_expires_at=?, last_seen_at=? WHERE user_id=?').run(now4 - 2 * H, now4 + 300 * 24 * H, now4 - 10 * H, uid);
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.j.offline.cash, 7200, JSON.stringify(r.j.offline));
  assert.equal(r.j.offline.segments.length, 2);
  assert.equal(r.j.offline.segments[0].segment, 'yearly');
  assert.equal(r.j.offline.segments[0].hours_settled, 8);
  assert.equal(r.j.offline.segments[1].segment, 'yearly');
  assert.equal(r.j.offline.segments[1].hours_settled, 2);
  assert.equal(r.j.cash, 34080);
  db().prepare('UPDATE game_profiles SET monthly_expires_at=NULL, yearly_expires_at=NULL WHERE user_id=?').run(uid);
});

test('收钱：1h 气泡 600 + 初始 10 = 610；同 idem_key 重放返回首次结果且不重复扣；再收为 0', async () => {
  db().prepare('UPDATE game_shops SET accrued_updated_at=? WHERE user_id=? AND shop_key=?').run(Date.now() - H, uid, 'fastfood');
  const k1 = idem();
  const r = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: k1}, tok);
  assert.equal(r.j.collected_cash, 610, JSON.stringify(r.j));
  assert.equal(r.j.cash, 34690);
  const replay = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: k1}, tok);
  assert.equal(replay.j.idempotent, true);
  assert.equal(replay.j.collected_cash, 610);
  assert.equal(replay.j.cash, 34690);
  const r2 = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: idem()}, tok);
  assert.equal(r2.j.collected_cash, 0);
});

test('升级：店铺 51→57（费用 = 当前每分钟收益 × (5+0.05×等级) 分钟）；设备 100；钞票不足被拒', async () => {
  db().prepare('UPDATE game_profiles SET cash=10000 WHERE user_id=?').run(uid);
  const u1 = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(u1.j.level, 2); assert.equal(u1.j.cash, 9949, JSON.stringify(u1.j));
  const u2 = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(u2.j.level, 3); assert.equal(u2.j.cash, 9892);
  const it = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'item', item_key: 'item_1', idem_key: idem()}, tok);
  assert.equal(it.j.level, 1); assert.equal(it.j.cash, 9792);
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

test('加成相加不连乘：设备 3 级 (+20%) + 林小满 5 星对口 (+8.5%) = ×1.285，不是 ×1.2×1.3', async () => {
  db().prepare('UPDATE game_shop_items SET level=3 WHERE user_id=? AND shop_key=? AND item_key=?').run(uid, 'fastfood', 'item_1');
  db().prepare('UPDATE game_staff SET star=5 WHERE user_id=? AND staff_key=?').run(uid, 'linxiaoman');
  const st = await call('GET', '/api/game/state', null, tok);
  const eps = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  // 快餐店 3 级基础 10×1.1²/60；加成 0.2 + 资质 85×5 星×0.02% = 0.285 → ×1.285（日上限折算不触发：上限率 14.76/秒 >> 基础 0.2）
  const expected = 10 * 1.1 * 1.1 / 60 * 1.285;
  assert.ok(Math.abs(eps - expected) < 1e-9, `eps ${eps} vs 预期 ${expected}`);
  // 恢复：设备回 1 级、林小满回 2 星
  db().prepare('UPDATE game_shop_items SET level=1 WHERE user_id=? AND shop_key=? AND item_key=?').run(uid, 'fastfood', 'item_1');
  db().prepare('UPDATE game_staff SET star=2 WHERE user_id=? AND staff_key=?').run(uid, 'linxiaoman');
});

test('小游戏：开局给 session 与双倍余 5；结算 done20/错1/连击5=2070 分二星，双倍 414 钞票；错分被拒；超时按放弃', async () => {
  const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.ok(st.j.session_id); assert.equal(st.j.duration_sec, 75); assert.equal(st.j.double_reward_left, 5);
  const fin = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done: 20, errors: 1, max_combo: 5}, score_claim: 2070, idem_key: idem()}, tok);
  assert.equal(fin.j.score, 2070); assert.equal(fin.j.stars, 2);
  assert.equal(fin.j.cash_earned, 414, JSON.stringify(fin.j));
  assert.equal(fin.j.best_score, 2070); assert.equal(fin.j.double_reward, true);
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

test('任务：collect_3 置 done 后领 100 钞票；再领已领取；未完成不能领；卡每日领取无卡不存在', async () => {
  const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Shanghai'});
  db().prepare("UPDATE game_tasks SET progress=3, status='done' WHERE user_id=? AND task_key='collect_3' AND day_key=?").run(uid, today);
  const c1 = await call('POST', '/api/game/task/claim', {task_key: 'collect_3', idem_key: idem()}, tok);
  assert.equal(c1.j.reward.cash, 100, JSON.stringify(c1.j));
  const c2 = await call('POST', '/api/game/task/claim', {task_key: 'collect_3', idem_key: idem()}, tok);
  assert.equal(c2.j.error.code, 'ALREADY_CLAIMED');
  const undone = await call('POST', '/api/game/task/claim', {task_key: 'minigame_2', idem_key: idem()}, tok);
  assert.equal(undone.j.error.code, 'TASK_NOT_DONE');
  // 年卡离线测试曾短暂持卡，当天可能已生成一条 card_daily 行；先清掉，保证本断言测的是“无卡”
  db().prepare("DELETE FROM game_tasks WHERE user_id=? AND task_key='card_daily'").run(uid);
  const noCard = await call('POST', '/api/game/task/claim', {task_key: 'card_daily', idem_key: idem()}, tok);
  assert.equal(noCard.j.error.code, 'TASK_NOT_FOUND');
  const main = await call('POST', '/api/game/task/claim', {task_key: 'unlock_supermarket', idem_key: idem()}, tok);
  assert.equal(main.j.reward.cash, 200, JSON.stringify(main.j));
});

test('商店与买卡买礼包：388 档无钻石被拒；发钻石后买 388 得 8000 钞票+3 券；月卡 30VB 续买顺延；年卡 198VB 送随机未拥有伙伴；双卡可同开', async () => {
  const store = await call('GET', '/api/game/store', null, tok);
  assert.equal(store.j.diamond_packs.length, 7);
  assert.equal(store.j.cards.find(c => c.sku === 'card_monthly').price_vb, 30);
  assert.equal(store.j.cards.find(c => c.sku === 'card_yearly').price_vb, 198);
  const noDia = await call('POST', '/api/game/store/buy', {sku: 'pack_388', idem_key: idem()}, tok);
  assert.equal(noDia.j.error.code, 'INSUFFICIENT_DIAMOND');
  const g1 = await call('POST', '/api/admin/game/vb-grant', {user_id: uid, amount: 1000, currency: 'diamond', note: 'test', idem_key: idem()}, adminTok);
  assert.equal(g1.j.balances.diamond, 1000);
  const before = await call('GET', '/api/game/state', null, tok);
  const shardsBefore = (before.j.materials.find(m => m.material_key === 'star_shard') || {count: 0}).count
    + (before.j.materials.find(m => m.material_key === 'freshness') || {count: 0}).count;
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const buy = await call('POST', '/api/game/store/buy', {sku: 'pack_388', idem_key: idem()}, tok);
  assert.equal(buy.j.balances.diamond, 612, JSON.stringify(buy.j));
  assert.equal(buy.j.balances.cash, cashBefore + 8000, JSON.stringify(buy.j));
  const after = await call('GET', '/api/game/state', null, tok);
  const tickets = (after.j.materials.find(m => m.material_key === 'lottery_ticket') || {count: 0}).count;
  assert.ok(tickets >= 3, JSON.stringify(after.j.materials));
  const shardsAfter = (after.j.materials.find(m => m.material_key === 'star_shard') || {count: 0}).count
    + (after.j.materials.find(m => m.material_key === 'freshness') || {count: 0}).count;
  assert.equal(shardsAfter - shardsBefore, 5);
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
  assert.equal(g.j.balances.diamond, 662, JSON.stringify(g.j));
  const audit = db().prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='admin.game.grant'").get();
  assert.ok(audit.n >= 1);
});

test('铁律：玩家端流水里没有任何正向 VB / 钻石增量；最终余额 VB 440、钻石 662', async () => {
  const bad = db().prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE (delta_vb > 0 AND reason <> 'vb_grant_official') OR (delta_diamond > 0 AND reason <> 'diamond_grant_official')").get();
  assert.equal(bad.n, 0);
  const p = db().prepare('SELECT vb, diamond FROM game_profiles WHERE user_id=?').get(uid);
  assert.equal(p.vb, 440, JSON.stringify(p));
  assert.equal(p.diamond, 662, JSON.stringify(p));
});

test('纪录：cook 最好 2070 分二星；对局数与伙伴数对得上；累计钞票 414', async () => {
  const r = await call('GET', '/api/game/records', null, tok);
  const cook = r.j.best.find(b => b.game_key === 'cook');
  assert.equal(cook.score, 2070); assert.equal(cook.stars, 2);
  assert.ok(r.j.totals.games_played >= 1);
  assert.ok(r.j.totals.staff_count >= 4, JSON.stringify(r.j.totals));
  assert.equal(r.j.totals.cash_earned_total, 414, JSON.stringify(r.j.totals));
});

test('店铺升级无上限：100 级升 101 级，费用 = 当前每分钟收益 × (5+0.05×100) 分钟', async () => {
  db().prepare('UPDATE game_shops SET level=100 WHERE user_id=? AND shop_key=?').run(uid, 'fastfood');
  db().prepare('UPDATE game_profiles SET cash=2000000 WHERE user_id=?').run(uid);
  const st = await call('GET', '/api/game/state', null, tok);
  const perMin = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec * 60;
  const expectedCost = Math.ceil(perMin * (5 + 0.05 * 100));
  const r = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(r.j.level, 101, JSON.stringify(r.j));
  assert.ok(Math.abs((2000000 - r.j.cash) - expectedCost) <= 1, `费用 ${2000000 - r.j.cash} vs 预期 ${expectedCost}`);
  // 31 级以上无上限：再升一级也应成功
  db().prepare('UPDATE game_profiles SET cash=2000000 WHERE user_id=?').run(uid);
  const r2 = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(r2.j.level, 102, JSON.stringify(r2.j));
});

test('年卡离线+20%是结算外乘系数：不进eps、不进升级定价、不占+300%池', async () => {
  const savedLevel = db().prepare('SELECT level FROM game_shops WHERE user_id=? AND shop_key=?').get(uid, 'fastfood').level;
  const savedItem = db().prepare('SELECT level FROM game_shop_items WHERE user_id=? AND shop_key=? AND item_key=?').get(uid, 'fastfood', 'item_1')?.level || 0;
  const savedStar = db().prepare('SELECT star FROM game_staff WHERE user_id=? AND staff_key=?').get(uid, 'linxiaoman').star;
  // 快餐店 3 级 + 设备 3 级 (+20%) + 林小满 5 星对口 (+8.5%)：加成池 0.285，eps = 10×1.1²/60×1.285 ≈ 0.25914
  db().prepare('UPDATE game_shops SET level=3 WHERE user_id=? AND shop_key=?').run(uid, 'fastfood');
  db().prepare('INSERT INTO game_shop_items(user_id,shop_key,item_key,level) VALUES(?,?,?,?) ON CONFLICT(user_id,shop_key,item_key) DO UPDATE SET level=excluded.level').run(uid, 'fastfood', 'item_1', 3);
  db().prepare('UPDATE game_staff SET star=5 WHERE user_id=? AND staff_key=?').run(uid, 'linxiaoman');
  const now = Date.now();
  db().prepare('UPDATE game_profiles SET monthly_expires_at=NULL, yearly_expires_at=?, last_seen_at=? WHERE user_id=?').run(now + 300 * 24 * H, now - 10 * H, uid);
  // eps 不含离线 +20%：仍是 0.25914…（若 +20% 在池子里会是 0.29317…）
  const st = await call('GET', '/api/game/state', null, tok);
  const eps = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.ok(Math.abs(eps - 10 * 1.1 * 1.1 / 60 * 1.285) < 1e-9, `eps ${eps}`);
  // 离线 10h：快餐店 per_shop = floor(36000 × 0.25914… × 1.2) = 11194
  const r = await call('GET', '/api/game/profile', null, tok);
  assert.equal(r.j.offline.per_shop.find(s => s.shop_key === 'fastfood').cash, 11194, JSON.stringify(r.j.offline));
  // 升级定价不含离线 +20%：3 级升 4 级费用 = ceil(15.5485 × 5.15) = 81
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok);
  assert.equal(up.j.level, 4, JSON.stringify(up.j));
  assert.equal(cashBefore - up.j.cash, 81, JSON.stringify(up.j));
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
  const mats = () => db().prepare('SELECT COALESCE(SUM(count),0) AS n FROM game_materials WHERE user_id=? AND material_key IN (?,?)').get(uid, 'star_shard', 'freshness').n;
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
  const epsAt = async lv => {
    db().prepare('UPDATE game_shops SET level=? WHERE user_id=? AND shop_key=?').run(lv, uid, 'fastfood');
    const st = await call('GET', '/api/game/state', null, tok);
    return st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  };
  try {
    const e99 = await epsAt(99), e100 = await epsAt(100), e101 = await epsAt(101);
    assert.ok(Math.abs(e100 / e99 - 1.10) < 1e-9, `99→100 倍率 ${e100 / e99}`);
    assert.ok(Math.abs(e101 / e100 - 1.05) < 1e-9, `100→101 倍率 ${e101 / e100}`);
    const e500 = await epsAt(500), e501 = await epsAt(501);
    assert.ok(Math.abs(e501 / e500 - 1.02) < 1e-9, `500→501 倍率 ${e501 / e500}`);
  } finally {
    db().prepare('UPDATE game_shops SET level=? WHERE user_id=? AND shop_key=?').run(savedLevel, uid, 'fastfood');
  }
});

test('V1.4 进货：快餐店 BAD_SHOP；超市三星补 4 箱到满；满了 STOCK_FULL；次数用完 RESTOCK_NONE_LEFT；空货架不产钱', async () => {
  const cashSaved = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  db().prepare('UPDATE game_profiles SET cash=1000000 WHERE user_id=?').run(uid);
  const bad = await call('POST', '/api/game/shop/restock', {shop_key: 'fastfood', idem_key: idem()}, tok);
  assert.equal(bad.j.error.code, 'BAD_SHOP');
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
  // 空货架：1 小时不产钱；补满 12h 后 1 小时产 floor(eps×3600)
  db().prepare('UPDATE game_shop_stock SET stock_hours=0 WHERE user_id=? AND shop_key=?').run(uid, 'supermarket');
  db().prepare('UPDATE game_shops SET accrued_cash=0, accrued_updated_at=? WHERE user_id=? AND shop_key=?').run(Date.now() - H, uid, 'supermarket');
  const stEmpty = await call('GET', '/api/game/state', null, tok);
  assert.equal(stEmpty.j.shops.find(s => s.shop_key === 'supermarket').accrued_cash, 0, JSON.stringify(stEmpty.j.shops));
  db().prepare('UPDATE game_shop_stock SET stock_hours=12 WHERE user_id=? AND shop_key=?').run(uid, 'supermarket');
  db().prepare('UPDATE game_shops SET accrued_cash=0, accrued_updated_at=? WHERE user_id=? AND shop_key=?').run(Date.now() - H, uid, 'supermarket');
  const stFull = await call('GET', '/api/game/state', null, tok);
  assert.equal(stFull.j.shops.find(s => s.shop_key === 'supermarket').accrued_cash, Math.floor(epsSuper * 3600), JSON.stringify(stFull.j.shops));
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
  assert.equal(st.j.staff.find(x => x.staff_key === 'linxiaoman').dispatch_level, 1, JSON.stringify(st.j.staff));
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
  // 在线双倍：快餐店气泡 1 小时按 2 倍累积（年卡气泡上限 4h，不截断；DB 拨表到 state() 之间有几毫秒，留 1 秒余量）
  db().prepare('UPDATE game_shops SET accrued_cash=0, accrued_updated_at=? WHERE user_id=? AND shop_key=?').run(Date.now() - H, uid, 'fastfood');
  const st = await call('GET', '/api/game/state', null, tok);
  const epsFF = st.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  const gotFF = st.j.shops.find(s => s.shop_key === 'fastfood').accrued_cash;
  assert.ok(gotFF >= Math.floor(epsFF * 2 * 3600) && gotFF <= Math.floor(epsFF * 2 * 3601), `双倍气泡 ${gotFF} vs 预期 ${Math.floor(epsFF * 2 * 3600)}`);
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
  db().prepare('UPDATE game_profiles SET cash=200000, level=10 WHERE user_id=?').run(uid2);
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, tok2);
  assert.equal(un.j.unlocked, 'supermarket');
  for (let i = 0; i < 11; i++) await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, tok2);
  for (let i = 0; i < 10; i++) await call('POST', '/api/game/shop/upgrade', {shop_key: 'supermarket', target: 'shop', idem_key: idem()}, tok2);
  const asg = await call('POST', '/api/game/staff/assign', {staff_key: 'linxiaoman', shop_key: 'fastfood', idem_key: idem()}, tok2);
  assert.equal(asg.j.assigned_shop_key, 'fastfood');
  const spentSuper = db().prepare('SELECT total_upgrade_spent FROM game_shops WHERE user_id=? AND shop_key=?').get(uid2, 'supermarket').total_upgrade_spent;
  assert.ok(spentSuper > 1000, `超市累计升级投入 ${spentSuper}`);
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
test('§E8 扣费升级：阅历 5899 扣到 29 级剩 299；补到 300 升 30 级扣光；称号换装各发一次', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user4', email: 'g4@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok4 = reg.j.token, uid4 = reg.j.user.id;
  const p0 = await call('GET', '/api/game/profile', null, tok4);
  assert.equal(p0.j.level, 1);
  assert.equal(p0.j.identity.next_level, 2);
  assert.equal(p0.j.identity.exp_threshold_next, 120, '下一级单级费用 120（表① ×1.2）');
  assert.equal(p0.j.identity.exp_gap, 120);
  assert.equal(p0.j.identity.income_threshold_next, 0.17, '升 2 级赚速门 0.17/秒（表②显示值）');
  assert.equal(p0.j.identity.income_gap, 0, '新号赚速 0.1667/秒正好过 L2 门（公式精确值 0.1667）');
  assert.equal(p0.j.identity.income_per_sec, 0.1667, '新号只有快餐店 1 级，林小满未派工');
  assert.deepEqual(p0.j.identity.next_unlock, {level: 5, text: '生鲜超市 + 自动经营'});
  assert.equal(p0.j.identity.unlock_at_level, '快餐店（初始店）');
  // 赚速门卡住：阅历 7080 够升到 30 级，但新号赚速 0.1667/秒只过 L2 门（0.1833 的 L3 门过不去）→ 只升 2 级，阅历不扣
  db().prepare('UPDATE game_profiles SET exp=7080 WHERE user_id=?').run(uid4);
  const pGate = await call('GET', '/api/game/profile', null, tok4);
  assert.equal(pGate.j.level, 2, JSON.stringify(pGate.j.identity));
  assert.equal(pGate.j.exp, 6960, '只扣了 2 级费用 120，剩下 6960 等赚速上来再升');
  assert.equal(pGate.j.identity.next_level, 3);
  assert.equal(pGate.j.identity.exp_threshold_next, 120);
  assert.equal(pGate.j.identity.exp_gap, 0, '阅历够，卡的是赚速');
  assert.equal(pGate.j.identity.income_threshold_next, 0.18, 'L3 门 0.18/秒');
  assert.equal(pGate.j.identity.income_gap, 0.0167, '还差 0.0167/秒');
  // 快餐店拉到 100 级（赚速约 2087/秒，过 30 级门 14.42）→ 2 级剩的 6960 正好扣完 3–30 级费用（6960），升 30 级剩 0，发称号 + 换装
  db().prepare("UPDATE game_shops SET level=100 WHERE user_id=? AND shop_key='fastfood'").run(uid4);
  const p30 = await call('GET', '/api/game/profile', null, tok4);
  assert.equal(p30.j.level, 30, JSON.stringify(p30.j.identity));
  assert.equal(p30.j.exp, 0, '30 级费用扣光');
  assert.equal(p30.j.identity.next_level, 31);
  assert.equal(p30.j.identity.exp_threshold_next, 1200);
  assert.equal(p30.j.identity.exp_gap, 1200);
  assert.equal(p30.j.identity.income_threshold_next, 15.86, 'L31 门 15.86/秒');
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

test('§E8 扣费留余 + 赚速门：150 升 2 级扣 120 剩 30；1050 连升到 10 级剩 90（跨 120→240 费用段）', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user5', email: 'g5@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok5 = reg.j.token, uid5 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok5);
  // 先把快餐店拉到 100 级（赚速约 2087/秒），本测试只验扣费数学，不被赚速门卡住
  db().prepare("UPDATE game_shops SET level=100 WHERE user_id=? AND shop_key='fastfood'").run(uid5);
  db().prepare('UPDATE game_profiles SET exp=150 WHERE user_id=?').run(uid5);
  const p1 = await call('GET', '/api/game/profile', null, tok5);
  assert.equal(p1.j.level, 2, JSON.stringify(p1.j.identity));
  assert.equal(p1.j.exp, 30, '150 − 2 级费用 120 = 30，多余留到下一级');
  assert.equal(p1.j.identity.next_level, 3);
  assert.equal(p1.j.identity.exp_threshold_next, 120);
  assert.equal(p1.j.identity.exp_gap, 90);
  assert.equal(p1.j.identity.income_threshold_next, 0.18, 'L3 门 0.18/秒');
  assert.equal(p1.j.identity.income_gap, 0, '店已拉满，赚速够');
  // total_earned 不在这里断言：店拉到 100 级后两次读档之间几毫秒的离线结算也会进账（测试 3 专门验累计收入）
  // 1050 从 2 级起扣：3–10 级 8×120 = 960 → 10 级剩 90（11 级费用 240 不够）
  db().prepare('UPDATE game_profiles SET exp=1050 WHERE user_id=?').run(uid5);
  const p2 = await call('GET', '/api/game/profile', null, tok5);
  assert.equal(p2.j.level, 10, JSON.stringify(p2.j.identity));
  assert.equal(p2.j.exp, 90, '多余 90 留到 11 级');
  assert.equal(p2.j.identity.next_level, 11);
  assert.equal(p2.j.identity.exp_threshold_next, 240);
  assert.equal(p2.j.identity.exp_gap, 150);
  assert.equal(p2.j.identity.income_threshold_next, 1.18, 'L11 门 1.18/秒');
  assert.equal(p2.j.identity.income_gap, 0);
});

test('§E8 累计收入：收钱 + 小游戏计入，卖店变现不计', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user6', email: 'g6@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok6 = reg.j.token, uid6 = reg.j.user.id;
  const p0 = await call('GET', '/api/game/profile', null, tok6);
  assert.equal(p0.j.total_earned, 0);
  const c = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: idem()}, tok6);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  const got = c.j.collected_cash;
  assert.ok(got > 0, '快餐店种子气泡 10 应收进');
  const p1 = await call('GET', '/api/game/profile', null, tok6);
  assert.equal(p1.j.total_earned, got, '收钱计入累计收入');
  const st = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, tok6);
  const fin = await call('POST', '/api/game/minigame/finish', {session_id: st.j.session_id, ops_summary: {done: 30, errors: 0, max_combo: 0}, score_claim: 3000, idem_key: idem()}, tok6);
  assert.equal(fin.j.stars, 3, JSON.stringify(fin.j));
  assert.equal(fin.j.double_reward, true, '当日首次小游戏双倍');
  assert.equal(fin.j.cash_earned, 600, JSON.stringify(fin.j));
  const p2 = await call('GET', '/api/game/profile', null, tok6);
  assert.equal(p2.j.total_earned, got + 600, '小游戏收入计入累计收入');
  // 开超市（500）升 1 级（91）再卖掉：变现 45.5 钞票进现金，但不计累计收入
  db().prepare('UPDATE game_profiles SET level=5, cash=100000 WHERE user_id=?').run(uid6);
  const un = await call('POST', '/api/game/shop/unlock', {shop_key: 'supermarket', idem_key: idem()}, tok6);
  assert.equal(un.j.unlocked, 'supermarket');
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'supermarket', target: 'shop', idem_key: idem()}, tok6);
  assert.equal(up.j.level, 2, JSON.stringify(up.j));
  const sell = await call('POST', '/api/game/shop/sell', {shop_key: 'supermarket', idem_key: idem()}, tok6);
  assert.equal(sell.s, 200, JSON.stringify(sell.j));
  const p3 = await call('GET', '/api/game/profile', null, tok6);
  assert.equal(p3.j.cash, 99454.5, JSON.stringify(p3.j));
  assert.equal(p3.j.total_earned, got + 600, '卖店变现 45.5 不计累计收入');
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
  assert.equal(p.j.cash, 1000000 - 500 - 2000 - 8000 - 25000 - 80000, JSON.stringify(p.j));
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

test('§E8 满级：100 级封顶无下一级，333480 全段费用扣光剩 0，两称号各发一次', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user9', email: 'g9@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok9 = reg.j.token, uid9 = reg.j.user.id;
  await call('GET', '/api/game/profile', null, tok9);
  // 快餐店拉到 200 级（赚速约 27 万/秒，过 100 级门 36064.96），否则赚速门卡在低级升不到满级
  db().prepare("UPDATE game_shops SET level=200 WHERE user_id=? AND shop_key='fastfood'").run(uid9);
  db().prepare('UPDATE game_profiles SET exp=333480 WHERE user_id=?').run(uid9);
  const p = await call('GET', '/api/game/profile', null, tok9);
  assert.equal(p.j.level, 100, JSON.stringify(p.j.identity));
  assert.equal(p.j.exp, 0, '全段费用 333480 正好扣光');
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
  // 收尾：快餐店恢复 1 级，别留一个 27 万/秒的赚速去挤后面 §E3 收益榜的前三（A 也是 200 级店，会打平）
  db().prepare("UPDATE game_shops SET level=1 WHERE user_id=? AND shop_key='fastfood'").run(uid9);
});

test('§E8 赚速门全表：identity 回显的 2–100 级门槛与表② 99 行逐行一致', async () => {
  // 表②（identity-cost-and-income-threshold-tables-v1.md §二，全表 99 行，2 位小数）：
  // 门槛(L) = (10/60) × 1.1^(L−2) × shops(L−1)；实现按公式精确值算，显示取 2 位小数。
  const RATE_TABLE = [0.17, 0.18, 0.2, 0.22, 0.49, 0.54, 0.59, 0.65, 0.71, 1.18, 1.3, 1.43, 1.57, 1.73, 2.53, 2.78, 3.06, 3.37, 3.71, 5.1, 5.61, 6.17, 6.78, 7.46, 9.85, 10.83, 11.92, 13.11, 14.42, 15.86, 17.45, 19.19, 21.11, 23.23, 29.81, 32.79, 36.06, 39.67, 43.64, 54.86, 60.35, 66.38, 73.02, 80.32, 99.4, 109.34, 120.27, 132.3, 145.53, 177.86, 195.65, 215.22, 236.74, 260.41, 315.1, 346.61, 381.27, 419.4, 461.34, 553.6, 608.96, 669.86, 736.85, 810.53, 965.88, 1062.47, 1168.72, 1285.59, 1414.15, 1675.22, 1842.74, 2027.02, 2229.72, 2452.69, 2890.67, 3179.74, 3497.71, 3847.48, 4232.23, 4965.82, 5462.4, 6008.64, 6609.5, 7270.46, 8497.34, 9347.08, 10281.79, 11309.97, 12440.96, 14490.06, 15939.07, 17532.97, 19286.27, 21214.9, 24632.86, 27096.14, 29805.75, 32786.33, 36064.96];
  assert.equal(RATE_TABLE.length, 99, '表② 2–100 级共 99 行');
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'game_user16', email: 'g16@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok = reg.j.token, uid = reg.j.user.id;
  const p1 = await call('GET', '/api/game/profile', null, tok);
  assert.equal(p1.j.identity.income_per_sec, 0.1667, '新号赚速 0.1667/秒');
  assert.equal(p1.j.identity.income_threshold_next, RATE_TABLE[0], 'L2 门 0.17');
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
  // TEST-003：年卡自动进货按小时收费（余 2h 补 10h：满价 7776 × 10/12 = 6480，不是按 4 箱收满价 7776）
  db().prepare('UPDATE game_profiles SET yearly_expires_at=?, auto_restock_on=1, auto_restock_at=0 WHERE user_id=?').run(Date.now() + 30 * 86400000, uid10);
  const before = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid10).cash;
  const p = await call('GET', '/api/game/profile', null, tok10);
  const stockAfter = db().prepare('SELECT stock_hours FROM game_shop_stock WHERE user_id=? AND shop_key=?').get(uid10, 'supermarket').stock_hours;
  assert.ok(Math.abs(stockAfter - 12) < 0.01, `货架应补满 12h，实际 ${stockAfter}（profile 离线结算会卖掉毫秒级货，须容差）`);
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid10).cash, before - 6480);
  assert.equal(p.j.restock.left, 8, '手动进货 1 次 + 自动进货 1 次');
  const row = db().prepare("SELECT delta_cash FROM game_ledger WHERE user_id=? AND reason='restock' AND ref_id='auto:supermarket'").get(uid10);
  assert.equal(row.delta_cash, -6480);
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

test('§E3 排行榜 + 邮件：4 榜排序/1224 并列/轮次结算发邮件/领奖幂等/称号 7 天', async () => {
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
  const rank1 = {diamond: 500, vb: 100, materials: {lottery_ticket: 10, star_shard: 50, war_coin: 500}, title: '商场之星'};
  const rank23 = {diamond: 300, vb: 60, materials: {lottery_ticket: 5, star_shard: 30, war_coin: 300}};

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
  const frRank1 = {diamond: 100, vb: 100, materials: {lottery_ticket: 3}};
  const frRank23 = {diamond: 50, vb: 60, materials: {lottery_ticket: 2}};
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
  assert.equal(mats.lottery_ticket, 10); assert.equal(mats.star_shard, 50); assert.equal(mats.war_coin, 500);
  assert.equal(mats['title:商场之星'], 1);
  const led = db().prepare("SELECT * FROM game_ledger WHERE user_id=? AND reason='leaderboard_weekly'").get(A.uid);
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
  // 结算完可开新轮：默认参数 = 4 榜全上、4 天
  const round2 = await call('POST', '/api/admin/game/leaderboard/start-round', {}, adminTok);
  assert.equal(round2.s, 200, JSON.stringify(round2.j));
  assert.deepEqual(round2.j.round.boards, ['mall', 'popularity', 'income', 'friends']);
  assert.equal(round2.j.round.ends_at - round2.j.round.starts_at, 4 * 86400 * 1000);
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
  assert.equal(roundPart.j.round.ends_at - roundPart.j.round.starts_at, 4 * 86400 * 1000);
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
  assert.deepEqual(artists.map(a => [a.artist_key, a.charm]), [['chensisi', 800], ['houwanqing', 300], ['linxiaowan', 300], ['zhouyutong', 300]]);
});

test('§系列 #29 已有人补偿：先 #31 换苏晴，再换职业丽人卡补 200 星光碎片', async () => {
  const {tok: tok19, uid: uid19} = await regUser(19);
  await call('GET', '/api/game/profile', null, tok19);
  grantMat(uid19, 'starlight_fragment', 200);
  const one = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'suqing', idem_key: idem()}, tok19);
  assert.equal(one.s, 200, JSON.stringify(one.j));
  grantMat(uid19, 'series_fragment:zhiyeliren', 20);
  const ex = await call('POST', '/api/game/series/exchange', {series_id: 'zhiyeliren', idem_key: idem()}, tok19);
  assert.equal(ex.s, 200, JSON.stringify(ex.j));
  assert.deepEqual(ex.j.members_new, ['tangyouyou', 'chensiyu', 'linmengyao']);
  assert.deepEqual(ex.j.compensation, {starlight_fragment: 200}, '苏晴 T4 按档价补 200');
  assert.equal(matCount(uid19, 'starlight_fragment'), 200);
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
  grantMat(uid20, 'starlight_fragment', 150);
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
  // 新艺人 甜心玥 5 档 200，获得魅力 1800
  grantMat(uid20, 'charm_fragment', 200);
  const a2 = await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: 'tianxinyue', idem_key: idem()}, tok20);
  assert.equal(a2.s, 200, JSON.stringify(a2.j));
  assert.equal(db().prepare("SELECT charm FROM game_artists WHERE user_id=? AND artist_key='tianxinyue'").get(uid20).charm, 1800);
  // 重复换（新 idem_key）：幂等不扣
  grantMat(uid20, 'charm_fragment', 200);
  const again = await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: 'tianxinyue', idem_key: idem()}, tok20);
  assert.equal(again.s, 200); assert.equal(again.j.idempotent, true); assert.equal(again.j.fragments_left, 200);
  // 已拥有（开局送林小满）：不扣碎片
  grantMat(uid20, 'starlight_fragment', 100);
  const owned = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'linxiaoman', idem_key: idem()}, tok20);
  assert.equal(owned.s, 200); assert.equal(owned.j.idempotent, true); assert.equal(owned.j.already_owned, true); assert.equal(owned.j.fragments_left, 100);
  // 同一 idem_key 重放：只扣一次
  grantMat(uid20, 'starlight_fragment', 150);
  const k = idem();
  const first = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'tangyouyou', idem_key: k}, tok20);
  assert.equal(first.s, 200, JSON.stringify(first.j));
  assert.equal(matCount(uid20, 'starlight_fragment'), 100, '250 碎片换唐悠悠 T3（150）应剩 100');
  const replay = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'tangyouyou', idem_key: k}, tok20);
  assert.equal(replay.s, 200); assert.equal(replay.j.idempotent, true);
  assert.equal(matCount(uid20, 'starlight_fragment'), 100, '重放不重复扣');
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

test('§系列 集齐加成：匠心职人集齐后高永年专精加成 ×1.1 进 eps', async () => {
  const {tok: tok22, uid: uid22} = await regUser(22);
  await call('GET', '/api/game/profile', null, tok22);
  // 高永年 T7 500 碎片换来，派到主场快餐店（餐饮），集齐前 eps = 1/6×(1+0.033)
  grantMat(uid22, 'starlight_fragment', 500);
  const g = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: 'gaoyongnian', idem_key: idem()}, tok22);
  assert.equal(g.s, 200, JSON.stringify(g.j));
  const asg = await call('POST', '/api/game/staff/assign', {staff_key: 'gaoyongnian', shop_key: 'fastfood', idem_key: idem()}, tok22);
  assert.equal(asg.s, 200, JSON.stringify(asg.j));
  const st1 = await call('GET', '/api/game/state', null, tok22);
  const epsBefore = st1.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.ok(Math.abs(epsBefore - (1 / 6) * 1.033) < 0.001, `集齐前 eps ${epsBefore}`);
  // 换齐其余 3 人 → 集齐
  grantMat(uid22, 'starlight_fragment', 350);
  for (const key of ['zhangjinsong', 'cuijianjun', 'zhaodahai']) {
    const r = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: key, idem_key: idem()}, tok22);
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  const list = await call('GET', '/api/game/series', null, tok22);
  const jx = list.j.series.find(s => s.series_id === 'jiangxinzhiren');
  assert.equal(jx.completed, true); assert.equal(jx.bonus_active, true);
  const st2 = await call('GET', '/api/game/state', null, tok22);
  const epsAfter = st2.j.shops.find(s => s.shop_key === 'fastfood').eps_per_sec;
  assert.ok(Math.abs(epsAfter - (1 / 6) * 1.0363) < 0.001, `集齐后 eps ${epsAfter}`);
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
  // 艺人魅力 300 → +300 = 28,300；同时把 game_mall.popularity 写 0，证明读口不再看它
  db().prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)').run(u.uid, 'anqi', 1, 300, 'test', Date.now());
  db().prepare('UPDATE game_mall SET popularity=0 WHERE user_id=?').run(u.uid);
  assert.equal(await popVal(), 28300);
});
