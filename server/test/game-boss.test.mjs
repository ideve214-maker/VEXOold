// Boss 战 V1（boss-battle-v1.md + numbers-v1.md + boss-hp-fix-v1.md (b)，主聊 2026-12-03 00:37 定 (b)）
// 奸商对决 V2（时光 V3 §3，用户 2026-12-03 13:10 定）：攻击 = 最高单人才能力 / 200，
// Boss 血 = 预期最高能力 / 20（锚点插值），门槛 = 血 / 10，不够打不动（DUEL_THRESHOLD）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-boss.test.mjs（:memory: 库，不碰线上）
// 覆盖：①未到门口 GET boss 为 null、attack/enter 404 BOSS_NONE；②满 120 次进 Boss 战（不升关，boss_gate），
// levels() 带 boss 段（生鲜大亨 100 血、玩家血满、攻击 = 1 + 身份等级×0.1）；③门口再按压 400 BOSS_GATE 且不扣费；
// ④Boss 每 10 秒攻击一次（懒结算：30 秒 −6、40 秒 −8）；⑤攻击打赢升关（+20 阅历，按压清零，Boss 行留 won）；
// ⑥卡住（600 秒不打 → stuck）→ 攻击 400 BOSS_STUCK → enter 回满玩家血、Boss 血不动 → 再打；
// ⑦7 档 Boss 表（名/血/技能/技能伤害）；⑧自动研发到门停住、打赢后自动续上。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起，+10h 不跨天。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'boss_user' + n, email: 'boss' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const prof = uid => db().prepare('SELECT * FROM game_profiles WHERE user_id=?').get(uid);
const giveCash = (uid, n) => db().prepare('UPDATE game_profiles SET cash=? WHERE user_id=?').run(n, uid);
const press = (tok) => call('POST', '/api/game/levels/press', {idem_key: idem()}, tok);
const levels = (tok) => call('GET', '/api/game/levels', null, tok);
const bossState = (tok) => call('GET', '/api/game/boss', null, tok);
const attack = (tok) => call('POST', '/api/game/boss/attack', {idem_key: idem()}, tok);
// 按到门口（120 次，第 120 次返回 boss_gate）
const pressToGate = async (tok) => {
  let last;
  for (let i = 1; i <= 120; i++) {
    last = await press(tok);
    assert.equal(last.s, 200, JSON.stringify(last.j));
  }
  assert.equal(last.j.boss_gate, true, '第 120 次应进 Boss 战');
  assert.equal(last.j.leveled_up, false, '满 120 次不再直接升关');
  assert.equal(last.j.presses, 120);
  return last;
};
// 打赢当前 Boss（奸商对决 V2：攻击 = 最高单人才能力 / 200，从 boss 视图读；次数 = ceil(血 / 攻击)）
const killBoss = async (tok, uid) => {
  const lvl = db().prepare('SELECT level FROM game_levels WHERE user_id=?').get(uid).level;
  const view = (await bossState(tok)).j.boss;
  const atk = view.player_attack;
  const hp = view.boss_hp_max;
  const n = Math.ceil(hp / atk);
  let last;
  for (let i = 0; i < n; i++) {
    last = await attack(tok);
    assert.equal(last.s, 200, JSON.stringify(last.j));
  }
  assert.equal(last.j.status, 'won', `应打赢（工厂 ${lvl} 级，攻击 ${atk}，${n} 次）`);
  assert.equal(last.j.leveled_up, true);
  assert.equal(last.j.exp_gained, 20, '打赢 Boss +20 阅历');
  return last;
};

test('①未到门口：GET boss 为 null，attack/enter 404 BOSS_NONE', async () => {
  const {tok} = await regUser(1);
  const g = await bossState(tok);
  assert.equal(g.s, 200);
  assert.equal(g.j.boss, null);
  assert.equal(g.j.presses, 0);
  assert.equal((await attack(tok)).j.error.code, 'BOSS_NONE');
  assert.equal((await call('POST', '/api/game/boss/enter', {idem_key: idem()}, tok)).j.error.code, 'BOSS_NONE');
});

test('②满 120 次进 Boss 战：不升关，levels() 带 boss 段（生鲜大亨 100 血、玩家血满、攻击 = 最高单人才能力 / 200）', async () => {
  const {tok, uid} = await regUser(2);
  giveCash(uid, 100000);
  await pressToGate(tok);
  const lv = await levels(tok);
  const f = lv.j.factories[0];
  assert.equal(f.level, 1, '满 120 次不升关');
  assert.equal(f.presses, 120);
  const b = f.boss;
  assert.ok(b, 'levels() 应带 boss 段');
  assert.equal(b.boss_name, '生鲜大亨');
  assert.equal(b.skill, '生鲜降价');
  assert.equal(b.skill_damage, 2);
  assert.equal(b.boss_hp, 100);
  assert.equal(b.boss_hp_max, 100);
  assert.equal(b.player_hp, b.player_hp_max, '进 Boss 战时玩家血满');
  // 奸商对决 V2：L1 血上限 101；攻击 = 最高单人才能力 / 200（新号只有林小满 2,110 → 10.55，视图 round1 → 10.6；2.3 羁绊 +100）；
  // 门槛 = 血 / 10 = 10，新号刚好通过（V3 §3 例：Lv.2 Boss 血 100、门槛 10、攻击 10.05 是羁绊前的数）
  const fl = db().prepare('SELECT level FROM game_levels WHERE user_id=?').get(uid).level;
  assert.equal(b.player_hp_max, 100 + fl, '玩家血上限 = 100 + 工厂关卡等级');
  assert.equal(b.player_attack, Math.round((2110 / 200) * 10) / 10, '玩家攻击 = 最高单人才能力 / 200');
  assert.equal(b.attack_threshold, 10, '门槛 = Boss 血 / 10');
  assert.equal(b.max_ability, 2110, '最高单人才能力 = 林小满 2,110（2010 + 安琪羁绊 100）');
  assert.equal(b.threshold_met, true, '新号攻击 10.55 ≥ 门槛 10，刚好通过');
  assert.equal(b.status, 'fighting');
  const g = await bossState(tok);
  assert.deepEqual(g.j.boss, b);
});

test('③门口再按压 400 BOSS_GATE 且不扣费', async () => {
  const {tok, uid} = await regUser(3);
  giveCash(uid, 100000);
  await pressToGate(tok);
  const cashBefore = prof(uid).cash;
  const r = await press(tok);
  assert.equal(r.s, 400);
  assert.equal(r.j.error.code, 'BOSS_GATE');
  assert.equal(prof(uid).cash, cashBefore, '门口按压不扣费');
});

test('④Boss 每 10 秒攻击一次（懒结算：30 秒 −6、40 秒 −8）', async () => {
  const {tok, uid} = await regUser(4);
  giveCash(uid, 100000);
  await pressToGate(tok);
  const max = db().prepare('SELECT level FROM game_levels WHERE user_id=?').get(uid).level + 100;
  advance(30 * 1000);
  let g = await bossState(tok);
  assert.equal(g.j.boss.player_hp, max - 6, '30 秒 = 3 次攻击 × 2');
  advance(5 * 1000);
  g = await bossState(tok);
  assert.equal(g.j.boss.player_hp, max - 6, '35 秒仍 3 次攻击');
  advance(5 * 1000);
  g = await bossState(tok);
  assert.equal(g.j.boss.player_hp, max - 8, '40 秒 = 4 次攻击');
});

test('⑤攻击打赢升关：Boss 血归零、+20 阅历、按压清零、Boss 行留 won，levels() boss 消失', async () => {
  const {tok, uid} = await regUser(5);
  giveCash(uid, 100000);
  await pressToGate(tok);
  const win = await killBoss(tok, uid);
  assert.equal(win.j.level, 2);
  assert.equal(win.j.presses, 0);
  assert.equal(win.j.boss_hp, 0);
  const row = db().prepare('SELECT * FROM game_boss_fights WHERE user_id=? AND level=1').get(uid);
  assert.equal(row.status, 'won');
  const lv = await levels(tok);
  assert.equal(lv.j.factories[0].level, 2);
  assert.equal(lv.j.factories[0].presses, 0);
  assert.equal(lv.j.factories[0].boss, null);
  assert.equal(lv.j.factories[0].income_per_sec, 4);
});

test('⑥卡住：600 秒不打 → stuck，玩家血 0、Boss 血不动；攻击 400 BOSS_STUCK；enter 回满玩家血、Boss 血不动、再打有效', async () => {
  const {tok, uid} = await regUser(6);
  giveCash(uid, 100000);
  await pressToGate(tok);
  advance(600 * 1000); // 60 次攻击 × 2 = 120，必定打空（工厂 L1 血上限 101）
  let g = await bossState(tok);
  assert.equal(g.j.boss.status, 'stuck');
  assert.equal(g.j.boss.player_hp, 0);
  assert.equal(g.j.boss.boss_hp, 100, '卡住不扣 Boss 血');
  const a = await attack(tok);
  assert.equal(a.s, 400);
  assert.equal(a.j.error.code, 'BOSS_STUCK');
  const e = await call('POST', '/api/game/boss/enter', {idem_key: idem()}, tok);
  assert.equal(e.s, 200, JSON.stringify(e.j));
  assert.equal(e.j.reentered, true);
  assert.equal(e.j.status, 'fighting');
  assert.equal(e.j.player_hp, e.j.player_hp_max, '再打一次回满玩家血');
  assert.equal(e.j.boss_hp, 100, '再打一次不动 Boss 血');
  const a2 = await attack(tok);
  assert.equal(a2.s, 200, JSON.stringify(a2.j));
  assert.equal(a2.j.status, 'fighting');
  const fl = db().prepare('SELECT level FROM game_levels WHERE user_id=?').get(uid).level;
  assert.equal(a2.j.boss_hp, Math.round((100 - 2110 / 200) * 10) / 10, '打一下扣 10.55 血（视图 round1 → 89.5）');
});

test('⑦7 档 Boss 表：名/技能/技能伤害按关卡分档，血量按锚点插值（V2）', async () => {
  // V2 血量 = 预期最高能力 / 20（锚点插值，ceil）：L1 100、L11 611、L21 1166、L31 1721、L51 2788、L101 3425、L151 3425
  const bands = [
    [1, '生鲜大亨', 100, '生鲜降价', 2],
    [11, '服装巨头', 611, '服装打折', 2],
    [21, '玩具霸主', 1166, '玩具降价', 3],
    [31, '甜品女王', 1721, '甜品降价', 3],
    [51, '美妆巨头', 2788, '美妆降价', 5],
    [101, '商场巨头', 3425, '商场降价', 5],
    [151, '时尚大亨', 3425, '时尚降价', 10],
  ];
  for (let i = 0; i < bands.length; i++) {
    const [level, name, hp, skill, dmg] = bands[i];
    const {tok, uid} = await regUser(10 + i);
    giveCash(uid, 10000000000);
    // 把林小满拉到满级单人 68,600（派驻 50 + 5 星 + 人才 700 级 + 晋升 13 次 = 68,500，再 + 安琪羁绊 100），攻击 343，过所有门槛
    db().prepare('UPDATE game_staff SET dispatch_level=50, star=5, talent_level=700, promotions=13 WHERE user_id=?').run(uid);
    db().prepare('UPDATE game_levels SET level=?, presses=119 WHERE user_id=?').run(level, uid);
    const r = await press(tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.boss_gate, true, `L${level} 第 120 次应进 Boss 战`);
    const g = await bossState(tok);
    assert.equal(g.j.boss.boss_name, name, `L${level} Boss 名`);
    assert.equal(g.j.boss.boss_hp_max, hp, `L${level} Boss 血`);
    assert.equal(g.j.boss.skill, skill, `L${level} 技能`);
    assert.equal(g.j.boss.skill_damage, dmg, `L${level} 技能伤害`);
    // 奸商对决 V2：攻击 = 最高单人才能力 / 200（满级单人 68,600 → 343），与工厂等级无关
    assert.equal(g.j.boss.player_attack, 343, `L${level} 玩家攻击 = 68,600 / 200`);
    assert.equal(g.j.boss.max_ability, 68600, `L${level} 最高单人才能力`);
    assert.equal(g.j.boss.threshold_met, true, `L${level} 攻击 343 ≥ 门槛`);
    assert.equal(g.j.boss.player_hp_max, 100 + level, `L${level} 玩家血上限 = 100 + 工厂关卡等级`);
  }
  // 配置表本身也逐项核对（防实现与配置两张皮）
  assert.deepEqual(CFG.boss.abilityAnchors, [[2, 2000], [10, 11100], [20, 22200], [50, 55500], [100, 68500]]);
  assert.deepEqual(CFG.boss.bands.map(b => [b.maxLevel, b.key]), [[10, 'boss_01'], [20, 'boss_02'], [30, 'boss_03'], [50, 'boss_04'], [100, 'boss_05'], [150, 'boss_06'], [300, 'boss_07']]);
});

test('⑧自动研发到门停住、打赢后自动续上（月卡）', async () => {
  const {tok, uid} = await regUser(20);
  giveCash(uid, 1000000);
  db().prepare('UPDATE game_profiles SET monthly_expires_at=? WHERE user_id=?').run(nowMs + 30 * DAY, uid);
  await levels(tok); // 锚定（不按压）
  for (let i = 1; i <= 119; i++) {
    const r = await press(tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  advance(5 * 1000); // 应到 5 次：第 1 次到 120 建 Boss，剩下 4 次被门拦住
  let l = await levels(tok);
  assert.equal(l.j.factories[0].level, 1);
  assert.equal(l.j.factories[0].presses, 120);
  assert.equal(l.j.factories[0].boss.status, 'fighting');
  assert.equal(l.j.auto_rd.presses_today, 120, '手动 119 + 自动 1 = 120，门后不补');
  advance(60 * 1000); // 再 60 秒：门拦着，一次都不按
  l = await levels(tok);
  assert.equal(l.j.factories[0].presses, 120, '门口自动研发停住');
  assert.equal(l.j.auto_rd.presses_today, 120);
  await killBoss(tok, uid); // 打赢升关
  advance(3 * 1000);
  l = await levels(tok);
  assert.equal(l.j.factories[0].level, 2);
  assert.equal(l.j.factories[0].presses, 3, '打赢升关后自动研发自动续上');
  assert.equal(l.j.auto_rd.presses_today, 123, '120 + 续上 3');
});
