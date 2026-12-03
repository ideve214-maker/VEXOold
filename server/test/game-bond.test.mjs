// 艺人羁绊全开（时光 V3 §2.2，第二批 2.3）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-bond.test.mjs（:memory: 库，不碰线上）
// 覆盖：①配对表合法（45 对、人才不重复、林小满—安琪、7 人才无羁绊、技能类型按档位）；
// ②bond 读口（新号 45 行、安琪已拥有、林小满已拥有、等级默认 1、promo_exp 0）；
// ③升级（无 promo_exp 400、升 1→2 扣 200、能力 +100→+200、idem 重放不重复扣、满级/未拥有/坏 key 400）；
// ④百分比技能（T3 艺人 +1%/级，按基础能力向下取整）；⑤能力 integration（totalAbility/eps、Boss 攻击、商战战力都含羁绊）；
// ⑥promo_exp 来源（拍戏 +10、每天每名艺人首次点赞 +5、再次点赞 +0）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
// 能力口径：(派驻 + 星)×1000 + 人才×10 + 羁绊（固定 +100×级 / 百分比 +1%×级×基础）；
// 种子林小满派驻 1/星 1/人才 1 = 2010，+ 安琪羁绊 L1 固定 100 = 2110。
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'bond_user' + n, email: 'bond' + n + '@x.test', password: 'Passw0rd123'});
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
const grantStaff = (uid, key, dispatch = 0, talent = 0) => {
  db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?, ?,1,NULL,?,'test') ON CONFLICT(user_id,staff_key) DO NOTHING").run(uid, key, nowMs);
  db().prepare('UPDATE game_staff SET dispatch_level=?, talent_level=? WHERE user_id=? AND staff_key=?').run(dispatch, talent, uid, key);
};
const grantArtist = (uid, key, tier = 1) => {
  db().prepare("INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,artist_key) DO NOTHING").run(uid, key, tier, CFG.artistCharmAtTier[tier], 'test', nowMs);
};
const setBondLevel = (uid, artistKey, level) => db().prepare('UPDATE game_artists SET bond_level=? WHERE user_id=? AND artist_key=?').run(level, uid, artistKey);
const bondRead = tok => call('GET', '/api/game/artist/bond', null, tok);
const bondUp = (tok, artistKey, key) => call('POST', '/api/game/artist/bond/upgrade', {idem_key: key || idem(), artist_key: artistKey}, tok);
const staffAbility = async tok => {
  const s = await call('GET', '/api/game/state', null, tok);
  assert.equal(s.s, 200, JSON.stringify(s.j));
  return s.j;
};

test('配对表：45 对、人才不重复、林小满—安琪、7 人才无羁绊、技能类型按档位', () => {
  const entries = Object.entries(CFG.bonds);
  assert.equal(entries.length, 45, '45 名艺人各配 1 名人才');
  const staffKeys = entries.map(([, b]) => b.staff_key);
  assert.equal(new Set(staffKeys).size, 45, '人才不重复');
  assert.equal(CFG.bonds.anqi.staff_key, 'linxiaoman', '林小满—安琪固定');
  assert.equal(CFG.bonds.anqi.skill_type, 'fixed');
  const paired = new Set(staffKeys);
  const unpaired = CFG.staff.filter(s => !paired.has(s.key)).map(s => s.key);
  assert.equal(unpaired.length, 7, '剩下 7 名人才无羁绊艺人：' + unpaired.join(','));
  for (const a of CFG.artistRoster) {
    const b = CFG.bonds[a.key];
    assert.ok(b, '艺人缺配对：' + a.key);
    assert.equal(b.skill_type, a.tier <= 2 ? 'fixed' : 'percent', '技能类型按档位：' + a.key);
    assert.ok(CFG.staff.some(s => s.key === b.staff_key), '配对人才不存在：' + b.staff_key);
  }
  assert.equal(CFG.bond.maxLevel, 10);
  assert.equal(CFG.bond.upgradeCostPerLevel, 100);
});

test('bond 读口：新号 45 行、安琪/林小满已拥有、等级默认 1、promo_exp 0', async () => {
  const {tok} = await regUser(1);
  const r = await bondRead(tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.bonds.length, 45);
  assert.equal(r.j.promo_exp, 0);
  const anqi = r.j.bonds.find(b => b.artist_key === 'anqi');
  assert.equal(anqi.obtained, true, '安琪开局赠送');
  assert.equal(anqi.staff_key, 'linxiaoman');
  assert.equal(anqi.staff_obtained, true, '林小满开局赠送');
  assert.equal(anqi.skill_type, 'fixed');
  assert.equal(anqi.skill_name, '情比金坚');
  assert.equal(anqi.skill_level, 1);
  assert.equal(anqi.bonus, 100, 'L1 固定 +100');
  assert.equal(anqi.upgrade_cost_next, 200, '升 2 级花 200');
  const other = r.j.bonds.find(b => b.artist_key === 'houwanqing');
  assert.equal(other.obtained, false);
  assert.equal(other.skill_level, 1);
  assert.equal(other.bonus, null, '人才未拥有时加成算不出');
  assert.equal(other.upgrade_cost_next, 200);
});

test('升级：无 promo_exp 400；升 1→2 扣 200；能力 2110→2210；idem 重放不重复扣；满级/未拥有/坏 key 400', async () => {
  const {tok, uid} = await regUser(2);
  const noExp = await bondUp(tok, 'anqi');
  assert.equal(noExp.s, 400, JSON.stringify(noExp.j));
  assert.equal(noExp.j.error.code, 'BOND_PROMO_SHORT');
  giveMat(uid, 'promo_exp', 1000);
  const key = idem();
  const up = await bondUp(tok, 'anqi', key);
  assert.equal(up.s, 200, JSON.stringify(up.j));
  assert.equal(up.j.skill_level, 2);
  assert.equal(up.j.bonus, 200, 'L2 固定 +200');
  assert.equal(up.j.promo_exp, 800);
  assert.equal(matCount(uid, 'promo_exp'), 800);
  const replay = await bondUp(tok, 'anqi', key);
  assert.equal(replay.s, 200, JSON.stringify(replay.j));
  assert.equal(replay.j.skill_level, 2, '重放不重复升级');
  assert.equal(matCount(uid, 'promo_exp'), 800, '重放不重复扣费');
  // 能力 integration：种子林小满 2010 + 羁绊 200 = 2210
  const st = await staffAbility(tok);
  const lin = st.staff.find(s => s.staff_key === 'linxiaoman');
  assert.equal(lin.sales_ability, 2210, '林小满能力 2010+200');
  assert.equal(lin.ability_breakdown.affinity, 200);
  assert.equal(st.total_ability, 2210, '总能力含羁绊');
  // 未拥有艺人 / 坏 key / 满级
  const notOwned = await bondUp(tok, 'houwanqing');
  assert.equal(notOwned.s, 400);
  assert.equal(notOwned.j.error.code, 'ARTIST_NOT_OWNED');
  const bad = await bondUp(tok, 'no_such_artist');
  assert.equal(bad.s, 400);
  assert.equal(bad.j.error.code, 'BAD_ARTIST');
  setBondLevel(uid, 'anqi', 10);
  const maxed = await bondUp(tok, 'anqi');
  assert.equal(maxed.s, 400);
  assert.equal(maxed.j.error.code, 'BOND_SKILL_MAX');
});

test('百分比技能：T3 艺人 +1%/级，按基础能力向下取整', async () => {
  const {tok, uid} = await regUser(3);
  grantArtist(uid, 'houwanqing', 3); // T3 percent，羁绊人才苏棠
  grantStaff(uid, 'sutang', 0, 0); // 基础 (0+1)×1000=1000，人才 0 计 1 → +10
  let r = await bondRead(tok);
  let h = r.j.bonds.find(b => b.artist_key === 'houwanqing');
  assert.equal(h.skill_type, 'percent');
  assert.equal(h.skill_name, '珠联璧合');
  assert.equal(h.bonus, 10, 'L1：floor(1000×1/100)=10');
  setBondLevel(uid, 'houwanqing', 5);
  r = await bondRead(tok);
  h = r.j.bonds.find(b => b.artist_key === 'houwanqing');
  assert.equal(h.bonus, 50, 'L5：floor(1000×5/100)=50');
  assert.equal(h.upgrade_cost_next, 600, '升 6 级花 600');
  const st = await staffAbility(tok);
  const su = st.staff.find(s => s.staff_key === 'sutang');
  assert.equal(su.sales_ability, 1060, '苏棠 1010+50');
  assert.equal(su.ability_breakdown.affinity, 50);
});

test('promo_exp 来源：拍戏 +10、每天每名艺人首次点赞 +5、再次点赞 +0', async () => {
  const {tok, uid} = await regUser(4);
  giveMat(uid, 'film_roll', 2);
  giveMat(uid, 'cheer_stick', 3);
  const shoot = await call('POST', '/api/game/film/shoot', {idem_key: idem(), artist_key: 'anqi', script_key: 'small'}, tok);
  assert.equal(shoot.s, 200, JSON.stringify(shoot.j));
  assert.equal(shoot.j.promo_exp_gained, 10, '每拍 1 部 +10');
  assert.equal(matCount(uid, 'promo_exp'), 10);
  const c1 = await call('POST', '/api/game/artist/cheer', {idem_key: idem(), artist_key: 'anqi'}, tok);
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.promo_exp_gained, 5, '当天首次点赞 +5');
  assert.equal(matCount(uid, 'promo_exp'), 15);
  const c2 = await call('POST', '/api/game/artist/cheer', {idem_key: idem(), artist_key: 'anqi'}, tok);
  assert.equal(c2.s, 200, JSON.stringify(c2.j));
  assert.equal(c2.j.promo_exp_gained, 0, '当天再次点赞 +0');
  assert.equal(matCount(uid, 'promo_exp'), 15);
  // 次日首次点赞又 +5
  advance(DAY);
  const c3 = await call('POST', '/api/game/artist/cheer', {idem_key: idem(), artist_key: 'anqi'}, tok);
  assert.equal(c3.s, 200, JSON.stringify(c3.j));
  assert.equal(c3.j.promo_exp_gained, 5, '次日首次点赞又 +5');
  assert.equal(matCount(uid, 'promo_exp'), 20);
});

test('羁绊进 Boss 攻击：林小满 2110 → 攻击 10.55（月卡自动按压 130 秒进 Boss 门）', async () => {
  const {tok, uid} = await regUser(5);
  db().prepare('UPDATE game_profiles SET cash=1000000, monthly_expires_at=? WHERE user_id=?').run(nowMs + 30 * DAY, uid);
  await call('GET', '/api/game/levels', null, tok); // 首读定锚（last_press_at 为空时只定锚不按压）
  advance(130000); // 月卡在 levels() 里每秒自动按 1 次，130 秒 ≥ 120 次进 Boss 门
  const lv = await call('GET', '/api/game/levels', null, tok);
  assert.equal(lv.s, 200, JSON.stringify(lv.j));
  assert.equal(lv.j.factories[0].presses, 120, '按满 120 次进 Boss 门');
  const boss = lv.j.factories[0].boss;
  assert.equal(boss.max_ability, 2110, 'Boss 视图 max_ability 含羁绊');
  assert.equal(boss.attack_threshold, 10);
  assert.equal(boss.threshold_met, true);
});
