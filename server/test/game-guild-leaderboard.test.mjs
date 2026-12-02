// 会馆排行读口（主聊 2026-12-03 03:00 派单，按策划定口径：按周贡献排名，返回会馆列表 +
// 我的会馆排名 + 距上一名差多少 + VB 奖励 tiers；结算已在 settleRound 里，本批只补读口）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-guild-leaderboard.test.mjs（:memory: 库，不碰线上）
// 覆盖：① 3 会馆按周贡献倒序 + 前 10 行形状 + 我的排名/距上一名差 + VB 奖励 tiers 原样；
//       ② 第 1 名 gap_to_prev 0；③ 未加会馆：my_guild/my_rank null、gap 0、top 照常；
//       ④ 跨周懒重置：上周 week_key 的会馆读口时周贡献清零、排名重排；
//       ⑤ 并列：同贡献两会馆都进榜、名次连续、顺序与结算同一条 q.guildRanking 查询一致。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'glb_user' + n, email: 'glb' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const setProfile = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_profiles SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const mkGuild = async (n, name) => {
  const u = await regUser(n);
  setProfile(u.uid, {level: 10, diamond: 200});
  const r = await call('POST', '/api/game/guild/create', {name, motto: '一起开店', type: 'public', idem_key: idem()}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return {...u, gid: r.j.guild.id};
};
const setWeekContrib = (gid, n) => db().prepare('UPDATE game_guilds SET contribution_week=? WHERE id=?').run(n, gid);
const lb = tok => call('GET', '/api/game/guild/leaderboard', null, tok);
const expectedRewards = [
  {rankMin: 1, rankMax: 1, vb: 5, guild_coin: 500, diamond: 100},
  {rankMin: 2, rankMax: 3, vb: 2, guild_coin: 300, diamond: 50},
  {rankMin: 4, rankMax: 10, vb: 0, guild_coin: 100, diamond: 20},
  {rankMin: 11, rankMax: null, vb: 0, guild_coin: 50, diamond: 0},
];

test('① 3 会馆按周贡献倒序 + 我的排名/距上一名差 + VB 奖励 tiers', async () => {
  const A = await mkGuild(1, '甲会馆');
  const B = await mkGuild(2, '乙会馆');
  const C = await mkGuild(3, '丙会馆');
  setWeekContrib(A.gid, 5000);
  setWeekContrib(B.gid, 3000);
  setWeekContrib(C.gid, 1000);
  const r = await lb(B.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.top.map(t => [t.guild_id, t.weekly_contribution, t.rank]), [[A.gid, 5000, 1], [B.gid, 3000, 2], [C.gid, 1000, 3]]);
  assert.deepEqual(r.j.top[0], {rank: 1, guild_id: A.gid, name: '甲会馆', level: 1, weekly_contribution: 5000});
  assert.deepEqual(r.j.my_guild, {guild_id: B.gid, name: '乙会馆', level: 1, rank: 2, weekly_contribution: 3000});
  assert.equal(r.j.my_rank, 2);
  assert.equal(r.j.gap_to_prev, 2000, '距上一名差 = 5000 − 3000');
  assert.deepEqual(r.j.rewards, expectedRewards);
  assert.equal(CFG.guild.rankingRewards.length, 4, '奖励 tiers 与配置同源');
});

test('② 第 1 名 gap_to_prev 0；③ 未加会馆 my_guild/my_rank null、gap 0、top 照常', async () => {
  // 同文件共用一个 :memory: 库：① 的 3 会馆还在——本测用 9000/8000 压过它们
  const A = await mkGuild(4, '丁会馆');
  const B = await mkGuild(5, '戊会馆');
  setWeekContrib(A.gid, 9000);
  setWeekContrib(B.gid, 8000);
  let r = await lb(A.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.top[0].guild_id, A.gid);
  assert.equal(r.j.top[0].weekly_contribution, 9000);
  assert.equal(r.j.top[0].rank, 1);
  assert.equal(r.j.my_rank, 1);
  assert.equal(r.j.gap_to_prev, 0, '第 1 名无上一名，差 0（与 #20 同口径）');
  assert.equal(r.j.my_guild.rank, 1);
  const solo = await regUser(6);
  r = await lb(solo.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.my_guild, null);
  assert.equal(r.j.my_rank, null);
  assert.equal(r.j.gap_to_prev, 0);
  assert.equal(r.j.top[0].weekly_contribution, 9000, '未加会馆也能看榜');
  assert.equal(r.j.top.length, 5, '① 的 3 个 + 本测 2 个');
});

test('④ 跨周懒重置：上周 week_key 的会馆读口时周贡献清零、排名重排', async () => {
  const A = await mkGuild(7, '己会馆');
  const B = await mkGuild(8, '庚会馆');
  setWeekContrib(A.gid, 7000);
  setWeekContrib(B.gid, 6000);
  // A 的 week_key 拨到很久以前的周一：读口时 refreshGuildWeek 认出跨周，清零
  db().prepare("UPDATE game_guilds SET week_key='2020-01-06' WHERE id=?").run(A.gid);
  const r = await lb(B.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const rowA = r.j.top.find(t => t.guild_id === A.gid);
  const rowB = r.j.top.find(t => t.guild_id === B.gid);
  assert.equal(rowA.weekly_contribution, 0, '跨周会馆周贡献清零');
  assert.equal(rowA.rank, 7, '清零后掉到最后（9000/8000/6000/5000/3000/1000/0）');
  assert.equal(rowB.rank, 3, '庚会馆升到第 3');
  assert.equal(r.j.my_rank, 3, 'B 的排名同步变');
  assert.equal(db().prepare('SELECT contribution_week FROM game_guilds WHERE id=?').get(A.gid).contribution_week, 0, '库里也清零了');
});

test('⑤ 并列：同贡献两会馆都进榜、名次连续、顺序与结算同一条查询一致', async () => {
  const A = await mkGuild(9, '辛会馆');
  const B = await mkGuild(10, '壬会馆');
  setWeekContrib(A.gid, 9500);
  setWeekContrib(B.gid, 9500);
  const r = await lb(A.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.top.slice(0, 2).map(t => t.weekly_contribution), [9500, 9500]);
  assert.deepEqual(r.j.top.slice(0, 2).map(t => t.rank), [1, 2]);
  const sqlOrder = db().prepare('SELECT id FROM game_guilds ORDER BY contribution_week DESC').all().map(x => x.id);
  assert.deepEqual(r.j.top.map(t => t.guild_id), sqlOrder.slice(0, 10), '读口顺序 = q.guildRanking（结算同款）顺序');
});
