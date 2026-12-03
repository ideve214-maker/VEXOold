// 阅历卡（V3 §15，2026-12-03 主聊派单）：小阅历卡 +10 / 大阅历卡 +100，5 店上架 + 使用口 + 奖励发放
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-exp-cards.test.mjs（:memory: 库，不碰线上）
// 覆盖：① store() 列出 10 个新 SKU（价 + 日限）；② 主商城钻石买卡（扣钻石/到账/日限 20/5）；
// ③ 影视城钞票买卡（扣钞票/到账/日限 10/2）；④ 商战买卡（3 人才门/扣商战币/日限）；
// ⑤ 会馆买卡（入会 + 会馆币/日限）；⑥ 宴会买卡（30 级门/宴会币/日限）；
// ⑦ item/use（+10/+100、count、多张、不足、不可用材料、1 级可用、重放幂等）；
// ⑧ 考试第 1 章奖励含小卡 ×2/大卡 ×1；⑨ 每日宝箱含小卡 ×1；
// ⑩ 系列活动领取（当天首次给小卡 ×5/大卡 ×1、当天再领只给碎片、重放回显）；
// ⑪ 冲榜档位表（管理端读口：4 榜前 3 档含卡，件数对）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;
let srv, base, seq = 0, adminTok;
const db = () => srv.db;
const idem = () => 'idem-' + (++seq) + '-' + nowMs;
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1', clock});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  const login = await call('POST', '/api/admin/auth/login', {username: 'ops_usr', password: 'OpsUsrPass1'});
  assert.equal(login.s, 200, JSON.stringify(login.j));
  adminTok = login.j.token;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const regUser = async (n) => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'expcard' + n, email: 'expcard' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token); // 触发建档
  return {uid: reg.j.user.id, tok: reg.j.token};
};
const mat = (uid, key) => db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key)?.count || 0;
const giveMat = (uid, key, n) => db().prepare('INSERT INTO game_materials(user_id, material_key, count) VALUES(?,?,?) ON CONFLICT(user_id, material_key) DO UPDATE SET count=count+excluded.count').run(uid, key, n);
const giveStaff = (uid, key) => db().prepare("INSERT INTO game_staff(user_id,staff_key,star,dispatch_level,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,1,1,NULL,?, 'test')").run(uid, key, nowMs);
const buy = (tok, sku) => call('POST', '/api/game/store/buy', {sku, idem_key: idem()}, tok);

test('① store() 列出 10 个阅历卡 SKU（价 + 日限）', async () => {
  const u = await regUser(1);
  const s = await call('GET', '/api/game/store', null, u.tok);
  assert.equal(s.s, 200, JSON.stringify(s.j));
  const find = (arr, sku) => arr.find(x => x.sku === sku);
  assert.deepEqual([find(s.j.diamond_packs, 'mall_exp_card_small_1')?.price_diamond, find(s.j.diamond_packs, 'mall_exp_card_small_1')?.limit], [50, {period: 'daily', count: 20}]);
  assert.deepEqual([find(s.j.diamond_packs, 'mall_exp_card_large_1')?.price_diamond, find(s.j.diamond_packs, 'mall_exp_card_large_1')?.limit], [200, {period: 'daily', count: 5}]);
  assert.deepEqual([find(s.j.war_shop, 'war_exp_card_small_1')?.price_war_coin, find(s.j.war_shop, 'war_exp_card_small_1')?.limit], [1000, {period: 'daily', count: 10}]);
  assert.deepEqual([find(s.j.war_shop, 'war_exp_card_large_1')?.price_war_coin, find(s.j.war_shop, 'war_exp_card_large_1')?.limit], [5000, {period: 'daily', count: 2}]);
  assert.deepEqual([find(s.j.guild_shop, 'guild_exp_card_small_1')?.price_guild_coin, find(s.j.guild_shop, 'guild_exp_card_small_1')?.limit], [1000, {period: 'daily', count: 10}]);
  assert.deepEqual([find(s.j.guild_shop, 'guild_exp_card_large_1')?.price_guild_coin, find(s.j.guild_shop, 'guild_exp_card_large_1')?.limit], [5000, {period: 'daily', count: 2}]);
  assert.deepEqual([find(s.j.banquet_shop, 'banquet_exp_card_small_1')?.price_banquet_coin, find(s.j.banquet_shop, 'banquet_exp_card_small_1')?.limit], [1000, {period: 'daily', count: 10}]);
  assert.deepEqual([find(s.j.banquet_shop, 'banquet_exp_card_large_1')?.price_banquet_coin, find(s.j.banquet_shop, 'banquet_exp_card_large_1')?.limit], [5000, {period: 'daily', count: 2}]);
  assert.deepEqual([find(s.j.film_city_shop, 'film_city_exp_card_small')?.price_cash, find(s.j.film_city_shop, 'film_city_exp_card_small')?.limit], [10000, {period: 'daily', count: 10}]);
  assert.deepEqual([find(s.j.film_city_shop, 'film_city_exp_card_large')?.price_cash, find(s.j.film_city_shop, 'film_city_exp_card_large')?.limit], [50000, {period: 'daily', count: 2}]);
  // 背包材料表含两张卡（key 对上 V3 §15 的 ID 口径：小卡 101070、大卡 101071 见契约 §A17）
  const b = await call('GET', '/api/game/backpack', null, u.tok);
  const defs = b.j.materials.filter(m => m.key === 'exp_card_small' || m.key === 'exp_card_large');
  assert.equal(defs.length, 2, JSON.stringify(b.j.materials.map(m => m.key).filter(k => k.includes('exp_card'))));
});

test('② 主商城钻石买卡：扣钻石/到账/日限 20/5', async () => {
  const u = await regUser(2);
  db().prepare('UPDATE game_profiles SET diamond=100000 WHERE user_id=?').run(u.uid);
  for (let i = 0; i < 20; i++) { const r = await buy(u.tok, 'mall_exp_card_small_1'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal(mat(u.uid, 'exp_card_small'), 20);
  const over = await buy(u.tok, 'mall_exp_card_small_1');
  assert.equal(over.s, 400, JSON.stringify(over.j)); assert.equal(over.j.error.code, 'LIMIT_REACHED');
  for (let i = 0; i < 5; i++) { const r = await buy(u.tok, 'mall_exp_card_large_1'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal(mat(u.uid, 'exp_card_large'), 5);
  const over2 = await buy(u.tok, 'mall_exp_card_large_1');
  assert.equal(over2.j.error.code, 'LIMIT_REACHED');
  const p = db().prepare('SELECT diamond FROM game_profiles WHERE user_id=?').get(u.uid);
  assert.equal(p.diamond, 100000 - 20 * 50 - 5 * 200);
});

test('③ 影视城钞票买卡：扣钞票/到账/日限 10/2', async () => {
  const u = await regUser(3);
  db().prepare('UPDATE game_profiles SET cash=100000000 WHERE user_id=?').run(u.uid);
  for (let i = 0; i < 10; i++) { const r = await buy(u.tok, 'film_city_exp_card_small'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal(mat(u.uid, 'exp_card_small'), 10);
  const over = await buy(u.tok, 'film_city_exp_card_small');
  assert.equal(over.j.error.code, 'LIMIT_REACHED');
  for (let i = 0; i < 2; i++) { const r = await buy(u.tok, 'film_city_exp_card_large'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  const over2 = await buy(u.tok, 'film_city_exp_card_large');
  assert.equal(over2.j.error.code, 'LIMIT_REACHED');
  const p = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid);
  assert.equal(p.cash, 100000000 - 10 * 10000 - 2 * 50000);
});

test('④ 商战买卡：3 人才门/扣商战币/日限', async () => {
  const u = await regUser(4);
  giveMat(u.uid, 'war_coin', 100000);
  const locked = await buy(u.tok, 'war_exp_card_small_1');
  assert.equal(locked.s, 400, JSON.stringify(locked.j)); assert.equal(locked.j.error.code, 'WAR_LOCKED');
  giveStaff(u.uid, 'sutang'); giveStaff(u.uid, 'guwanqing'); giveStaff(u.uid, 'chengyu'); // 林小满是种子自带，共 3+ 人
  for (let i = 0; i < 10; i++) { const r = await buy(u.tok, 'war_exp_card_small_1'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal(mat(u.uid, 'exp_card_small'), 10);
  assert.equal(mat(u.uid, 'war_coin'), 100000 - 10 * 1000);
  const over = await buy(u.tok, 'war_exp_card_small_1');
  assert.equal(over.j.error.code, 'LIMIT_REACHED');
});

test('⑤ 会馆买卡：入会 + 会馆币/日限', async () => {
  const u = await regUser(5);
  db().prepare('UPDATE game_profiles SET level=10, diamond=1000 WHERE user_id=?').run(u.uid); // 建会馆要 10 级 + 200 钻石
  const g = await call('POST', '/api/game/guild/create', {name: '卡会', motto: '测', type: 'public', idem_key: idem()}, u.tok);
  assert.equal(g.s, 200, JSON.stringify(g.j));
  giveMat(u.uid, 'club_coin', 100000);
  for (let i = 0; i < 10; i++) { const r = await buy(u.tok, 'guild_exp_card_small_1'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal(mat(u.uid, 'exp_card_small'), 10);
  assert.equal(mat(u.uid, 'club_coin'), 100000 - 10 * 1000);
  const over = await buy(u.tok, 'guild_exp_card_small_1');
  assert.equal(over.j.error.code, 'LIMIT_REACHED');
  // 未入会买会馆卡 → NOT_IN_GUILD
  const v = await regUser(51);
  const noGuild = await buy(v.tok, 'guild_exp_card_small_1');
  assert.equal(noGuild.j.error.code, 'NOT_IN_GUILD');
});

test('⑥ 宴会买卡：30 级门/宴会币/日限', async () => {
  const u = await regUser(6);
  giveMat(u.uid, 'banquet_coin', 100000);
  const locked = await buy(u.tok, 'banquet_exp_card_small_1');
  assert.equal(locked.s, 400, JSON.stringify(locked.j)); assert.equal(locked.j.error.code, 'LEVEL_LOW');
  db().prepare('UPDATE game_profiles SET level=30 WHERE user_id=?').run(u.uid);
  for (let i = 0; i < 10; i++) { const r = await buy(u.tok, 'banquet_exp_card_small_1'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal(mat(u.uid, 'exp_card_small'), 10);
  assert.equal(mat(u.uid, 'banquet_coin'), 100000 - 10 * 1000);
  const over = await buy(u.tok, 'banquet_exp_card_small_1');
  assert.equal(over.j.error.code, 'LIMIT_REACHED');
});

test('⑦ item/use：+10/+100、count、不足、不可用材料、1 级可用、重放幂等', async () => {
  const u = await regUser(7);
  giveMat(u.uid, 'exp_card_small', 3); giveMat(u.uid, 'exp_card_large', 2);
  const p0 = db().prepare('SELECT exp, level FROM game_profiles WHERE user_id=?').get(u.uid);
  assert.equal(p0.level, 1, '1 级新号也能用（无等级限制）');
  const r1 = await call('POST', '/api/game/item/use', {material_key: 'exp_card_small', idem_key: idem()}, u.tok);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  assert.equal(r1.j.exp_gained, 10); assert.equal(r1.j.exp, p0.exp + 10); assert.equal(r1.j.remaining, 2);
  const r2 = await call('POST', '/api/game/item/use', {material_key: 'exp_card_large', count: 2, idem_key: idem()}, u.tok);
  assert.equal(r2.j.exp_gained, 200); assert.equal(r2.j.exp, p0.exp + 210); assert.equal(r2.j.remaining, 0);
  // 余额不足
  const short = await call('POST', '/api/game/item/use', {material_key: 'exp_card_large', idem_key: idem()}, u.tok);
  assert.equal(short.s, 400, JSON.stringify(short.j)); assert.equal(short.j.error.code, 'INSUFFICIENT_MATERIAL');
  // 不可用材料
  giveMat(u.uid, 'star_shard', 5);
  const bad = await call('POST', '/api/game/item/use', {material_key: 'star_shard', idem_key: idem()}, u.tok);
  assert.equal(bad.s, 400, JSON.stringify(bad.j)); assert.equal(bad.j.error.code, 'MATERIAL_NOT_USABLE');
  // count 非法
  const badCount = await call('POST', '/api/game/item/use', {material_key: 'exp_card_small', count: 0, idem_key: idem()}, u.tok);
  assert.equal(badCount.j.error.code, 'BAD_PARAM');
  // 重放幂等：同 idem 再调一次，不双加
  const k = idem();
  const a = await call('POST', '/api/game/item/use', {material_key: 'exp_card_small', idem_key: k}, u.tok);
  assert.equal(a.s, 200, JSON.stringify(a.j));
  const b = await call('POST', '/api/game/item/use', {material_key: 'exp_card_small', idem_key: k}, u.tok);
  assert.equal(b.s, 200, JSON.stringify(b.j)); assert.equal(b.j.idempotent, true);
  assert.equal(db().prepare('SELECT exp FROM game_profiles WHERE user_id=?').get(u.uid).exp, p0.exp + 210 + 10);
  assert.equal(mat(u.uid, 'exp_card_small'), 1);
});

test('⑧ 考试第 1 章奖励含小卡 ×2/大卡 ×1', async () => {
  const u = await regUser(8);
  db().prepare('UPDATE game_profiles SET level=2, exp=0 WHERE user_id=?').run(u.uid);
  db().prepare("UPDATE game_shops SET level=5 WHERE user_id=? AND shop_key='fastfood'").run(u.uid);
  giveStaff(u.uid, 'sutang'); giveStaff(u.uid, 'guwanqing'); // 林小满是种子自带，共 3 人 6000 ≥ 5000
  const ex = await call('POST', '/api/game/exam/take', {exam_id: 'ch1', staff_keys: ['linxiaoman', 'sutang', 'guwanqing'], idem_key: idem()}, u.tok);
  assert.equal(ex.s, 200, JSON.stringify(ex.j));
  assert.equal(ex.j.rewards.exp_card_small, 2, JSON.stringify(ex.j.rewards));
  assert.equal(ex.j.rewards.exp_card_large, 1, JSON.stringify(ex.j.rewards));
  assert.equal(mat(u.uid, 'exp_card_small'), 2);
  assert.equal(mat(u.uid, 'exp_card_large'), 1);
});

test('⑨ 每日宝箱含小卡 ×1（5 个每日任务全完成才有宝箱，正好每天 1 张）', async () => {
  const u = await regUser(9);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  for (const k of ['collect_3', 'minigame_2', 'upgrade_1', 'assign_1', 'event_1']) {
    db().prepare("UPDATE game_tasks SET progress=99, status='done' WHERE user_id=? AND task_key=? AND day_key=? AND status<>'claimed'").run(u.uid, k, today);
  }
  await call('GET', '/api/game/profile', null, u.tok);
  const row = db().prepare("SELECT * FROM game_tasks WHERE user_id=? AND task_key='daily_chest' AND day_key=?").get(u.uid, today);
  assert.ok(row && row.status === 'done', JSON.stringify(row));
  const c1 = await call('POST', '/api/game/task/claim', {task_key: 'daily_chest', idem_key: idem()}, u.tok);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.reward.materials.exp_card_small, 1, JSON.stringify(c1.j.reward));
  assert.equal(mat(u.uid, 'exp_card_small'), 1);
});

test('⑩ 系列活动领取：当天首次给小卡 ×5/大卡 ×1、当天再领只给碎片、重放回显', async () => {
  const u = await regUser(10);
  const ev = await call('POST', '/api/admin/game/series/event', {series_id: 'shangwujingying', status: 'active', daily_cap: 10, idem_key: idem()}, adminTok);
  assert.equal(ev.s, 200, JSON.stringify(ev.j));
  const k1 = idem();
  const c1 = await call('POST', '/api/game/series/event/claim', {series_id: 'shangwujingying', idem_key: k1}, u.tok);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.fragments_gained, 1);
  assert.equal(c1.j.exp_card_small_gained, 5, JSON.stringify(c1.j));
  assert.equal(c1.j.exp_card_large_gained, 1, JSON.stringify(c1.j));
  assert.equal(mat(u.uid, 'exp_card_small'), 5);
  assert.equal(mat(u.uid, 'exp_card_large'), 1);
  const c2 = await call('POST', '/api/game/series/event/claim', {series_id: 'shangwujingying', idem_key: idem()}, u.tok);
  assert.equal(c2.s, 200, JSON.stringify(c2.j));
  assert.equal(c2.j.exp_card_small_gained, 0, JSON.stringify(c2.j));
  assert.equal(c2.j.exp_card_large_gained, 0, JSON.stringify(c2.j));
  assert.equal(mat(u.uid, 'exp_card_small'), 5, '当天再领不再发卡');
  // 重放首次领取：回显 5/1，不双发
  const c1b = await call('POST', '/api/game/series/event/claim', {series_id: 'shangwujingying', idem_key: k1}, u.tok);
  assert.equal(c1b.s, 200, JSON.stringify(c1b.j));
  assert.equal(c1b.j.exp_card_small_gained, 5, JSON.stringify(c1b.j));
  assert.equal(c1b.j.exp_card_large_gained, 1, JSON.stringify(c1b.j));
  assert.equal(mat(u.uid, 'exp_card_small'), 5);
});

test('⑪ 冲榜档位表：4 榜前 3 档含阅历卡（管理端读口）', async () => {
  const r = await call('GET', '/api/admin/game/leaderboard/rewards', null, adminTok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const tiers = board => r.j.rewards[board].slice(0, 3).map(t => [t.exp_card_large, t.exp_card_small]);
  for (const board of ['mall', 'popularity', 'income', 'friends']) {
    assert.deepEqual(tiers(board), [[5, 10], [3, 5], [1, 3]], `${board}: ${JSON.stringify(tiers(board))}`);
  }
  // 4–10 名档之外不含卡
  assert.equal(r.j.rewards.mall[3].exp_card_small, undefined);
});
