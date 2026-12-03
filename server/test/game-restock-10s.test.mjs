// 进货上架十秒点多少进多少（restock-10s-tap-spec-v1.md，主聊 2026-12-03 14:55 定 B）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-restock-10s.test.mjs（:memory: 库，不碰线上）
// 覆盖：①durationSec 75→10（#18 与 minigameStart 都返 10；cook 仍 75）；
// ②tapCount 星级（进货局：40→3★4 箱、25→2★3 箱、10→1★2 箱、9→0★1 箱；>100 按 100 封顶；
//    正确率 <50% 直接 0★；不传 tapCount 走原分数星级；quit 减半）；
// ③play 局也按 tapCount 算星（stock 专属；cook 局 tapCount 被忽略，仍按分数）；
// ④streetSettings 年卡门（无年卡开自动进货 400，已开着重保存不拦，关开关总能关）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;

let srv, base, seq = 0;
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'tap_user' + n, email: 'tap' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const fund = (uid, level, cash) => db().prepare('UPDATE game_profiles SET level=?, cash=? WHERE user_id=?').run(level, cash, uid);
const unlock = async (tok, shopKey) => {
  const r = await call('POST', '/api/game/shop/unlock', {shop_key: shopKey, idem_key: idem()}, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r;
};
// ops: done×100 + combo×20 − errors×30；tapCount 不参与分数校验
const finish = async (tok, sessionId, ops, extra) => {
  const score = Math.max(0, ops.done * 100 + (ops.max_combo || 0) * 20 + (ops.errors || 0) * -30);
  const body = {session_id: sessionId, ops_summary: {done: ops.done, errors: ops.errors || 0, max_combo: ops.max_combo || 0}, score_claim: score, idem_key: idem(), ...(extra || {})};
  const fin = await call('POST', '/api/game/minigame/finish', body, tok);
  assert.equal(fin.s, 200, JSON.stringify(fin.j));
  return fin.j;
};
const restock = async (tok, uid, ops, tapCount, quit) => {
  db().prepare('UPDATE game_shop_stock SET stock_hours=0 WHERE user_id=? AND shop_key=?').run(uid, 'supermarket');
  const rs = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, tok);
  assert.equal(rs.s, 200, JSON.stringify(rs.j));
  assert.equal(rs.j.duration_sec, 10, '进货局 10 秒');
  const extra = {};
  if (tapCount !== undefined) extra.tapCount = tapCount;
  if (quit) extra.quit = true;
  return finish(tok, rs.j.session_id, ops, extra);
};
const play = async (tok, gameKey, shopKey, ops, tapCount) => {
  const st = await call('POST', '/api/game/minigame/start', {game_key: gameKey, shop_key: shopKey, idem_key: idem()}, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  const extra = tapCount !== undefined ? {tapCount} : {};
  return {start: st.j, fin: await finish(tok, st.j.session_id, ops, extra)};
};

test('durationSec：stock 10 秒，cook 仍 75 秒', async () => {
  assert.equal(CFG.minigames.stock.durationSec, 10);
  assert.equal(CFG.minigames.cook.durationSec, 75);
  const u = await regUser(1);
  fund(u.uid, 35, 1000000);
  await unlock(u.tok, 'supermarket');
  db().prepare('UPDATE game_shop_stock SET stock_hours=0 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket'); // 新号货架默认满 12h，#18 会 STOCK_FULL
  const rs = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(rs.s, 200, JSON.stringify(rs.j));
  assert.equal(rs.j.duration_sec, 10);
  const st = await call('POST', '/api/game/minigame/start', {game_key: 'stock', shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.equal(st.j.duration_sec, 10);
  const ck = await call('POST', '/api/game/minigame/start', {game_key: 'cook', shop_key: 'fastfood', idem_key: idem()}, u.tok);
  assert.equal(ck.s, 200, JSON.stringify(ck.j));
  assert.equal(ck.j.duration_sec, 75);
});

test('tapCount 星级（进货局）：40→3★4 箱、25→2★、10→1★、9→0★、>100 封顶、正确率 <50% 直接 0★', async () => {
  const u = await regUser(2);
  fund(u.uid, 35, 1000000);
  await unlock(u.tok, 'supermarket');
  const r40 = await restock(u.tok, u.uid, {done: 40}, 40);
  assert.equal(r40.stars, 3, JSON.stringify(r40));
  assert.equal(r40.boxes_received, 4);
  assert.equal(r40.hours_added, 12);
  assert.equal(r40.stock_hours, 12);
  assert.equal(r40.tap_count, 40);
  const r25 = await restock(u.tok, u.uid, {done: 25}, 25);
  assert.equal(r25.stars, 2);
  assert.equal(r25.boxes_received, 3);
  assert.equal(r25.stock_hours, 9);
  const r10 = await restock(u.tok, u.uid, {done: 10}, 10);
  assert.equal(r10.stars, 1);
  assert.equal(r10.boxes_received, 2);
  assert.equal(r10.stock_hours, 6);
  const r9 = await restock(u.tok, u.uid, {done: 9}, 9);
  assert.equal(r9.stars, 0);
  assert.equal(r9.boxes_received, 1);
  assert.equal(r9.stock_hours, 3);
  // 防刷：tapCount 150 按 100 封顶 → 3★（done 100 钉死 stock maxActions=100：live 验抓到旧 60 会把 61–100 点的合法局 400 掉）
  const r150 = await restock(u.tok, u.uid, {done: 100}, 150);
  assert.equal(r150.stars, 3);
  assert.equal(r150.tap_count, 100, '封顶 100');
  assert.equal(r150.boxes_received, 4);
  // 上限边界：done 101 超 maxActions → 400 INVALID_SCORE
  db().prepare('UPDATE game_shop_stock SET stock_hours=0 WHERE user_id=? AND shop_key=?').run(u.uid, 'supermarket');
  const rs101 = await call('POST', '/api/game/shop/restock', {shop_key: 'supermarket', idem_key: idem()}, u.tok);
  assert.equal(rs101.s, 200, JSON.stringify(rs101.j));
  const f101 = await call('POST', '/api/game/minigame/finish', {session_id: rs101.j.session_id, ops_summary: {done: 101, errors: 0, max_combo: 0}, score_claim: 10100, tapCount: 101, idem_key: idem()}, u.tok);
  assert.equal(f101.s, 400, JSON.stringify(f101.j));
  assert.equal(f101.j.error.code, 'INVALID_SCORE', JSON.stringify(f101.j));
  // 正确率：40 正确 + 50 放错 = 44% < 50% → 0★（分数 2500 本会是 2★）
  const rAcc = await restock(u.tok, u.uid, {done: 40, errors: 50}, 40);
  assert.equal(rAcc.stars, 0, JSON.stringify(rAcc));
  assert.equal(rAcc.boxes_received, 1);
});

test('不传 tapCount 走原分数星级（旧前端平滑过渡）；quit 减半', async () => {
  const u = await regUser(3);
  fund(u.uid, 35, 1000000);
  await unlock(u.tok, 'supermarket');
  const r30 = await restock(u.tok, u.uid, {done: 30});
  assert.equal(r30.stars, 3, '分数 3000 → 3★');
  assert.equal(r30.boxes_received, 4);
  assert.equal(r30.tap_count, undefined, '不传 tapCount 则响应无 tap_count');
  const rQuit = await restock(u.tok, u.uid, {done: 40}, 40, true);
  assert.equal(rQuit.stars, 3);
  assert.equal(rQuit.boxes_received, 2, '退出局箱数减半');
  assert.equal(rQuit.stock_hours, 6);
});

test('play 局也按 tapCount 算星；cook 局 tapCount 被忽略', async () => {
  const u = await regUser(4);
  fund(u.uid, 35, 1000000);
  await unlock(u.tok, 'supermarket');
  const p40 = await play(u.tok, 'stock', 'supermarket', {done: 40}, 40);
  assert.equal(p40.fin.stars, 3, JSON.stringify(p40.fin));
  assert.equal(p40.fin.tap_count, 40);
  assert.ok(p40.fin.cash_earned > 0, '3★ 有钞票');
  const p5 = await play(u.tok, 'stock', 'supermarket', {done: 5}, 5);
  assert.equal(p5.fin.stars, 0);
  assert.equal(p5.fin.cash_earned, 0, '0★ 无钞票');
  // cook 局传 tapCount 40 也不影响：分数 500 < 600 → 0★
  const c = await play(u.tok, 'cook', 'fastfood', {done: 5}, 40);
  assert.equal(c.fin.stars, 0, 'cook 仍按分数算星');
  assert.equal(c.fin.tap_count, undefined, '非 stock 局不返 tap_count');
});

test('streetSettings 年卡门：无年卡开自动进货 400；已开着重保存不拦；关总能关', async () => {
  const u = await regUser(5);
  const noCard = await call('POST', '/api/game/street/settings', {auto_restock_on: true}, u.tok);
  assert.equal(noCard.s, 400, JSON.stringify(noCard.j));
  assert.equal(noCard.j.error.code, 'AUTO_RESTOCK_NEEDS_YEARLY');
  const p0 = await call('GET', '/api/game/profile', null, u.tok);
  assert.equal(p0.j.auto_restock_on, false, '开关没被打开'); // profile 字段在顶层，不在 .profile 下
  // 有年卡 → 能开
  db().prepare('UPDATE game_profiles SET yearly_expires_at=? WHERE user_id=?').run(nowMs + 365 * DAY, u.uid);
  const on = await call('POST', '/api/game/street/settings', {auto_restock_on: true}, u.tok);
  assert.equal(on.s, 200, JSON.stringify(on.j));
  assert.equal(on.j.settings.auto_restock_on, true);
  // 年卡过期后，已开着的开关重保存（只改音乐）不拦
  db().prepare('UPDATE game_profiles SET yearly_expires_at=? WHERE user_id=?').run(nowMs - 1000, u.uid);
  const resave = await call('POST', '/api/game/street/settings', {music_on: false}, u.tok);
  assert.equal(resave.s, 200, JSON.stringify(resave.j));
  assert.equal(resave.j.settings.auto_restock_on, true, '已开着的重保存不关');
  const resaveOn = await call('POST', '/api/game/street/settings', {auto_restock_on: true}, u.tok);
  assert.equal(resaveOn.s, 200, '已开着再传 true 也不拦');
  // 关开关总能关
  const off = await call('POST', '/api/game/street/settings', {auto_restock_on: false}, u.tok);
  assert.equal(off.s, 200, JSON.stringify(off.j));
  assert.equal(off.j.settings.auto_restock_on, false);
  // 关了之后无年卡再开 → 又拦
  const noCard2 = await call('POST', '/api/game/street/settings', {auto_restock_on: true}, u.tok);
  assert.equal(noCard2.s, 400);
  assert.equal(noCard2.j.error.code, 'AUTO_RESTOCK_NEEDS_YEARLY');
});
