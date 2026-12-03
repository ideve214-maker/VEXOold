// 自动入账（用户 2026-12-03 定：游戏里不许有手动收钱——收入每秒自动进钞票，不再经过“攒起来等收”的池子）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-auto-credit.test.mjs（:memory: 库，不碰线上）
// 覆盖：① 建档开局 10 钞票直接进现金、气泡恒 0；② 在线 10 秒自动到账（按总 eps 分店取整）；
// ③ 升店后总 eps 变大、每秒到账跟着变大；④ 离线 30h 回来按 6h 封顶自动到账、再调 profile 为 0；
// ⑤ 年卡 30h 按 24h 封顶且 +20%（店铺 + 工厂都进）；⑥ collect 口已退役（返回本次结算数、deprecated、任务只 bump 一次）；
// ⑦ 一户一天一行 auto_credit 流水（upsert，不随调用次数膨胀）；⑧ 旧气泡迁移（残留 accrued + 工厂待收一次性并入）；
 // ⑨ 收钱任务跟随自动入账（主聊 2026-12-03 派单）：每次到账 +1，目标 3/5 不变，可领奖；空收每日不动、会馆 +1（旧口径）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起，手动推进 nowMs 模拟流逝。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;
const H = 3600 * 1000;
let srv, base, seq = 0;
const db = () => srv.db;
const idem = () => 'idem-' + (++seq) + '-' + nowMs;
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1', clock});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const regUser = async (n) => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'autocredit' + n, email: 'autocredit' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token); // 触发建档
  return {uid: reg.j.user.id, tok: reg.j.token};
};
const shopEps = async (tok, key) => {
  const st = await call('GET', '/api/game/state', null, tok);
  return st.j.shops.find(s => s.shop_key === key).eps_per_sec;
};

test('① 建档：开局 10 钞票直接进现金，快餐店 accrued=0、工厂待收=0', async () => {
  const u = await regUser(1);
  const r = await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(r.j.cash, 10, JSON.stringify(r.j));
  assert.equal(r.j.offline.cash, 0);
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st.j.shops[0].accrued_cash, 0, JSON.stringify(st.j.shops));
  assert.equal(st.j.factory_accrued_cash, 0);
  assert.ok(st.j.total_eps_per_sec > 2, JSON.stringify(st.j.total_eps_per_sec)); // 店铺 + 工厂 2/秒
});

test('② 在线 10 秒自动到账：按总 eps 分店取整，收钱任务 +1', async () => {
  const u = await regUser(2);
  const epsFF = await shopEps(u.tok, 'fastfood');
  const st0 = await call('GET', '/api/game/state', null, u.tok);
  const epsFactory = st0.j.factory_eps_per_sec;
  nowMs += 10 * 1000;
  const r = await call('GET', '/api/game/profile', null, u.tok);
  const expect = Math.floor(epsFF * 10) + Math.floor(epsFactory * 10);
  assert.equal(r.j.offline.cash, expect, `10 秒应到账 ${expect}，实测 ${JSON.stringify(r.j.offline)}`);
  assert.equal(r.j.cash, 10 + expect);
  // 到账即 bump 收钱任务（collect_3 +1），不用点收钱
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st.j.tasks.find(t => t.task_key === 'collect_3').progress, 1, JSON.stringify(st.j.tasks));
});

test('③ 升店后总 eps 变大、每秒到账跟着变大', async () => {
  const u = await regUser(3);
  const st0 = await call('GET', '/api/game/state', null, u.tok);
  const eps0 = st0.j.total_eps_per_sec;
  nowMs += 10 * 1000;
  const r0 = await call('GET', '/api/game/profile', null, u.tok);
  const d0 = r0.j.offline.cash;
  // 攒 2 小时够升 1 级（10000）
  nowMs += 2 * H;
  await call('GET', '/api/game/profile', null, u.tok);
  const up = await call('POST', '/api/game/shop/upgrade', {shop_key: 'fastfood', target: 'shop', idem_key: idem()}, u.tok);
  assert.equal(up.s, 200, JSON.stringify(up.j));
  assert.equal(up.j.level, 2);
  const st1 = await call('GET', '/api/game/state', null, u.tok);
  assert.ok(st1.j.total_eps_per_sec > eps0, `升店后总 eps 应变大：${eps0} -> ${st1.j.total_eps_per_sec}`);
  nowMs += 10 * 1000;
  const r1 = await call('GET', '/api/game/profile', null, u.tok);
  assert.ok(r1.j.offline.cash > d0, `升店后 10 秒到账应变大：${d0} -> ${r1.j.offline.cash}`);
});

test('④ 离线 30h 回来按 6h 封顶自动到账、再调为 0', async () => {
  const u = await regUser(4);
  const epsFF = await shopEps(u.tok, 'fastfood');
  nowMs += 30 * H;
  const r = await call('GET', '/api/game/profile', null, u.tok);
  const expect = Math.floor(epsFF * 6 * 3600) + Math.floor(2 * 6 * 3600);
  assert.equal(r.j.offline.cash, expect, `无卡 30h 应按 6h 结 ${expect}，实测 ${JSON.stringify(r.j.offline)}`);
  assert.equal(r.j.offline.segments.length, 1);
  assert.equal(r.j.offline.segments[0].segment, 'none');
  assert.equal(r.j.offline.segments[0].hours_settled, 6);
  assert.equal(r.j.cash, 10 + expect);
  const r2 = await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(r2.j.offline.cash, 0, '已结算过，再调 profile 不应重复到账');
  assert.equal(r2.j.cash, 10 + expect);
});

test('⑤ 年卡 30h 按 24h 封顶且 +20%（店铺 + 工厂都进）', async () => {
  const u = await regUser(5);
  const epsFF = await shopEps(u.tok, 'fastfood');
  db().prepare('UPDATE game_profiles SET yearly_expires_at=? WHERE user_id=?').run(nowMs + 300 * 24 * H, u.uid);
  nowMs += 30 * H;
  const r = await call('GET', '/api/game/profile', null, u.tok);
  const expect = Math.floor(epsFF * 24 * 3600 * 1.2) + Math.floor(2 * 24 * 3600 * 1.2);
  assert.equal(r.j.offline.cash, expect, `年卡 30h 应按 24h×1.2 结 ${expect}，实测 ${JSON.stringify(r.j.offline)}`);
  assert.equal(r.j.offline.segments[0].segment, 'yearly');
  assert.equal(r.j.offline.segments[0].hours_settled, 24);
  assert.equal(r.j.cash, 10 + expect);
});

test('⑥ collect 口已退役：返回本次结算数 + deprecated；任务只 bump 一次', async () => {
  const u = await regUser(6);
  const epsFF = await shopEps(u.tok, 'fastfood');
  nowMs += H;
  const expect = Math.floor(epsFF * 3600) + Math.floor(2 * 3600);
  const r = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: idem()}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.deprecated, true);
  assert.equal(r.j.collected_cash, expect, `collect 应返回本次 gameAuth 结算数 ${expect}，实测 ${JSON.stringify(r.j)}`);
  assert.equal(r.j.cash, 10 + expect);
  assert.ok(r.j.per_shop.find(s => s.shop_key === 'factory_1'), 'per_shop 含工厂项');
  // 本次结算已 bump 过收钱任务，collect 本身不再重复 bump
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st.j.tasks.find(t => t.task_key === 'collect_3').progress, 1, JSON.stringify(st.j.tasks));
  // 立即再收：无新收入，旧口径下每日任务 0 元不涨（仍 1）；会馆任务每次点按都 +1（本用户无会馆，见测试 ⑨）
  const r2 = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: idem()}, u.tok);
  assert.equal(r2.j.collected_cash, 0);
  const st2 = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st2.j.tasks.find(t => t.task_key === 'collect_3').progress, 1, '空收不涨每日收钱任务（旧口径）');
  // 假店名仍 400
  const bad = await call('POST', '/api/game/collect', {shop_key: 'nope', idem_key: idem()}, u.tok);
  assert.equal(bad.j.error.code, 'BAD_SHOP');
});

test('⑦ 一户一天一行 auto_credit 流水（upsert，不随调用次数膨胀）', async () => {
  const u = await regUser(7);
  const rows = () => db().prepare("SELECT * FROM game_ledger WHERE user_id=? AND reason='auto_credit'").all(u.uid);
  assert.equal(rows().length, 0);
  nowMs += H;
  await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(rows().length, 1, '1 小时结算应只写 1 行');
  const first = rows()[0].delta_cash;
  assert.ok(first > 0);
  nowMs += H;
  await call('GET', '/api/game/state', null, u.tok);
  assert.equal(rows().length, 1, '再结 1 小时仍是同一行（upsert）');
  assert.ok(rows()[0].delta_cash > first, '同行金额应累计变大');
  // 跨天后新开一行
  nowMs += 24 * H;
  await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(rows().length, 2, '跨天应新开一行');
});

test('⑧ 旧气泡迁移：残留 accrued + 工厂待收一次性并入钞票、池子清零', async () => {
  const u = await regUser(8);
  db().prepare('UPDATE game_shops SET accrued_cash=100 WHERE user_id=? AND shop_key=?').run(u.uid, 'fastfood');
  db().prepare('UPDATE game_levels SET last_collect_at=? WHERE user_id=?').run(nowMs - H, u.uid);
  nowMs += 1000; // 1 秒窗口触发结算
  const r = await call('GET', '/api/game/profile', null, u.tok);
  // 1 秒窗口：店铺 floor(0.55×1)=0 + 工厂 2×1=2；迁移：店 100 + 工厂 1h 待收 7200
  assert.equal(r.j.offline.migrated_cash, 7300, JSON.stringify(r.j.offline));
  assert.equal(r.j.offline.cash, 7302, JSON.stringify(r.j.offline));
  assert.equal(r.j.cash, 10 + 7302);
  const shopRow = db().prepare('SELECT accrued_cash FROM game_shops WHERE user_id=? AND shop_key=?').get(u.uid, 'fastfood');
  assert.equal(shopRow.accrued_cash, 0, '迁移后池子清零');
  const st = await call('GET', '/api/game/state', null, u.tok);
  assert.equal(st.j.shops[0].accrued_cash, 0);
  assert.equal(st.j.factory_accrued_cash, 0);
});

test('⑨ 收钱任务跟随自动入账（主聊 2026-12-03 派单）：每次到账 +1，目标 3/5 不变，可领奖', async () => {
  const taskRow = (uid, key) => db().prepare('SELECT * FROM game_tasks WHERE user_id=? AND task_key=?').get(uid, key);
  const guildTaskRow = (uid, key) => db().prepare('SELECT * FROM game_guild_tasks WHERE user_id=? AND task_key=?').get(uid, key);
  const setProfile = (uid, patch) => {
    const cols = Object.keys(patch);
    db().prepare(`UPDATE game_profiles SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
  };
  const guild = tok => call('GET', '/api/game/guild', null, tok);
  const createGuild = (tok, name) => call('POST', '/api/game/guild/create', {name, motto: '一起开店', type: 'public', idem_key: idem()}, tok);
  const matTotal = uid => db().prepare('SELECT COALESCE(SUM(count),0) AS n FROM game_materials WHERE user_id=?').get(uid).n;
  const matCount = (uid, key) => { const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key); return r ? r.count : 0; };

  // 先找 guild_collect 在当日轮换的日子（每天 3 个、5 项轮换；当日没有就 +24h 再探，最多 5 天）
  const probe = await regUser(9);
  setProfile(probe.uid, {level: 10, diamond: 500});
  const pc = await createGuild(probe.tok, '探路会');
  assert.equal(pc.s, 200, JSON.stringify(pc.j));
  let hasCollect = false;
  for (let i = 0; i < 5; i++) {
    const g = await guild(probe.tok);
    hasCollect = g.j.tasks.some(t => t.key === 'guild_collect');
    if (hasCollect) break;
    nowMs += 24 * H;
  }
  assert.ok(hasCollect, '5 天内应轮到收钱任务');

  // A：无会馆，每日 collect_3——3 次到账做完，可领奖
  const a = await regUser(10);
  // 收钱任务 10 分钟桶（主聊 2026-12-03 定）：每次到账之间隔 11 分钟，否则桶没到不 bump。
  for (let i = 0; i < 3; i++) { nowMs += 11 * 60 * 1000; await call('GET', '/api/game/profile', null, a.tok); }
  assert.equal(taskRow(a.uid, 'collect_3').progress, 3, '3 次到账应为 3/3');
  assert.equal(taskRow(a.uid, 'collect_3').status, 'done');
  const matsBefore = matTotal(a.uid);
  const cl = await call('POST', '/api/game/task/claim', {task_key: 'collect_3', idem_key: idem()}, a.tok);
  assert.equal(cl.s, 200, JSON.stringify(cl.j));
  assert.equal(cl.j.reward.cash, 100);
  assert.equal(cl.j.reward.exp, 10);
  assert.equal(cl.j.reward.materials.random_material, 1);
  assert.equal(matTotal(a.uid), matsBefore + 1, '随机材料 +1');
  assert.equal(taskRow(a.uid, 'collect_3').status, 'claimed');
  const cl2 = await call('POST', '/api/game/task/claim', {task_key: 'collect_3', idem_key: idem()}, a.tok);
  assert.equal(cl2.s, 400);
  assert.equal(cl2.j.error.code, 'ALREADY_CLAIMED');

  // B：有会馆——空收（0 元）会馆 +1、每日不动；再 4 次到账，会馆 5/5 可领、每日已做完
  const b = await regUser(11);
  setProfile(b.uid, {level: 10, diamond: 500});
  const bc = await createGuild(b.tok, '收钱会');
  assert.equal(bc.s, 200, JSON.stringify(bc.j));
  const gb = await guild(b.tok);
  assert.ok(gb.j.tasks.some(t => t.key === 'guild_collect'), '当日轮换应含收钱任务');
  const empty = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: idem()}, b.tok);
  assert.equal(empty.j.collected_cash, 0, '刚建档空收应为 0');
  assert.equal(guildTaskRow(b.uid, 'guild_collect').progress, 1, '空收会馆 +1（首次 bump 不限桶；旧口径：每次收钱都算）');
  assert.equal((taskRow(b.uid, 'collect_3') || {}).progress || 0, 0, '空收每日不动（旧口径：0 元不涨）');
  for (let i = 0; i < 4; i++) { nowMs += 11 * 60 * 1000; await call('GET', '/api/game/profile', null, b.tok); }
  assert.equal(guildTaskRow(b.uid, 'guild_collect').progress, 5);
  assert.equal(guildTaskRow(b.uid, 'guild_collect').status, 'claimable');
  assert.ok(taskRow(b.uid, 'collect_3').progress >= 3, '每日 4 次到账应已做完');
  const gc = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_collect', idem_key: idem()}, b.tok);
  assert.equal(gc.s, 200, JSON.stringify(gc.j));
  assert.equal(gc.j.reward.guild_coin, 20, '收钱奖 10 + 贡献度 1:1 10');
  assert.equal(gc.j.reward.contribution, 10);
  assert.equal(matCount(b.uid, 'club_coin'), 20, '会馆币 +20');
  assert.equal(guildTaskRow(b.uid, 'guild_collect').status, 'claimed');
});

test('⑩ 收钱任务 10 分钟桶（主聊 2026-12-03 定）：10 分钟内多次到账只 bump 一次', async () => {
  const u = await regUser(12);
  const prog = async () => (await call('GET', '/api/game/state', null, u.tok)).j.tasks.find(t => t.task_key === 'collect_3').progress;
  nowMs += 10 * 1000;
  await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(await prog(), 1, '首次到账 bump 1 次（桶是空的，不限）');
  // 桶内再到账两次（各 5 秒后），都不 bump
  nowMs += 5 * 1000;
  await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(await prog(), 1, '5 秒后到账不 bump（桶没到）');
  nowMs += 5 * 1000;
  await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(await prog(), 1, '10 秒后到账仍不 bump（桶没到）');
  // 隔 11 分钟再到账，桶到了，bump 到 2
  nowMs += 11 * 60 * 1000;
  await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(await prog(), 2, '11 分钟后到账 bump 到 2');
});
