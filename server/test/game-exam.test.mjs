// 考试 21 场（P1 ④，契约 §E9，任务指导 V1.6）：三把锁 + 奖励 + 终身 1 次 + 幂等
// 跑法：NODE_TEST_CONTEXT=1 node test/game-exam.test.mjs（:memory: 库，不碰线上）
// 覆盖：① 列表 21 场 + 小解锁 12 条 + 新号进度；② 锁未达 EXAM_LOCK_NOT_MET；③ 第 1 章考过（钞票/阅历/券/流水/过关行）；
// ④ 重考 ALREADY_PASSED + 同 idem 重放不双发；⑤ 第 2 章进货 ≥3 附加锁；⑥ 中章称号 + 换装 6；
// ⑦ 60 级艺人档位锁（≥3 档）；⑧ 组队规则（>5 拒、未拥有拒、弱队不过、无 team 自动取最强 5 人）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

let srv, base, seq = 0;
const idem = () => 'idem-' + (++seq) + '-' + Date.now();
test.before(async () => {
  srv = createApp({rateLimitMode: 'strict', adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const regUser = async (n) => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'exam_user' + n, email: 'exam' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token); // 触发建档
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const setLevel = (uid, lv, exp = 0) => db().prepare('UPDATE game_profiles SET level=?, exp=? WHERE user_id=?').run(lv, exp, uid);
const setShop = (uid, key, lv) => db().prepare("INSERT INTO game_shops(user_id,shop_key,level,unlocked_at,accrued_cash,accrued_updated_at) VALUES(?,?,?,0,0,0) ON CONFLICT(user_id,shop_key) DO UPDATE SET level=excluded.level").run(uid, key, lv);
const giveStaff = (uid, key, dispatch, star = 1) => db().prepare("INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via,dispatch_level) VALUES(?,?,?,NULL,0,'test',?) ON CONFLICT(user_id,staff_key) DO UPDATE SET dispatch_level=excluded.dispatch_level, star=excluded.star").run(uid, key, star, dispatch);
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const exams = async (tok) => (await call('GET', '/api/game/exams', null, tok)).j;
const take = (tok, examId, staffKeys, key) => call('POST', '/api/game/exam/take', {exam_id: examId, ...(staffKeys ? {staff_keys: staffKeys} : {}), idem_key: key || idem()}, tok);

test('列表：21 场 + 小解锁 12 条；新号第 1 章进度（身份 1/2、快餐 1/5、能力 2000/5000）', async () => {
  const {tok} = await regUser(1);
  const j = await exams(tok);
  assert.equal(j.exams.length, 21, '21 场考试');
  const ch1 = j.exams.find(e => e.id === 'ch1');
  assert.deepEqual({identity: ch1.identity, shop: ch1.shop, ability: ch1.ability}, {identity: 2, shop: {key: 'fastfood', level: 5}, ability: 5000});
  assert.equal(ch1.passed, false);
  assert.deepEqual(ch1.progress.identity, {have: 1, need: 2, met: false});
  assert.deepEqual(ch1.progress.shop, {shop_key: 'fastfood', have: 1, need: 5, met: false});
  assert.equal(ch1.progress.ability.have, 2000, '开局只有林小满（1+1）×1000');
  assert.equal(ch1.progress.ability.need, 5000);
  assert.equal(ch1.progress.all_met, false);
  const mid = j.exams.find(e => e.id === 'mid30');
  assert.equal(mid.title, '百货传奇');
  assert.equal(mid.outfit, 6);
  const lv60 = j.exams.find(e => e.id === 'lv60');
  assert.equal(lv60.artist_tier, 3);
  assert.equal(j.exams.find(e => e.id === 'lv100').artist_tier, 5);
  assert.equal(j.small_unlocks.length, 12, '小解锁 31–60 级共 12 条');
  assert.deepEqual(j.small_unlocks[0], {level: 32, name: '差旅新目的地“海滨小镇”+ 随机事件新类型“明星路过”', reached: false});
});

test('锁未达：新号直接考第 1 章 → EXAM_LOCK_NOT_MET，报文点名缺的三把锁', async () => {
  const {tok} = await regUser(2);
  const r = await take(tok, 'ch1', ['linxiaoman']);
  assert.equal(r.s, 400, JSON.stringify(r.j));
  assert.equal(r.j.error.code, 'EXAM_LOCK_NOT_MET');
  assert.match(r.j.error.message, /身份 1\/2/);
  assert.match(r.j.error.message, /快餐店 1\/5/);
  assert.match(r.j.error.message, /能力 2000\/5000/);
  const bad = await take(tok, 'nope');
  assert.equal(bad.s, 404);
  assert.equal(bad.j.error.code, 'EXAM_NOT_FOUND');
});

test('第 1 章考过：钞票 = 1 小时全店收入（≈eps×3600，±1）、阅历 = 下一级费用 48×10% = 5（四舍五入）、券 +2、流水 exam_pass、过关行', async () => {
  const {tok, uid} = await regUser(3);
  setLevel(uid, 2, 0);
  setShop(uid, 'fastfood', 5);
  giveStaff(uid, 'sutang', 1); giveStaff(uid, 'guwanqing', 1); // 3 人各 2000，共 6000 ≥ 5000
  const st = await call('GET', '/api/game/profile', null, tok);
  const eps = st.j.identity.income_per_sec; // 纯店铺 eps（loadEconomy().epsTotal；state().total_eps_per_sec 另含工厂 2/s，不能用）
  const cashBefore = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const ticketsBefore = matCount(uid, 'lottery_ticket');
  const k = idem();
  const r = await call('POST', '/api/game/exam/take', {exam_id: 'ch1', staff_keys: ['linxiaoman', 'sutang', 'guwanqing'], idem_key: k}, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.passed, true);
  assert.ok(Math.abs(r.j.rewards.cash - Math.floor(eps * 3600)) <= 1, `钞票 ${r.j.rewards.cash} vs eps ${eps}×3600`);
  assert.equal(r.j.rewards.exp, 5, '下一级费用 48 ×10% 四舍五入');
  assert.equal(r.j.rewards.lottery_ticket, 2);
  assert.deepEqual(r.j.rewards.team, ['linxiaoman', 'sutang', 'guwanqing']);
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash - cashBefore, r.j.rewards.cash);
  assert.equal(matCount(uid, 'lottery_ticket') - ticketsBefore, 2);
  const row = db().prepare("SELECT delta_cash FROM game_ledger WHERE user_id=? AND reason='exam_pass' AND ref_id='ch1'").get(uid);
  assert.ok(row && row.delta_cash === r.j.rewards.cash, '流水 exam_pass 记现金');
  assert.ok(db().prepare('SELECT * FROM game_exam_passes WHERE user_id=? AND exam_id=?').get(uid, 'ch1'), '过关行已记');
  const j = await exams(tok);
  assert.equal(j.exams.find(e => e.id === 'ch1').passed, true);
});

test('重考 ALREADY_PASSED；同 idem 重放标 idempotent 且不双发', async () => {
  const {tok, uid} = await regUser(4);
  setLevel(uid, 2, 0);
  setShop(uid, 'fastfood', 5);
  giveStaff(uid, 'sutang', 1); giveStaff(uid, 'guwanqing', 1);
  const k = idem();
  const r1 = await call('POST', '/api/game/exam/take', {exam_id: 'ch1', staff_keys: ['linxiaoman', 'sutang', 'guwanqing'], idem_key: k}, tok);
  assert.equal(r1.s, 200);
  const cashAfter1 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash;
  const r2 = await take(tok, 'ch1', ['linxiaoman', 'sutang', 'guwanqing']);
  assert.equal(r2.s, 400);
  assert.equal(r2.j.error.code, 'ALREADY_PASSED');
  const r3 = await call('POST', '/api/game/exam/take', {exam_id: 'ch1', staff_keys: ['linxiaoman', 'sutang', 'guwanqing'], idem_key: k}, tok);
  assert.equal(r3.s, 200, JSON.stringify(r3.j));
  assert.equal(r3.j.idempotent, true);
  assert.equal(r3.j.rewards.cash, r1.j.rewards.cash, '重放返快照，不重算');
  assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(uid).cash, cashAfter1, '重放不双发钞票');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason='exam_pass' AND ref_id='ch1'").get(uid).n, 1);
});

test('第 2 章附加锁：进货 0 次不过；补 3 次进货行即过', async () => {
  const {tok, uid} = await regUser(5);
  setLevel(uid, 5, 0);
  setShop(uid, 'supermarket', 5);
  giveStaff(uid, 'sutang', 1); giveStaff(uid, 'guwanqing', 1); giveStaff(uid, 'shenxingye', 1); giveStaff(uid, 'ailin', 1); // 5 人各 2000 = 10000
  let r = await take(tok, 'ch2', ['linxiaoman', 'sutang', 'guwanqing', 'shenxingye', 'ailin']);
  assert.equal(r.s, 400);
  assert.equal(r.j.error.code, 'EXAM_LOCK_NOT_MET');
  assert.match(r.j.error.message, /进货 0\/3/);
  for (let i = 0; i < 3; i++) db().prepare("INSERT INTO game_ledger(user_id,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?)").run(uid, 'shop_restock', 'sess' + i, 'idem-restock-' + i, Date.now());
  r = await take(tok, 'ch2', ['linxiaoman', 'sutang', 'guwanqing', 'shenxingye', 'ailin']);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.passed, true);
});

test('中章考试：30 级 + 任意店 30 级 + 能力 80000，称号「百货传奇」+ 换装 6 到账', async () => {
  const {tok, uid} = await regUser(6);
  setLevel(uid, 30, 0);
  setShop(uid, 'fastfood', 30);
  giveStaff(uid, 'sutang', 50, 5); giveStaff(uid, 'guwanqing', 50, 5); // 各 55000，共 110000
  const r = await take(tok, 'mid30');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.rewards.title, '百货传奇');
  assert.equal(r.j.rewards.outfit, 6);
  assert.equal(matCount(uid, 'title:百货传奇'), 1, '称号到账');
  assert.equal(matCount(uid, 'outfit:6'), 1, '换装 6 到账');
});

test('60 级艺人档位锁：安琪 1 档不过；升到 3 档即过', async () => {
  const {tok, uid} = await regUser(7);
  setLevel(uid, 60, 0);
  setShop(uid, 'fastfood', 60);
  giveStaff(uid, 'sutang', 50, 5); giveStaff(uid, 'guwanqing', 50, 5); giveStaff(uid, 'shenxingye', 50, 5); // 165000 ≥ 140000
  let r = await take(tok, 'lv60');
  assert.equal(r.s, 400);
  assert.equal(r.j.error.code, 'EXAM_LOCK_NOT_MET');
  assert.match(r.j.error.message, /艺人档位 1\/3/);
  db().prepare('UPDATE game_artists SET tier=3 WHERE user_id=? AND artist_key=?').run(uid, 'anqi');
  r = await take(tok, 'lv60');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.passed, true);
});

test('组队规则：>5 拒、未拥有拒、弱队不过、无 team 自动取最强 5 人', async () => {
  const {tok, uid} = await regUser(8);
  setLevel(uid, 2, 0);
  setShop(uid, 'fastfood', 5);
  giveStaff(uid, 'sutang', 1); giveStaff(uid, 'guwanqing', 1);
  let r = await take(tok, 'ch1', ['linxiaoman', 'sutang', 'guwanqing', 'shenxingye', 'ailin', 'tangxiaotang']);
  assert.equal(r.s, 400);
  assert.equal(r.j.error.code, 'BAD_PARAM');
  r = await take(tok, 'ch1', ['linxiaoman', 'not_a_staff']);
  assert.equal(r.s, 400);
  assert.equal(r.j.error.code, 'STAFF_NOT_OWNED');
  r = await take(tok, 'ch1', ['linxiaoman']);
  assert.equal(r.s, 400);
  assert.equal(r.j.error.code, 'EXAM_LOCK_NOT_MET');
  r = await take(tok, 'ch1'); // 不传 team：自动取最强 5 人（3 人各 2000 = 6000；同能力按 key 升序）
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.passed, true);
  assert.deepEqual(r.j.rewards.team, ['guwanqing', 'linxiaoman', 'sutang']);
});
