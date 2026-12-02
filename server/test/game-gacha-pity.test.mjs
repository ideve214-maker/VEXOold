// 扭蛋概率 V3 + 保底（gacha-probability-pity-v1.md；主聊 2026-12-03 00:05 派单，三方案之③）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-gacha-pity.test.mjs（:memory: 库，不碰线上）
// 覆盖：①权重表（单项权重、合计 100,000、随机材料 12,245 归一化、state() pool 带 weight、pity_threshold 500、
// 新号 pity_count 0）；②计数递增（免费单抽/付费单抽/10 连都 +1）；③500 保底触发（499 + 1 抽 → 人资卡 +1、
// 计数归 0、pity_granted 1、ledger 有 gacha_pity 行）；④保底结转（495 + 10 连 → 触发 1 次、计数余 5）；
// ⑤10 连保底（30 次 10 连每发必有稀有及以上；前 9 发全普通时第 10 发必为人才碎片 ×2）；
// ⑥随机抽中人资卡不重置（250 起连抽 10 次 → 260，中间无论抽中什么计数只增）；
// ⑦重放不重复触发保底（同一 idem_key 重放不二次送卡）；⑧staffDraw 不算保底计数。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

let srv, base, seq = 0;
const idem = () => 'idem-' + (++seq) + '-' + Date.now();
test.before(async () => {
  srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1'});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => srv.close());
const call = async (m, p, body, t) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
const regUser = async (n) => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'gp_user' + n, email: 'gp' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
const grantMat = (uid, key, n) => {
  db().prepare("INSERT INTO game_materials(user_id, material_key, count) VALUES(?,?,?) ON CONFLICT(user_id, material_key) DO UPDATE SET count=count+excluded.count").run(uid, key, n);
};
const pityCount = (uid) => db().prepare('SELECT gacha_pity FROM game_profiles WHERE user_id=?').get(uid).gacha_pity;
const setPity = (uid, n) => db().prepare('UPDATE game_profiles SET gacha_pity=? WHERE user_id=?').run(n, uid);
const draw = (tok, count) => call('POST', '/api/game/gacha/draw', {count, idem_key: idem()}, tok);

test('权重表：12 项权重合计 100,000（随机材料 12,245 归一化）；state() pool 带 weight；保底阈值 500；新号 pity 0', async () => {
  const expected = {
    star_shard: 12250, lottery_ticket: 12250, starup_fragment: 12250, partner_exp: 12250,
    freshness: 12250, aptitude_exp: 12250, charm_point: 12250, random_material: 12245,
    talent_fragment: 2000, starlight_card: 2, charm_card: 2, hr_card: 1,
  };
  assert.equal(CFG.gacha.pool.length, 12);
  assert.equal(CFG.gacha.pool.reduce((a, p) => a + p.weight, 0), 100000);
  for (const p of CFG.gacha.pool) assert.equal(p.weight, expected[p.key], p.key);
  assert.equal(CFG.gacha.pityThreshold, 500);
  const {tok, uid} = await regUser(1);
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.equal(st.j.gacha.pool.reduce((a, p) => a + p.weight, 0), 100000);
  assert.equal(st.j.gacha.pool.find(p => p.key === 'random_material').weight, 12245);
  assert.equal(st.j.gacha.pool.find(p => p.key === 'hr_card').weight, 1);
  assert.equal(st.j.gacha.pity_count, 0);
  assert.equal(st.j.gacha.pity_threshold, 500);
  assert.equal(pityCount(uid), 0);
});

test('计数递增：免费单抽 +1、付费单抽 +1、10 连 +10（免费抽也算）', async () => {
  const {tok, uid} = await regUser(2);
  grantMat(uid, 'lottery_ticket', 10);
  const d1 = await draw(tok, 1);
  assert.equal(d1.s, 200, JSON.stringify(d1.j));
  assert.equal(d1.j.pity_count, 1);
  assert.equal(d1.j.pity_granted, 0);
  assert.equal(pityCount(uid), 1);
  for (let i = 0; i < 9; i++) {
    const d = await draw(tok, 1);
    assert.equal(d.s, 200, JSON.stringify(d.j));
  }
  assert.equal(pityCount(uid), 10, '10 次免费单抽后计数 10');
  const dPaid = await draw(tok, 1);
  assert.equal(dPaid.s, 200, JSON.stringify(dPaid.j));
  assert.equal(dPaid.j.ticket_cost, 1);
  assert.equal(dPaid.j.pity_count, 11);
  const d10 = await draw(tok, 10);
  assert.equal(d10.s, 200, JSON.stringify(d10.j));
  assert.equal(d10.j.pity_count, 21);
  assert.equal(d10.j.pity_granted, 0);
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.j.gacha.pity_count, 21);
});

test('500 保底触发：499 + 1 抽 → 人资卡 +1、计数归 0、pity_granted 1、ledger 有 gacha_pity 行', async () => {
  const {tok, uid} = await regUser(3);
  setPity(uid, 499);
  assert.equal(matCount(uid, 'hr_card'), 0);
  const d = await draw(tok, 1);
  assert.equal(d.s, 200, JSON.stringify(d.j));
  assert.equal(d.j.pity_count, 0);
  assert.equal(d.j.pity_granted, 1);
  assert.equal(d.j.pity_threshold, 500);
  assert.equal(d.j.cards.hr_card, 1);
  assert.equal(matCount(uid, 'hr_card'), 1);
  assert.equal(pityCount(uid), 0);
  const row = db().prepare("SELECT * FROM game_ledger WHERE user_id=? AND reason='gacha_pity'").get(uid);
  assert.ok(row, '应有 gacha_pity 流水');
  assert.equal(row.ref_id, 'hr_card:1');
});

test('保底结转：495 + 10 连 → 触发 1 次、计数余 5（多余抽数不浪费）', async () => {
  const {tok, uid} = await regUser(4);
  setPity(uid, 495);
  grantMat(uid, 'lottery_ticket', 9);
  const d = await draw(tok, 10);
  assert.equal(d.s, 200, JSON.stringify(d.j));
  assert.equal(d.j.pity_count, 5);
  assert.equal(d.j.pity_granted, 1);
  assert.equal(matCount(uid, 'hr_card'), 1);
  assert.equal(pityCount(uid), 5);
});

test('10 连保底：30 次 10 连每发必有稀有及以上；前 9 发全普通时第 10 发必为人才碎片 ×2', async () => {
  const {tok, uid} = await regUser(5);
  grantMat(uid, 'lottery_ticket', 300);
  let forcedCases = 0;
  for (let i = 0; i < 30; i++) {
    const d = await draw(tok, 10);
    assert.equal(d.s, 200, JSON.stringify(d.j));
    assert.equal(d.j.results.length, 10);
    assert.ok(d.j.results.some(r => r.tier !== 'common'), `第 ${i + 1} 次 10 连必出稀有及以上`);
    if (d.j.results.slice(0, 9).every(r => r.tier === 'common')) {
      forcedCases++;
      assert.equal(d.j.results[9].key, 'talent_fragment', `第 ${i + 1} 次 10 连：前 9 全普通时第 10 发须为人才碎片`);
      assert.equal(d.j.results[9].count, 2);
      assert.equal(d.j.results[9].tier, 'rare');
    }
  }
  assert.ok(forcedCases > 0, '30 次 10 连里应有前 9 全普通的情况（约 83% 概率/次）');
  assert.equal(pityCount(uid), 300);
});

test('随机抽中人资卡不重置：250 起连抽 10 次 → 260（计数只增，中间无论抽中什么都不归零）', async () => {
  const {tok, uid} = await regUser(6);
  setPity(uid, 250);
  for (let i = 0; i < 10; i++) {
    const d = await draw(tok, 1);
    assert.equal(d.s, 200, JSON.stringify(d.j));
    assert.equal(d.j.pity_count, 251 + i);
    assert.equal(d.j.pity_granted, 0);
  }
  assert.equal(pityCount(uid), 260);
});

test('重放不重复触发保底：同一 idem_key 重放不二次送卡、不改计数', async () => {
  const {tok, uid} = await regUser(7);
  setPity(uid, 499);
  const k = idem();
  const d1 = await call('POST', '/api/game/gacha/draw', {count: 1, idem_key: k}, tok);
  assert.equal(d1.s, 200, JSON.stringify(d1.j));
  assert.equal(d1.j.pity_granted, 1);
  assert.equal(matCount(uid, 'hr_card'), 1);
  const d2 = await call('POST', '/api/game/gacha/draw', {count: 1, idem_key: k}, tok);
  assert.equal(d2.s, 200, JSON.stringify(d2.j));
  // 同进程重放走内存 idemCache，返回原响应全文（含原 results、pity_granted 1），不是 summaryFn 的空结果
  assert.equal(d2.j.idempotent, true);
  assert.deepEqual(d2.j.results, d1.j.results);
  assert.equal(d2.j.pity_count, 0);
  assert.equal(d2.j.pity_granted, 1);
  assert.equal(matCount(uid, 'hr_card'), 1, '重放不得二次送卡');
  assert.equal(pityCount(uid), 0);
});

test('staffDraw 不算保底计数：抽人 1 次后 pity 仍为 0', async () => {
  const {tok, uid} = await regUser(8);
  grantMat(uid, 'lottery_ticket', 1);
  const d = await call('POST', '/api/game/staff/draw', {count: 1, idem_key: idem()}, tok);
  assert.equal(d.s, 200, JSON.stringify(d.j));
  assert.equal(pityCount(uid), 0);
  const st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.j.gacha.pity_count, 0);
});
