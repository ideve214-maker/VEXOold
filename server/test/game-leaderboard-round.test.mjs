// 冲榜活动页轮次读口（series-ranking-entrance-v1.md §二，批 2）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-leaderboard-round.test.mjs（:memory: 库，不碰线上）
// 覆盖：①无轮次：round null、各榜 idle、rewards 为生效默认表（V6）、last_round null；
// ②开轮：round active、rewards 为开轮快照、ends_at − starts_at = 4 天；
// ③到期后读口惰性结算：round null、last_round 有（快照 + 每榜前 N 名 + VB 发放量），
//    商场/人气/收益 vb_issued = 100+60+60 = 220（1 名 100、2–3 名 60），好友榜 top null、vb_issued = 100+60 = 160；
// ④上轮快照不随事后榜值变（结算后改店等级再读，last_round.top 不变）。
// ⑤每行 level 字段（G9 缺口）：GET /api/game/leaderboard?board= 的 top 行 +
//    last_round.per_board[].top 快照行都带身份等级；好友榜 value 口径 = 人气值
//   （契约 §A17：只排好友、按人气值；与人气榜同一数，朋友圈内排）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;
const advance = ms => { nowMs += ms; };

let srv, base, seq = 0, adminTok;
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'lb_user' + n, email: 'lb' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const round = (tok) => call('GET', '/api/game/leaderboard/round', null, tok);

test('冲榜活动页轮次读口：无轮次/开轮/结算后上轮快照 + VB 发放量', async () => {
  const A = await regUser(1), B = await regUser(2), C = await regUser(3);
  // ① 无轮次
  let r = await round(A.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.round, null);
  assert.deepEqual(r.j.boards.map(b => b.status), ['idle', 'idle', 'idle', 'idle']);
  assert.equal(r.j.rewards.mall[0].vb, 100, '无轮次 rewards 读生效默认表（V6 第 1 档 VB 100）');
  assert.equal(r.j.rewards.mall[0].diamond, 500);
  assert.equal(r.j.rewards.friends[0].vb, 100);
  assert.equal(r.j.last_round, null, '从未结算过，last_round null');

  // 档位拉开：商场等级 A/B 50、C 40；人气 = 快餐店等级×2000 + 1 人才×5000；收益同向拉开
  const setMall = (u, level) => db().prepare(
    "INSERT INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,?,0,100000,6) ON CONFLICT(user_id) DO UPDATE SET mall_level=excluded.mall_level"
  ).run(u, level);
  setMall(A.uid, 50); setMall(B.uid, 50); setMall(C.uid, 40);
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(1000000, A.uid);
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(1000, B.uid);
  db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(1000, C.uid);
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(300, A.uid);
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(200, B.uid);
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(100, C.uid);
  // A、B 互为 VEXO 双向好友；C 无好友
  const lo = Math.min(A.uid, B.uid), hi = Math.max(A.uid, B.uid);
  db().prepare("INSERT INTO friendships(user_lo,user_hi,status,created_at,updated_at) VALUES(?,?, 'accepted',?,?)").run(lo, hi, nowMs, nowMs);
  // 身份等级拉开（每行 level 字段用）：A 30、B 20、C 10
  db().prepare('UPDATE game_profiles SET level=? WHERE user_id=?').run(30, A.uid);
  db().prepare('UPDATE game_profiles SET level=? WHERE user_id=?').run(20, B.uid);
  db().prepare('UPDATE game_profiles SET level=? WHERE user_id=?').run(10, C.uid);
  const board = (tok, b) => call('GET', '/api/game/leaderboard?board=' + b, null, tok);

  // ② 开轮：4 榜 4 天
  const started = await call('POST', '/api/admin/game/leaderboard/start-round', {boards: ['mall', 'popularity', 'income', 'friends'], duration_days: 4}, adminTok);
  assert.equal(started.s, 200, JSON.stringify(started.j));
  const rid = started.j.round.id;
  r = await round(A.tok);
  assert.equal(r.j.round.status, 'active');
  assert.equal(r.j.round.id, rid);
  assert.equal(r.j.round.ends_at - r.j.round.starts_at, 4 * 86400 * 1000);
  assert.deepEqual(r.j.boards.map(b => b.status), ['active', 'active', 'active', 'active']);
  assert.equal(r.j.rewards.mall[0].vb, 100, '进行中轮次 rewards 读开轮快照');
  assert.equal(r.j.last_round, null, '轮次进行中，上轮仍 null');

  // 每行 level 字段 + 好友榜 value 口径（人气值，契约 §A17）
  let lb = await board(A.tok, 'mall');
  assert.equal(lb.s, 200, JSON.stringify(lb.j));
  assert.deepEqual(lb.j.top.map(x => x.user_id), [A.uid, B.uid, C.uid]);
  assert.deepEqual(lb.j.top.map(x => x.level), [30, 20, 10], '商场榜每行带身份等级');
  assert.deepEqual(lb.j.top.map(x => x.value), [50, 50, 40]);
  lb = await board(A.tok, 'friends');
  assert.deepEqual(lb.j.top.map(x => x.user_id), [A.uid, B.uid], '好友榜只排自己的朋友圈（A+B）');
  assert.deepEqual(lb.j.top.map(x => x.value), [605000, 405000], '好友榜 value = 人气值（与人气榜同一数）');
  assert.deepEqual(lb.j.top.map(x => x.level), [30, 20]);
  lb = await board(C.tok, 'friends');
  assert.deepEqual(lb.j.top.map(x => x.user_id), [C.uid], '无好友时好友榜只有自己');
  assert.equal(lb.j.top[0].value, 205000, 'C 的人气值');
  assert.equal(lb.j.top[0].level, 10);
  lb = await board(A.tok, 'income');
  assert.deepEqual(lb.j.top.map(x => x.level), [30, 20, 10], '收益榜每行带身份等级');

  // ③ 到期后读口惰性结算 → last_round
  advance(4 * 86400 * 1000 + 1000);
  r = await round(A.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.round, null, '到期后无进行中轮次');
  assert.equal(r.j.rewards.mall[0].vb, 100, '无轮次 rewards 回到生效默认表');
  const last = r.j.last_round;
  assert.ok(last, '结算后 last_round 应有');
  assert.equal(last.id, rid);
  assert.equal(last.settled_at, nowMs);
  assert.deepEqual(last.boards, ['mall', 'popularity', 'income', 'friends']);
  assert.equal(last.rewards_snapshot.mall[0].vb, 100);
  const mall = last.per_board.find(b => b.board === 'mall');
  assert.equal(mall.ranked_users, 3); assert.equal(mall.mails_issued, 3);
  assert.equal(mall.vb_issued, 220, '商场榜 VB 发放量 = 100 + 60 + 60（1 名 100、2–3 名 60）');
  assert.deepEqual(mall.top.map(x => x.user_id), [A.uid, B.uid, C.uid]);
  assert.deepEqual(mall.top.map(x => x.level), [30, 20, 10], '上轮快照商场榜每行带等级');
  assert.equal(mall.top[0].value, 50); assert.equal(mall.top[0].rank, 1);
  assert.equal(mall.top[2].value, 40); assert.equal(mall.top[2].rank, 3);
  assert.equal(mall.top[0].nickname, 'lb_user1');
  const pop = last.per_board.find(b => b.board === 'popularity');
  assert.equal(pop.vb_issued, 220);
  assert.deepEqual(pop.top.map(x => x.value), [605000, 405000, 205000]);
  assert.deepEqual(pop.top.map(x => x.level), [30, 20, 10], '上轮快照人气榜每行带等级');
  const inc = last.per_board.find(b => b.board === 'income');
  assert.equal(inc.vb_issued, 220);
  assert.deepEqual(inc.top.map(x => x.user_id), [A.uid, B.uid, C.uid]);
  assert.deepEqual(inc.top.map(x => x.level), [30, 20, 10], '上轮快照收益榜每行带等级');
  const fr = last.per_board.find(b => b.board === 'friends');
  assert.equal(fr.top, null, '好友榜无全服统一前 N 名，top 为 null');
  assert.equal(fr.ranked_users, 2, '只有 A/B 两人有 ≥2 人的朋友圈');
  assert.equal(fr.mails_issued, 2);
  assert.equal(fr.vb_issued, 160, '好友榜 VB 发放量 = 100 + 60');

  // ④ 上轮快照不随事后榜值变：把 C 的店等级改成超过 A，再读 last_round.top 不变
  db().prepare("UPDATE game_shops SET level=? WHERE user_id=? AND shop_key='fastfood'").run(999, C.uid);
  const r2 = await round(A.tok);
  assert.deepEqual(r2.j.last_round.per_board.find(b => b.board === 'popularity').top.map(x => x.user_id), [A.uid, B.uid, C.uid]);
});
