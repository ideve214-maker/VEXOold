// 游戏 AI 会馆发言试点 V1（主聊 2026-12-03 03:29 定，AI 双通道 5 决定）。
// V1 只做会馆发言快通道、模板消息、不调 LLM；总闸 GAME_AI_SCHEDULER=1（默认关），管理端开关 enabled。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-ai-pilot.test.mjs（:memory: 库，不碰线上）
// 覆盖：①状态默认；②无会馆分发 no_guilds（不发明系统会馆）；③分发均分 + 容量 + 幂等；
//       ④tick 首轮只排期不发；⑤到点各发 1 条（发帖人是 AI 会员、文案是模板、流水有行）；
//       ⑥未到点不发；⑦再到点再发；⑧小时上限；⑨凌晨静默；⑩关闭不发；⑪定时器不开（环境开关关）；
//       ⑫管理端校验。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起（活跃时段）；静默测跳到 03:00。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG} from '../game-config.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
const clock = () => nowMs;

let srv, base, seq = 0;
const idem = () => 'idem-aipilot-' + (++seq) + '-' + nowMs;
let adminTok, leaderUid;
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1', clock});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'aipilot_leader', email: 'aipilot_leader@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  leaderUid = reg.j.user.id;
  const login = await call('POST', '/api/admin/auth/login', {username: 'ops_usr', password: 'OpsUsrPass1'});
  assert.equal(login.s, 200, JSON.stringify(login.j));
  adminTok = login.j.token;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const db = () => srv.db;
const aiStatus = () => call('GET', '/api/admin/game/ai-pilot', null, adminTok);
const aiWrite = (body) => call('POST', '/api/admin/game/ai-pilot', {idem_key: idem(), ...body}, adminTok);
const addInternalUsers = (prefix, n) => {
  const ids = [];
  for (let i = 0; i < n; i++) {
    const r = db().prepare("INSERT INTO users(username,email,password_hash,badge,created_at) VALUES(?,?,?,?,?)").run(`${prefix}_${i}`, `${prefix}_${i}@x.test`, 'x', 'internal', nowMs);
    ids.push(Number(r.lastInsertRowid));
  }
  return ids;
};
const addGuild = (name) => {
  const r = db().prepare('INSERT INTO game_guilds(name,motto,type,level,contribution,contribution_week,week_key,leader_id,announcement,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(name, '', 'public', 1, 0, 0, '', leaderUid, '', nowMs);
  return Number(r.lastInsertRowid);
};
const aiMembersOf = (gid) => db().prepare("SELECT m.user_id FROM game_guild_members m JOIN users u ON u.id=m.user_id WHERE m.guild_id=? AND u.badge='internal'").all(gid).map(x => x.user_id);
const chatOf = (gid) => db().prepare('SELECT * FROM game_guild_chat WHERE guild_id=? ORDER BY created_at').all(gid);
const ledgerChatCount = (gid) => db().prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE reason='guild_chat' AND ref_id=?").get(`guild:${gid}`).n;
const TEMPLATES = GAME_CONFIG.gameAi.chatTemplates;

test('① 状态默认：环境开关关、未运行、未启用、目标 100、节奏 3–10 分钟/12 条/7–1 点', async () => {
  const r = await aiStatus();
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.env_enabled, false);
  assert.equal(r.j.running, false);
  assert.equal(r.j.enabled, false);
  assert.equal(r.j.account_target, 100);
  assert.equal(r.j.interval_min_sec, 180);
  assert.equal(r.j.interval_max_sec, 600);
  assert.equal(r.j.hourly_cap, 12);
  assert.equal(r.j.active_start_hour, 7);
  assert.equal(r.j.active_end_hour, 1);
  assert.equal(r.j.tick_sec, 60);
  assert.equal(r.j.guild_count, 0);
  assert.equal(r.j.assigned_accounts, 0);
  assert.equal(r.j.internal_accounts, 0);
});

test('② 无会馆分发：no_guilds，不发明系统会馆', async () => {
  const r = await aiWrite({enabled: true, distribute: true});
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.enabled, true);
  assert.equal(r.j.distribution.reason, 'no_guilds');
  assert.equal(r.j.distribution.distributed, 0);
  assert.equal(r.j.guild_count, 0, '没有凭空造出会馆');
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_guilds').get().n, 0);
});

test('③ 分发均分 + 容量 + 幂等：10 个 5/5 分，50 个 20/20 满、10 个放不下', async () => {
  const uids = addInternalUsers('vx_p', 50);
  assert.equal(uids.length, 50);
  const gA = addGuild('试点甲会');
  const gB = addGuild('试点乙会');
  const w1 = await aiWrite({account_target: 10, distribute: true});
  assert.equal(w1.s, 200, JSON.stringify(w1.j));
  assert.equal(w1.j.distribution.distributed, 10);
  assert.equal(w1.j.distribution.reason, 'ok');
  assert.deepEqual(aiMembersOf(gA).length, 5, '甲会 5 个');
  assert.deepEqual(aiMembersOf(gB).length, 5, '乙会 5 个');
  const w2 = await aiWrite({account_target: 50, distribute: true});
  assert.equal(w2.j.distribution.distributed, 30, '再分 30 个');
  assert.equal(w2.j.distribution.reason, 'capacity', '2 会各 20 满员，10 个放不下');
  assert.equal(w2.j.distribution.unplaced, 10);
  assert.equal(aiMembersOf(gA).length, 20);
  assert.equal(aiMembersOf(gB).length, 20);
  assert.equal(w2.j.assigned_accounts, 40);
  const w3 = await aiWrite({distribute: true});
  assert.equal(w3.j.distribution.distributed, 0, '重跑不再分');
  assert.equal(w3.j.distribution.already_in_guild, 40);
  assert.equal(w3.j.distribution.unplaced, 10);
  // 分发只加人不减人：目标数调小不踢人
  const w4 = await aiWrite({account_target: 5, distribute: true});
  assert.equal(w4.j.distribution.distributed, 0);
  assert.equal(w4.j.assigned_accounts, 40);
  await aiWrite({account_target: 100}); // 恢复默认目标，供 tick 测用
});

test('④ tick 首轮只排期不发', async () => {
  const t = srv.game.aiPilotTick();
  assert.equal(t.posted, 0);
  assert.equal(t.per_guild.length, 2);
  assert.ok(t.per_guild.every(x => x.reason === 'scheduled'), JSON.stringify(t));
  const gA = db().prepare("SELECT id FROM game_guilds WHERE name='试点甲会'").get().id;
  const gB = db().prepare("SELECT id FROM game_guilds WHERE name='试点乙会'").get().id;
  assert.equal(chatOf(gA).length + chatOf(gB).length, 0);
});

test('⑤ 到点各发 1 条：发帖人是 AI 会员、文案是模板、流水有行', async () => {
  nowMs += 11 * 60 * 1000; // 08:11，超过 10 分钟上限，必到点
  const t = srv.game.aiPilotTick();
  assert.equal(t.posted, 2, JSON.stringify(t));
  const gA = db().prepare("SELECT id FROM game_guilds WHERE name='试点甲会'").get().id;
  const gB = db().prepare("SELECT id FROM game_guilds WHERE name='试点乙会'").get().id;
  for (const gid of [gA, gB]) {
    const rows = chatOf(gid);
    assert.equal(rows.length, 1, `会馆 ${gid} 1 条`);
    assert.ok(aiMembersOf(gid).includes(rows[0].user_id), '发帖人是该会馆 AI 会员');
    assert.ok(TEMPLATES.includes(rows[0].text), '文案是模板之一');
    assert.equal(ledgerChatCount(gid), 1, '流水 guild_chat 有行');
  }
});

test('⑥ 未到点不发', async () => {
  nowMs += 1 * 60 * 1000; // 08:12，只过 1 分钟
  const t = srv.game.aiPilotTick();
  assert.equal(t.posted, 0);
  assert.ok(t.per_guild.every(x => x.reason === 'not_due'), JSON.stringify(t));
});

test('⑦ 再到点再发', async () => {
  nowMs += 11 * 60 * 1000; // 08:23
  const t = srv.game.aiPilotTick();
  assert.equal(t.posted, 2, JSON.stringify(t));
  const gA = db().prepare("SELECT id FROM game_guilds WHERE name='试点甲会'").get().id;
  assert.equal(chatOf(gA).length, 2);
});

test('⑧ 小时上限：甲会 12 条已满，只乙会发', async () => {
  const gA = db().prepare("SELECT id FROM game_guilds WHERE name='试点甲会'").get().id;
  const gB = db().prepare("SELECT id FROM game_guilds WHERE name='试点乙会'").get().id;
  const memberA = aiMembersOf(gA)[0];
  for (let i = 0; i < 12; i++) {
    db().prepare('INSERT INTO game_guild_chat(guild_id,user_id,text,created_at) VALUES(?,?,?,?)').run(gA, memberA, '上限测试', nowMs);
  }
  nowMs += 11 * 60 * 1000; // 08:34
  const t = srv.game.aiPilotTick();
  assert.equal(t.posted, 1, JSON.stringify(t));
  assert.equal(t.per_guild.find(x => x.guild_id === gA).reason, 'hourly_cap');
  assert.equal(t.per_guild.find(x => x.guild_id === gB).posted, 1);
});

test('⑨ 凌晨静默：03:00 不发', async () => {
  nowMs = Date.UTC(2026, 11, 1, 19); // 2026-12-02 03:00 上海
  const t = srv.game.aiPilotTick();
  assert.equal(t.posted, 0);
  assert.equal(t.reason, 'quiet_hours');
  nowMs = Date.UTC(2026, 11, 2, 0, 30); // 回到 08:30 上海
});

test('⑩ 关闭不发', async () => {
  const w = await aiWrite({enabled: false});
  assert.equal(w.s, 200, JSON.stringify(w.j));
  assert.equal(w.j.enabled, false);
  const t = srv.game.aiPilotTick();
  assert.equal(t.posted, 0);
  assert.equal(t.reason, 'disabled');
  await aiWrite({enabled: true});
});

test('⑪ 定时器不开：环境开关关时 start 返回 false', async () => {
  assert.equal(srv.game.startAiScheduler(), false, 'GAME_AI_SCHEDULER 未设，定时器绝不启动');
  assert.equal(srv.game.stopAiScheduler(), false);
  const st = await aiStatus();
  assert.equal(st.j.env_enabled, false);
  assert.equal(st.j.running, false);
});

test('⑫ 管理端校验：越界/类型错 400，通过的只改当项', async () => {
  assert.equal((await aiWrite({account_target: 99999})).j.error.code, 'BAD_CONFIG');
  assert.equal((await aiWrite({interval_min_sec: 10})).j.error.code, 'BAD_CONFIG');
  assert.equal((await aiWrite({interval_min_sec: 600, interval_max_sec: 300})).j.error.code, 'BAD_CONFIG');
  assert.equal((await aiWrite({enabled: 'yes'})).j.error.code, 'BAD_CONFIG');
  assert.equal((await aiWrite({hourly_cap: 0})).j.error.code, 'BAD_CONFIG');
  const ok = await aiWrite({hourly_cap: 6});
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  assert.equal(ok.j.hourly_cap, 6);
  assert.equal(ok.j.account_target, 100, '只改当项，其他不动');
  await aiWrite({hourly_cap: 12});
});
