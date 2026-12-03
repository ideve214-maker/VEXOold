// 会馆系统 V1.2（2026-12-02 主聊派单，item 4 会馆先；Guild V1.2 已批）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-guild.test.mjs（:memory: 库，不碰线上）
// 覆盖：① guild() 未加会馆；② 建会馆（等级门/钻石不足/名太短/重名/已加会馆/成功扣钻）；
// ③ 加会馆（公开直进/审核申请+批/满员/24h 冷却）；④ 退出（会长不能退/成员退+冷却/贡献度留会馆）；
// ⑤ 踢人/转让/任免/改名/解散；⑥ 任务（捐任务领取扣费/收钱 5 次/拍戏 1 部/奖励 1:1 转会馆币）；
// ⑦ 建设 4 法（次数上限/月卡钻石免费/贡献度 1:1）；⑧ 会馆商店（成员门/会馆等级门/会馆币不足/限购/钻石奖）；
// ⑨ 聊天/公告/派遣（管理层上限 = 会馆等级/加成进 eps）；⑩ 幂等重放不双扣。
// 时间可控（createApp clock）：当日 3 任务取 dayNum % 4 == 2 的日子（收钱/拍戏/捐钞票，全能测到）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const DAY = 86400000;
const dayNumOf = utcMs => Math.floor((utcMs - 8 * 3600 * 1000) / DAY);
let nowMs = Date.UTC(2026, 11, 2) + 12 * 3600 * 1000;
while (dayNumOf(nowMs) % 4 !== 2) nowMs += DAY;
const clock = () => nowMs;
const advance = ms => { nowMs += ms; };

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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'guild_user' + n, email: 'guild' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const profile = uid => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const setProfile = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_profiles SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const giveMat = (uid, key, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, key, n);
const guild = tok => call('GET', '/api/game/guild', null, tok);
const createGuild = (tok, name, motto = '一起开店', type = 'public') => call('POST', '/api/game/guild/create', {name, motto, type, idem_key: idem()}, tok);
const joinGuild = (tok, gid) => call('POST', '/api/game/guild/join', {guild_id: gid, idem_key: idem()}, tok);
const errCode = j => (j.error && j.error.code) || j.code || '';

test('guild() 未加会馆：member false、guild null、任务空、商店 23 件', async () => {
  const {tok} = await regUser(1);
  const r = await guild(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.member, false);
  assert.equal(r.j.guild, null);
  assert.deepEqual(r.j.tasks, []);
  assert.equal(r.j.shop.length, 23, '会馆商城 23 件（21 件 + 阅历卡 2 件 V3 §15）');
  assert.equal(r.j.coins.guild_coin, 0);
});

test('建会馆：等级门/钻石不足/名太短/成功扣钻 200/重名/已加会馆', async () => {
  const u = await regUser(2);
  // 等级 <10 拦
  let r = await createGuild(u.tok, '星光会');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LEVEL_LOW');
  setProfile(u.uid, {level: 10});
  // 钻石不足拦
  r = await createGuild(u.tok, '星光会');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_DIAMOND');
  setProfile(u.uid, {diamond: 500});
  // 名太短拦
  r = await createGuild(u.tok, '星');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BAD_PARAM');
  // 成功：扣 200 钻，会长是自己
  r = await createGuild(u.tok, '星光会', '星光不负赶路人');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.guild.name, '星光会');
  assert.equal(r.j.guild.level, 1);
  assert.equal(r.j.guild.members, 1);
  assert.equal(r.j.guild.max_members, 20);
  assert.equal(r.j.diamond, 300);
  assert.equal(profile(u.uid).diamond, 300);
  // 重名拦（另一人建同名）
  const u2 = await regUser(3);
  setProfile(u2.uid, {level: 10, diamond: 500});
  r = await createGuild(u2.tok, '星光会');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_NAME_TAKEN');
  // 已加会馆拦（再建一个）
  r = await createGuild(u.tok, '第二会');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'ALREADY_IN_GUILD');
});

test('加会馆：公开直进/审核申请+批/24h 冷却/会长不能退', async () => {
  const leader = await regUser(4);
  setProfile(leader.uid, {level: 10, diamond: 500});
  const c = await createGuild(leader.tok, '璀璨会', '一起把店开大', 'public');
  assert.equal(c.s, 200, JSON.stringify(c.j));
  const gid = c.j.guild.id;
  // 公开直进
  const m = await regUser(5);
  setProfile(m.uid, {level: 10});
  let r = await joinGuild(m.tok, gid);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.guild.members, 2);
  // 会长不能直接退
  r = await call('POST', '/api/game/guild/leave', {idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_LEADER_CANNOT_LEAVE');
  // 成员退：贡献度留会馆（退前先做一次免费建设 +10）
  await call('POST', '/api/game/guild/contribute', {kind: 'free', idem_key: idem()}, m.tok);
  const before = (await guild(leader.tok)).j.guild.contribution;
  assert.equal(before, 10);
  r = await call('POST', '/api/game/guild/leave', {idem_key: idem()}, m.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const after = (await guild(leader.tok)).j.guild;
  assert.equal(after.contribution, 10, '退出贡献度留会馆');
  assert.equal(after.members, 1);
  // 24h 内不能加新会馆
  r = await joinGuild(m.tok, gid);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_COOLDOWN');
  // 25h 后能加
  advance(25 * 3600 * 1000);
  r = await joinGuild(m.tok, gid);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  // 审核会馆：申请 + 会长批
  const rl = await regUser(6);
  setProfile(rl.uid, {level: 10, diamond: 500});
  const c2 = await createGuild(rl.tok, '先锋会', '走在最前面', 'review');
  assert.equal(c2.s, 200, JSON.stringify(c2.j));
  const gid2 = c2.j.guild.id;
  const ap = await regUser(7);
  setProfile(ap.uid, {level: 10});
  r = await joinGuild(ap.tok, gid2);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.applied, true);
  assert.equal(r.j.status, 'pending');
  // 未批之前不在会馆里
  assert.equal((await guild(ap.tok)).j.member, false);
  // 会长批
  const apps = (await guild(rl.tok)).j.applications;
  assert.equal(apps.length, 1);
  r = await call('POST', '/api/game/guild/apply', {application_id: apps[0].id, approve: true, idem_key: idem()}, rl.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.approved, true);
  assert.equal((await guild(ap.tok)).j.member, true);
});

test('踢人/转让/任免/改名/解散', async () => {
  const leader = await regUser(8);
  setProfile(leader.uid, {level: 10, diamond: 500});
  const c = await createGuild(leader.tok, '午夜会');
  const gid = c.j.guild.id;
  const m1 = await regUser(9); setProfile(m1.uid, {level: 10});
  const m2 = await regUser(10); setProfile(m2.uid, {level: 10});
  const m3 = await regUser(11); setProfile(m3.uid, {level: 10});
  await joinGuild(m1.tok, gid); await joinGuild(m2.tok, gid); await joinGuild(m3.tok, gid);
  // 任免副会长：最多 2 名
  let r = await call('POST', '/api/game/guild/promote', {user_id: m1.uid, role: 'vice', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  r = await call('POST', '/api/game/guild/promote', {user_id: m2.uid, role: 'vice', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200);
  r = await call('POST', '/api/game/guild/promote', {user_id: m3.uid, role: 'vice', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_VICE_FULL');
  // 副会长不能踢其他副会长
  r = await call('POST', '/api/game/guild/kick', {user_id: m2.uid, idem_key: idem()}, m1.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_CANNOT_KICK_VICE');
  // 会长踢人：被踢的 24h 冷却
  r = await call('POST', '/api/game/guild/kick', {user_id: m3.uid, idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal((await guild(leader.tok)).j.guild.members, 3);
  r = await joinGuild(m3.tok, gid);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_COOLDOWN');
  // 转让会长：原会长变成员，新会长是 m1
  r = await call('POST', '/api/game/guild/transfer', {user_id: m1.uid, idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.guild.leader_id, m1.uid);
  // 原会长现在是成员，能退了
  r = await call('POST', '/api/game/guild/leave', {idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  // 改名：每周 1 次（新会长 m1 改）
  r = await call('POST', '/api/game/guild/update', {name: '午夜新会', idem_key: idem()}, m1.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.guild.name, '午夜新会');
  r = await call('POST', '/api/game/guild/update', {name: '再改一名', idem_key: idem()}, m1.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_RENAME_COOLDOWN');
  // 解散：成员全清，冷却 24h
  r = await call('POST', '/api/game/guild/dissolve', {idem_key: idem()}, m1.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal((await guild(m1.tok)).j.member, false);
  assert.equal((await guild(m2.tok)).j.member, false);
});

test('任务：捐钞票领取扣费 + 奖励 1:1；收钱 5 次；捐星光碎片 1 次', async () => {
  const leader = await regUser(12);
  giveMat(leader.uid, 'film_roll', 5); // P1 ③ 起拍戏耗胶卷 ×1
  setProfile(leader.uid, {level: 10, diamond: 500, cash: 100000});
  const c = await createGuild(leader.tok, '任务会');
  assert.equal(c.s, 200, JSON.stringify(c.j));
  const g = await guild(leader.tok);
  // 当日 3 任务应为收钱/捐钞票/捐星光（dayNum % 5 == 0；差旅进池后轮换从 4 项变 5 项，拍戏今日未发到——见下个测试补拍戏钩子）
  const keys = g.j.tasks.map(t => t.key);
  assert.deepEqual(keys.sort(), ['guild_collect', 'guild_donate_cash', 'guild_donate_star'].sort(), JSON.stringify(keys));
  // 捐钞票：领取时扣 10000 钞票，得 15 会馆币（任务奖）+ 10 贡献度（1:1 再得 10 会馆币）= 25 会馆币
  let r = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_donate_cash', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.reward.contribution, 10);
  assert.equal(r.j.reward.guild_coin, 25);
  assert.equal(profile(leader.uid).cash, 90000);
  assert.equal(matCount(leader.uid, 'club_coin'), 25);
  assert.equal((await guild(leader.tok)).j.guild.contribution, 10);
  // 再领报已领
  r = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_donate_cash', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'ALREADY_CLAIMED');
  // 收钱 5 次：先领报未完成，收 5 次后可领
  r = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_collect', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'NOT_READY');
  // 收钱任务 10 分钟桶（主聊 2026-12-03 定）：每次空收之间隔 11 分钟，否则桶没到不 bump。
  for (let i = 0; i < 5; i++) {
    advance(11 * 60 * 1000);
    const cr = await call('POST', '/api/game/collect', {shop_key: 'all', idem_key: idem()}, leader.tok);
    assert.equal(cr.s, 200, JSON.stringify(cr.j));
  }
  const g2 = await guild(leader.tok);
  const ct = g2.j.tasks.find(t => t.key === 'guild_collect');
  assert.equal(ct.status, 'claimable');
  assert.equal(ct.progress, 5);
  r = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_collect', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.reward.guild_coin, 20, '收钱奖 10 + 贡献度 1:1 10');
  // 捐星光碎片 1 次：领取时扣 5 星光碎片，得 15 会馆币（任务奖）+ 10 贡献度（1:1 再得 10 会馆币）= 25 会馆币
  giveMat(leader.uid, 'star_shard', 5);
  r = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_donate_star', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.reward.guild_coin, 25);
  assert.equal(r.j.reward.contribution, 10);
  // 3 任务全做完：贡献度 30，会馆币 25+20+25=70
  assert.equal((await guild(leader.tok)).j.guild.contribution, 30);
  assert.equal(matCount(leader.uid, 'club_coin'), 70);
});

test('拍戏钩子：guild_film 行存在时拍戏 1 部推进到可领（今日轮换未发到，用 DB 种行）', async () => {
  const leader = await regUser(22);
  giveMat(leader.uid, 'film_roll', 5); // P1 ③ 起拍戏耗胶卷 ×1
  setProfile(leader.uid, {level: 10, diamond: 500, cash: 100000});
  const c = await createGuild(leader.tok, '拍戏会');
  assert.equal(c.s, 200, JSON.stringify(c.j));
  const gid = c.j.guild.id;
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(nowMs));
  db().prepare('INSERT OR IGNORE INTO game_guild_tasks(user_id,guild_id,day_key,task_key,progress,target,status) VALUES(?,?,?,?,?,?,?)').run(leader.uid, gid, today, 'guild_film', 0, 1, 'todo');
  let r = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_film', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'NOT_READY');
  const sr = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', script_key: 'small', idem_key: idem()}, leader.tok);
  assert.equal(sr.s, 200, JSON.stringify(sr.j));
  r = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_film', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.reward.guild_coin, 30, '拍戏奖 20 + 贡献度 1:1 10');
});

test('建设 4 法：次数上限/月卡钻石免费/贡献度 1:1 转会馆币', async () => {
  const leader = await regUser(13);
  setProfile(leader.uid, {level: 10, diamond: 1000, cash: 100000});
  await createGuild(leader.tok, '建设会');
  const contrib = (tok, kind) => call('POST', '/api/game/guild/contribute', {kind, idem_key: idem()}, tok);
  // 钞票建设：2 次/天，+20/次
  let r = await contrib(leader.tok, 'cash');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.contribution_gained, 20);
  assert.equal(r.j.free, false);
  r = await contrib(leader.tok, 'cash');
  assert.equal(r.s, 200);
  r = await contrib(leader.tok, 'cash');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_LIMIT');
  // 免费建设：5 次/天，+10/次
  for (let i = 0; i < 5; i++) { r = await contrib(leader.tok, 'free'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  r = await contrib(leader.tok, 'free');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_LIMIT');
  // 钻石建设：1 次/天，+200/次（无卡扣 200 钻；建馆已扣 200，1000→800→600）
  r = await contrib(leader.tok, 'diamond');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.contribution_gained, 200);
  assert.equal(profile(leader.uid).diamond, 600);
  r = await contrib(leader.tok, 'diamond');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_LIMIT');
  // 工具箱建设：无工具箱报材料不足
  r = await contrib(leader.tok, 'toolbox');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_MATERIAL');
  giveMat(leader.uid, 'toolbox', 1);
  r = await contrib(leader.tok, 'toolbox');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.contribution_gained, 1000);
  // 贡献度：钞票 40 + 免费 50 + 钻石 200 + 工具箱 1000 = 1290；会馆币 1:1 同数
  assert.equal((await guild(leader.tok)).j.guild.contribution, 1290);
  assert.equal(matCount(leader.uid, 'club_coin'), 1290);
  // 月卡：钻石建设免费（新的一天，钻石不扣）
  advance(DAY);
  setProfile(leader.uid, {monthly_expires_at: nowMs + 30 * DAY});
  r = await contrib(leader.tok, 'diamond');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.free, true);
  assert.equal(profile(leader.uid).diamond, 600, '月卡钻石建设不扣钻');
  // 免费的就是当日 1 次，再做报限
  r = await contrib(leader.tok, 'diamond');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_LIMIT');
});

test('会馆商店：成员门/会馆等级门/会馆币不足/限购/钻石奖/幂等重放', async () => {
  const outsider = await regUser(14);
  setProfile(outsider.uid, {level: 10});
  // 未加会馆买报 NOT_IN_GUILD
  let r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_star_shard_10', idem_key: idem()}, outsider.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'NOT_IN_GUILD');
  const leader = await regUser(15);
  setProfile(leader.uid, {level: 10, diamond: 500});
  await createGuild(leader.tok, '商店会');
  // 会馆币不足
  r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_star_shard_10', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_GUILD_COIN');
  // 会馆等级门：钻石 ×500 要 7 级
  giveMat(leader.uid, 'club_coin', 20000);
  r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_diamond_500', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LEVEL_LOW');
  // 星光碎片 ×10：50 会馆币，日限 3
  r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_star_shard_10', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(leader.uid, 'star_shard'), 10);
  assert.equal(matCount(leader.uid, 'club_coin'), 20000 - 50);
  await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_star_shard_10', idem_key: idem()}, leader.tok);
  await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_star_shard_10', idem_key: idem()}, leader.tok);
  r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_star_shard_10', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LIMIT_REACHED');
  // 钻石 ×50：会馆 5 级门——先把贡献度刷到 5 级（60000），用工具箱建设太慢，直接改库（测购买口径，不测升级）
  db().prepare('UPDATE game_guilds SET level=5, contribution=60000 WHERE leader_id=?').run(leader.uid);
  giveMat(leader.uid, 'club_coin', 1000);
  const d0 = profile(leader.uid).diamond;
  r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_diamond_50', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(profile(leader.uid).diamond, d0 + 50, '钻石 ×50 具名定额发钻');
  // 幂等重放：同一 idem_key 再买一次不双扣
  const key = idem();
  r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_star_shard_10', idem_key: key}, leader.tok);
  assert.equal(r.s, 400, '当日已买满 3 次，重放也应是 LIMIT_REACHED 的首次结果');
  // 换个未限购的商品测重放不双扣
  const key2 = idem();
  const c0 = matCount(leader.uid, 'club_coin');
  r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_freshness_10', idem_key: key2}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const c1 = matCount(leader.uid, 'club_coin');
  r = await call('POST', '/api/game/guild/shop/buy', {sku: 'guild_freshness_10', idem_key: key2}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(leader.uid, 'club_coin'), c1, '重放不双扣');
  assert.equal(r.j.idempotent, true);
});

test('聊天/公告/派遣：权限/管理层上限/加成进 eps', async () => {
  const leader = await regUser(16);
  setProfile(leader.uid, {level: 10, diamond: 500});
  await createGuild(leader.tok, '聊天会');
  const m = await regUser(17); setProfile(m.uid, {level: 10});
  const gid = (await guild(leader.tok)).j.guild.id;
  await joinGuild(m.tok, gid);
  // 未加会馆发聊天拦（用 outsider）
  const out = await regUser(18); setProfile(out.uid, {level: 10});
  let r = await call('POST', '/api/game/guild/chat', {text: '你好', idem_key: idem()}, out.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'NOT_IN_GUILD');
  // 成员发聊天
  r = await call('POST', '/api/game/guild/chat', {text: '大家好', idem_key: idem()}, m.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const g = await guild(leader.tok);
  assert.equal(g.j.chat.length, 1);
  assert.equal(g.j.chat[0].text, '大家好');
  // 成员发公告拦
  r = await call('POST', '/api/game/guild/announce', {text: '我是成员', idem_key: idem()}, m.tok);
  assert.equal(r.s, 403); assert.equal(errCode(r.j), 'GUILD_NO_PERMISSION');
  // 会长发公告
  r = await call('POST', '/api/game/guild/announce', {text: '本周多做任务', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal((await guild(leader.tok)).j.guild.announcement, '本周多做任务');
  // 派遣：会长指派成员的人才（管理层上限 = 会馆等级 1 级 = 1 人）
  const staffRow = db().prepare('SELECT staff_key FROM game_staff WHERE user_id=?').get(m.uid);
  assert.ok(staffRow, '成员应有种子人才');
  // 把成员人才能力值抬高（dispatch_level 200 + star 11 → 能力值约 211,010 → 加成约 5.27%）
  db().prepare('UPDATE game_staff SET dispatch_level=200, star=11 WHERE user_id=? AND staff_key=?').run(m.uid, staffRow.staff_key);
  const before = await call('GET', '/api/game/state', null, leader.tok);
  assert.equal(before.s, 200, JSON.stringify(before.j));
  const epsBefore = before.j.total_eps_per_sec;
  r = await call('POST', '/api/game/guild/managers', {user_id: m.uid, staff_key: staffRow.staff_key, position: '部长', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.managers.length, 1);
  // 1 级会馆只能 1 名管理层，再指派报满
  const m2 = await regUser(19); setProfile(m2.uid, {level: 10});
  await joinGuild(m2.tok, gid);
  const staff2 = db().prepare('SELECT staff_key FROM game_staff WHERE user_id=?').get(m2.uid);
  r = await call('POST', '/api/game/guild/managers', {user_id: m2.uid, staff_key: staff2.staff_key, position: '干事', idem_key: idem()}, leader.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'GUILD_MANAGERS_FULL');
  // 派遣后全员 eps 上涨（会长自己的总 eps）
  const after = await call('GET', '/api/game/state', null, leader.tok);
  assert.equal(after.s, 200, JSON.stringify(after.j));
  assert.ok(after.j.total_eps_per_sec > epsBefore, `派遣加成应进总 eps：${epsBefore} → ${after.j.total_eps_per_sec}`);
  // 成员指派报无权限
  r = await call('POST', '/api/game/guild/managers', {user_id: m.uid, staff_key: staffRow.staff_key, idem_key: idem()}, m.tok);
  assert.equal(r.s, 403); assert.equal(errCode(r.j), 'GUILD_NO_PERMISSION');
});

test('幂等重放：建会馆/加会馆/建设不双扣', async () => {
  const leader = await regUser(20);
  setProfile(leader.uid, {level: 10, diamond: 500, cash: 100000});
  const key = idem();
  let r = await call('POST', '/api/game/guild/create', {name: '幂等会', motto: 'm', type: 'public', idem_key: key}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(profile(leader.uid).diamond, 300);
  r = await call('POST', '/api/game/guild/create', {name: '幂等会', motto: 'm', type: 'public', idem_key: key}, leader.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.idempotent, true);
  assert.equal(profile(leader.uid).diamond, 300, '重放不双扣钻');
  const gid = r.j.guild.id;
  const m = await regUser(21); setProfile(m.uid, {level: 10});
  const key2 = idem();
  r = await call('POST', '/api/game/guild/join', {guild_id: gid, idem_key: key2}, m.tok);
  assert.equal(r.s, 200);
  r = await call('POST', '/api/game/guild/join', {guild_id: gid, idem_key: key2}, m.tok);
  assert.equal(r.s, 200);
  assert.equal(r.j.idempotent, true);
  assert.equal((await guild(leader.tok)).j.guild.members, 2, '重放不重复加人');
});
