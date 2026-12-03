// 商战六人阵容 + 绝活（时光 V3 §2.2，第二批 2.2）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-war.test.mjs（:memory: 库，不碰线上）
// 覆盖：①段位初始 + 周结算首读；②强队赢（战力/积分加成/首胜/升星）；③弱队输（青铜不掉星）；
// ④无机会 400 + 挑战卡顶 1 次；⑤三胜升档 + 掉档；⑥绝活升级（费用/满级/不足/未拥有）；
// ⑦周结算一周一次；⑧每日首胜只加一次；⑨能力加成绝活翻盘；⑩对手减分绝活翻盘。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。青铜对手单人 1200±10%，6 人队 6480–7920。
// 能力口径：(派驻 + 星)×1000 + 人才×10；种子林小满派驻 1/星 1/人才 1 = 2010。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2); // 08:00 上海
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'war_user' + n, email: 'war' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const giveMat = (uid, key, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, key, n);
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
// 授人才：INSERT 基础行（星 1）再定派驻/人才等级（能力 = (派驻+星)×1000 + 人才×10）
const grantStaff = (uid, key, dispatch = 0, talent = 0) => {
  db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?, ?,1,NULL,?,'test') ON CONFLICT(user_id,staff_key) DO NOTHING").run(uid, key, nowMs);
  db().prepare('UPDATE game_staff SET dispatch_level=?, talent_level=? WHERE user_id=? AND staff_key=?').run(dispatch, talent, uid, key);
};
const resetChance = uid => db().prepare('UPDATE game_war SET challenges=1, next_recover_at=NULL WHERE user_id=?').run(uid);
const setWar = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_war SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const rank = tok => call('GET', '/api/game/war/rank', null, tok);
const challenge = (tok, keys, useCard) => call('POST', '/api/game/war/challenge', {idem_key: idem(), staff_keys: keys, ...(useCard ? {use_card: true} : {})}, tok);
const skillUp = (tok, key) => call('POST', '/api/game/war/skill/upgrade', {idem_key: idem(), staff_key: key}, tok);

const CATERING6 = ['linxiaoman', 'qiaoyinuo', 'hexiaoyu', 'gaoyongnian', 'chengyu', 'lutiantian'];
const POWER6 = ['shenxingye', 'jiangchaosheng', 'miduoduo', 'qinguanlan', 'zhaoyuxin', 'zhangwei'];
const REDUCE6 = ['guwanqing', 'baizhi', 'ailin', 'xuman', 'yeqinghe', 'shenmanqing'];
// 强队：6 名餐饮派驻 19（能力 20000/人，队 120000；+ 林小满羁绊 100 = 120160；①积分技能各 1 级，赢积分 30×1.6=48）
const strongTeam = uid => CATERING6.forEach(k => grantStaff(uid, k, 19, 0));
// 弱队：6 名餐饮派驻 0（能力 1000/人，队 6000；+ 林小满羁绊 100 = 6160，仍 < 青铜对手最低 6480，必输）
const weakTeam = uid => CATERING6.forEach(k => grantStaff(uid, k, 0, 0));

test('段位初始：青铜 0 星 0 分，1 次挑战；周结算首读 +50 商战币；同周不重复发', async () => {
  const {tok, uid} = await regUser(1);
  const r = await rank(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.tier, 0);
  assert.equal(r.j.tier_key, 'bronze');
  assert.equal(r.j.tier_name, '青铜');
  assert.equal(r.j.stars, 0);
  assert.equal(r.j.score, 0);
  assert.equal(r.j.challenges, 1);
  assert.equal(r.j.challenges_max, 1);
  assert.equal(r.j.next_recover_at, null);
  assert.equal(r.j.war_coin, 50, '首读周结算发青铜档 50');
  assert.equal(r.j.ladder.length, 7);
  assert.equal(r.j.ladder[6].weekly_reward, 1200, '王者周奖 1200');
  const lin = r.j.skills.find(s => s.staff_key === 'linxiaoman');
  assert.equal(lin.skill_type, 'score', '林小满餐饮→积分加成');
  assert.equal(lin.skill_name, '聚财有道');
  assert.equal(lin.skill_level, 1);
  assert.equal(lin.upgrade_cost_next, 200, '升 2 级花 200');
  const r2 = await rank(tok);
  assert.equal(r2.j.war_coin, 50, '同周再读不重复发');
});

test('强队赢：战力 120000，赢积分 48（①加成），商战币 300（100 + 每日首胜 200），升 1 星', async () => {
  const {tok, uid} = await regUser(2);
  strongTeam(uid);
  const c = await challenge(tok, CATERING6);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  assert.equal(c.j.result, 'win');
  assert.equal(c.j.my_power, 120160, '6×20010 + 林小满羁绊 100（安琪 L1 固定，2.3；其余 5 人羁绊艺人未拥有），无③加成');
  assert.ok(c.j.opp_power >= 6480 && c.j.opp_power <= 7920, `青铜对手 6480–7920，实测 ${c.j.opp_power}`);
  assert.equal(c.j.opponent.team.length, 6);
  assert.equal(c.j.points_gained, 48, '赢 30 × (1 + 10%×6 个①技能) = 48');
  assert.equal(c.j.war_coin_gained, 300, '赢 100 + 每日首胜 200');
  assert.equal(c.j.daily_first_win, true);
  assert.equal(c.j.stars, 1);
  assert.equal(c.j.score, 48);
  assert.equal(c.j.challenges, 0);
  assert.equal(c.j.next_recover_at, nowMs + 6 * 3600 * 1000, '6 小时后恢复');
  assert.equal(matCount(uid, 'war_coin'), 350, '周结算 50 + 300');
});

test('弱队输：青铜不掉星，输积分 16，商战币 30', async () => {
  const {tok, uid} = await regUser(3);
  weakTeam(uid);
  const c = await challenge(tok, CATERING6);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  assert.equal(c.j.result, 'lose');
  assert.equal(c.j.my_power, 6160, '6×1010 + 林小满羁绊 100（安琪 L1 固定，2.3）');
  assert.equal(c.j.points_gained, 16, '输 10 × 1.6 = 16');
  assert.equal(c.j.war_coin_gained, 30);
  assert.equal(c.j.daily_first_win, false);
  assert.equal(c.j.stars, 0, '青铜输了不掉星');
  assert.equal(c.j.score, 16);
});

test('无挑战机会 400；无卡 400；挑战卡顶 1 次出战（恢复计时不动）', async () => {
  const {tok, uid} = await regUser(4);
  strongTeam(uid);
  const c1 = await challenge(tok, CATERING6);
  assert.equal(c1.s, 200);
  const c2 = await challenge(tok, CATERING6);
  assert.equal(c2.s, 400, JSON.stringify(c2.j));
  assert.equal(c2.j.error.code, 'WAR_NO_CHANCE');
  const c3 = await challenge(tok, CATERING6, true);
  assert.equal(c3.s, 400, JSON.stringify(c3.j));
  assert.equal(c3.j.error.code, 'WAR_CARD_SHORT');
  giveMat(uid, 'challenge_card', 1);
  const timer = c1.j.next_recover_at;
  const c4 = await challenge(tok, CATERING6, true);
  assert.equal(c4.s, 200, JSON.stringify(c4.j));
  assert.equal(c4.j.result, 'win');
  assert.equal(matCount(uid, 'challenge_card'), 0, '卡耗了 1 张');
  assert.equal(c4.j.challenges, 0);
  assert.equal(c4.j.next_recover_at, timer, '挑战卡不动 6 小时恢复计时');
});

test('三胜升档：青铜 3 星 → 白银 0 星；白银 0 星输 → 掉回青铜 2 星', async () => {
  const {tok, uid} = await regUser(5);
  strongTeam(uid);
  for (let i = 0; i < 3; i++) {
    const c = await challenge(tok, CATERING6);
    assert.equal(c.s, 200, JSON.stringify(c.j));
    assert.equal(c.j.result, 'win');
    if (i < 2) resetChance(uid);
  }
  const r = await rank(tok);
  assert.equal(r.j.tier, 1, '三胜升白银');
  assert.equal(r.j.tier_key, 'silver');
  assert.equal(r.j.stars, 0, '升档后星归零');
  assert.equal(r.j.score, 144, '48×3');
  // 掉档：白银 0 星输一场
  const {tok: tok2, uid: uid2} = await regUser(6);
  weakTeam(uid2);
  await rank(tok2);
  setWar(uid2, {tier: 1, stars: 0});
  const c = await challenge(tok2, CATERING6);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  assert.equal(c.j.result, 'lose');
  assert.equal(c.j.tier, 0, '掉回青铜');
  assert.equal(c.j.stars, 2, '掉档后 2 星');
});

test('绝活升级：1→2 花 200，2→3 花 300；满级/商战币不足/未拥有各 400', async () => {
  const {tok, uid} = await regUser(7);
  grantStaff(uid, 'qiaoyinuo', 0, 0);
  await rank(tok); // 周结算 +50
  giveMat(uid, 'war_coin', 1000);
  const u1 = await skillUp(tok, 'linxiaoman');
  assert.equal(u1.s, 200, JSON.stringify(u1.j));
  assert.equal(u1.j.skill_level, 2);
  assert.equal(u1.j.war_coin, 850, '1050 − 200');
  const u2 = await skillUp(tok, 'linxiaoman');
  assert.equal(u2.j.skill_level, 3);
  assert.equal(u2.j.war_coin, 550, '850 − 300');
  db().prepare('UPDATE game_staff SET war_skill_level=5 WHERE user_id=? AND staff_key=?').run(uid, 'linxiaoman');
  const u3 = await skillUp(tok, 'linxiaoman');
  assert.equal(u3.s, 400, JSON.stringify(u3.j));
  assert.equal(u3.j.error.code, 'WAR_SKILL_MAX');
  db().prepare("UPDATE game_materials SET count=0 WHERE user_id=? AND material_key='war_coin'").run(uid);
  const u4 = await skillUp(tok, 'qiaoyinuo');
  assert.equal(u4.s, 400, JSON.stringify(u4.j));
  assert.equal(u4.j.error.code, 'WAR_COIN_SHORT');
  const u5 = await skillUp(tok, 'sutang');
  assert.equal(u5.s, 400, JSON.stringify(u5.j));
  assert.equal(u5.j.error.code, 'WAR_STAFF_NOT_OWNED');
});

test('周结算一周一次：跨周再读 +50，同周不重复', async () => {
  const {tok, uid} = await regUser(8);
  const r1 = await rank(tok);
  assert.equal(r1.j.war_coin, 50);
  advance(7 * DAY); // 拨到下周（只改标记不改周键时，流水幂等会正确拒发）
  const r2 = await rank(tok);
  assert.equal(r2.j.war_coin, 100, '跨周再读又发 50');
  const r3 = await rank(tok);
  assert.equal(r3.j.war_coin, 100, '同周不再发');
});

test('每日首胜只加一次：同日第二胜无 +200', async () => {
  const {tok, uid} = await regUser(9);
  strongTeam(uid);
  const c1 = await challenge(tok, CATERING6);
  assert.equal(c1.j.daily_first_win, true);
  assert.equal(c1.j.war_coin_gained, 300);
  resetChance(uid);
  const c2 = await challenge(tok, CATERING6);
  assert.equal(c2.j.daily_first_win, false, '同日第二胜无首胜奖');
  assert.equal(c2.j.war_coin_gained, 100);
});

test('能力加成绝活翻盘：6 名潮玩 1k 队（6060）×1.6 = 9696 > 青铜对手上限，赢', async () => {
  const {tok, uid} = await regUser(10);
  POWER6.forEach(k => grantStaff(uid, k, 0, 0));
  const r = await rank(tok);
  const shen = r.j.skills.find(s => s.staff_key === 'shenxingye');
  assert.equal(shen.skill_type, 'power', '潮玩→能力加成');
  const c = await challenge(tok, POWER6);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  assert.equal(c.j.result, 'win', '无③加成 6060 < 对手最低 6480 必输，有③加成翻盘');
  assert.equal(c.j.my_power, 9696, '6060 × (1 + 10%×6) = 9696');
  assert.equal(c.j.points_gained, 30, '无①技能，赢 30 分');
});

test('对手减分绝活翻盘：6 名时尚 1k 队（6060），对手战力打五折，赢', async () => {
  const {tok, uid} = await regUser(11);
  REDUCE6.forEach(k => grantStaff(uid, k, 0, 0));
  const r = await rank(tok);
  const gu = r.j.skills.find(s => s.staff_key === 'guwanqing');
  assert.equal(gu.skill_type, 'reduce', '时尚→对手减分');
  const c = await challenge(tok, REDUCE6);
  assert.equal(c.s, 200, JSON.stringify(c.j));
  assert.equal(c.j.result, 'win', '无②减分 6060 < 对手最低 6480 必输，减分五折后翻盘');
  assert.ok(c.j.opp_power <= 7920 * 0.5 + 1, `对手战力应 ≤ 3960，实测 ${c.j.opp_power}`);
  assert.equal(c.j.points_gained, 30);
});

test('出战校验：不足 6 人/重复/未拥有各 400', async () => {
  const {tok, uid} = await regUser(12);
  strongTeam(uid);
  const c1 = await challenge(tok, CATERING6.slice(0, 5));
  assert.equal(c1.s, 400, JSON.stringify(c1.j));
  assert.equal(c1.j.error.code, 'WAR_TEAM_INVALID');
  const c2 = await challenge(tok, ['linxiaoman', 'linxiaoman', 'qiaoyinuo', 'hexiaoyu', 'gaoyongnian', 'chengyu']);
  assert.equal(c2.s, 400, JSON.stringify(c2.j));
  assert.equal(c2.j.error.code, 'WAR_TEAM_INVALID');
  const c3 = await challenge(tok, [...CATERING6.slice(0, 5), 'sutang']);
  assert.equal(c3.s, 400, JSON.stringify(c3.j));
  assert.equal(c3.j.error.code, 'WAR_STAFF_NOT_OWNED');
});
