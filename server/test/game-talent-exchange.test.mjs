// 人才卡兑换 V1（talent-card-exchange-v1.md；主聊 2026-12-02 23:51 确认：人才兑换吃人才碎片，正口径；老口径星光碎片换人才保留）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-talent-exchange.test.mjs（:memory: 库，不碰线上）
// 覆盖：①兑换列表（52 人才/45 艺人、价目、固定人不可换、余额）；②人才碎片兑换（各档价、不足、已拥有不扣、固定人拒、未知目标、
// 幂等）；③老口径星光碎片换人才仍可用、魅力碎片换艺人仍可用；④人才碎片低阶升星（1→2 ×50、2→3 ×100、3→4/4→5 升星碎片 ×15、满星拒、不足拒）；
// ⑤星光卡/魅力卡合成与分解（50/20 同价往返、count 1–10、不足拒）。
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'tx_user' + n, email: 'tx' + n + '@x.test', password: 'Passw0rd123'});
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
const staffRow = (uid, key) => db().prepare('SELECT * FROM game_staff WHERE user_id=? AND staff_key=?').get(uid, key);
const setStar = (uid, key, star) => db().prepare('UPDATE game_staff SET star=? WHERE user_id=? AND staff_key=?').run(star, uid, key);
const byTier = (tier, fixed) => CFG.staff.find(s => s.tier === tier && !!s.fixedCard === !!fixed);

test('兑换列表：52 人才（47 可换 + 5 固定）/ 45 艺人（41 可换 + 4 固定）、价目与余额', async () => {
  const {tok, uid} = await regUser(1);
  const r = await call('GET', '/api/game/cards/exchange/list', null, tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.talent.length, 52);
  assert.equal(r.j.talent.filter(x => x.exchangeable).length, 47);
  assert.equal(r.j.talent.filter(x => !x.exchangeable).length, 5);
  assert.equal(r.j.artists.length, 45);
  assert.equal(r.j.artists.filter(x => x.exchangeable).length, 41);
  assert.equal(r.j.artists.filter(x => !x.exchangeable).length, 4);
  // 价目抽查：人才 T1 50 / T7 500，艺人 T1 20 / T5 200
  assert.equal(r.j.talent.find(x => x.tier === 1).price, 50);
  assert.equal(r.j.talent.find(x => x.tier === 7 && x.exchangeable).price, 500);
  assert.equal(r.j.artists.find(x => x.tier === 1).price, 20);
  assert.equal(r.j.artists.find(x => x.tier === 5).price, 200);
  // 固定人不在可换之列
  assert.equal(r.j.talent.find(x => x.target_key === 'tangxiaotang').exchangeable, false);
  assert.equal(r.j.talent.find(x => x.target_key === 'jiangchaosheng').exchangeable, false);
  assert.equal(r.j.artists.find(x => x.target_key === 'muxinglan').exchangeable, false);
  // 开局送的林小满已拥有
  assert.equal(r.j.talent.find(x => x.target_key === 'linxiaoman').owned, true);
  // 余额全 0
  assert.deepEqual(r.j.balances, {talent_fragment: 0, star_shard: 0, charm_fragment: 0, starlight_card: 0, charm_card: 0, hr_card: 0});
  // 老口径价目参考在
  assert.equal(r.j.legacy.starlight[7], 500);
  assert.equal(matCount(uid, 'talent_fragment'), 0);
});

test('人才碎片兑换：T1 50 / T7 500 扣费得人；不足拒；已拥有不扣；固定人拒；未知目标拒；幂等', async () => {
  const {tok, uid} = await regUser(2);
  const t1 = byTier(1, false), t7 = byTier(7, false);
  // 不足
  grantMat(uid, 'talent_fragment', 49);
  assert.equal((await call('POST', '/api/game/cards/exchange/talent', {target_key: t1.key, idem_key: idem()}, tok)).j.error.code, 'CARD_FRAGMENTS_SHORT');
  assert.equal(matCount(uid, 'talent_fragment'), 49);
  // T1 换成功
  grantMat(uid, 'talent_fragment', 1);
  const e1 = await call('POST', '/api/game/cards/exchange/talent', {target_key: t1.key, idem_key: idem()}, tok);
  assert.equal(e1.s, 200, JSON.stringify(e1.j));
  assert.equal(e1.j.fragments_left, 0);
  assert.ok(staffRow(uid, t1.key), '换到的人进 game_staff');
  assert.equal(staffRow(uid, t1.key).star, 1);
  // 已拥有：不扣碎片
  grantMat(uid, 'talent_fragment', 50);
  const e1b = await call('POST', '/api/game/cards/exchange/talent', {target_key: t1.key, idem_key: idem()}, tok);
  assert.equal(e1b.j.already_owned, true);
  assert.equal(matCount(uid, 'talent_fragment'), 50);
  // T7 500 换成功
  grantMat(uid, 'talent_fragment', 450);
  const e7 = await call('POST', '/api/game/cards/exchange/talent', {target_key: t7.key, idem_key: idem()}, tok);
  assert.equal(e7.s, 200, JSON.stringify(e7.j));
  assert.equal(e7.j.fragments_left, 0);
  assert.ok(staffRow(uid, t7.key));
  // 固定人拒
  grantMat(uid, 'talent_fragment', 500);
  assert.equal((await call('POST', '/api/game/cards/exchange/talent', {target_key: 'tangxiaotang', idem_key: idem()}, tok)).j.error.code, 'NOT_EXCHANGEABLE');
  assert.equal((await call('POST', '/api/game/cards/exchange/talent', {target_key: 'jiangchaosheng', idem_key: idem()}, tok)).j.error.code, 'NOT_EXCHANGEABLE');
  assert.equal(matCount(uid, 'talent_fragment'), 500, '固定人拒不扣碎片');
  // 未知目标
  assert.equal((await call('POST', '/api/game/cards/exchange/talent', {target_key: 'no_such_staff', idem_key: idem()}, tok)).j.error.code, 'BAD_TARGET');
  // 幂等：同 idem_key 重放不双扣
  grantMat(uid, 'talent_fragment', 100);
  const t2 = byTier(2, false);
  const k = idem();
  const p1 = await call('POST', '/api/game/cards/exchange/talent', {target_key: t2.key, idem_key: k}, tok);
  assert.equal(p1.s, 200, JSON.stringify(p1.j));
  const before = matCount(uid, 'talent_fragment');
  const p2 = await call('POST', '/api/game/cards/exchange/talent', {target_key: t2.key, idem_key: k}, tok);
  assert.equal(p2.j.idempotent, true);
  assert.equal(matCount(uid, 'talent_fragment'), before, '重放不双扣');
});

test('老口径保留：星光碎片换人才、魅力碎片换艺人仍可用', async () => {
  const {tok, uid} = await regUser(3);
  const t1 = byTier(1, false);
  grantMat(uid, 'star_shard', 50);
  grantMat(uid, 'talent_fragment', 999);
  const e = await call('POST', '/api/game/cards/exchange', {card: 'starlight', target_key: t1.key, idem_key: idem()}, tok);
  assert.equal(e.s, 200, JSON.stringify(e.j));
  assert.equal(matCount(uid, 'star_shard'), 0, '老口径扣星光碎片');
  assert.equal(matCount(uid, 'talent_fragment'), 999, '老口径不碰人才碎片');
  assert.ok(staffRow(uid, t1.key));
  // 魅力碎片换艺人
  const a1 = CFG.artistRoster.find(a => a.tier === 1 && !a.fixedCard);
  grantMat(uid, 'charm_fragment', 20);
  const ea = await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: a1.key, idem_key: idem()}, tok);
  assert.equal(ea.s, 200, JSON.stringify(ea.j));
  assert.equal(matCount(uid, 'charm_fragment'), 0);
  assert.ok(db().prepare('SELECT * FROM game_artists WHERE user_id=? AND artist_key=?').get(uid, a1.key));
  // 固定艺人老口径也拒
  assert.equal((await call('POST', '/api/game/cards/exchange', {card: 'charm', target_key: 'muxinglan', idem_key: idem()}, tok)).j.error.code, 'NOT_EXCHANGEABLE');
});

test('人才碎片低阶升星：1→2 ×50、2→3 ×100、3→4/4→5 升星碎片 ×15、满星拒、不足拒', async () => {
  const {tok, uid} = await regUser(4);
  // 不足：林小满 1 星，无碎片
  assert.equal((await call('POST', '/api/game/staff/starup/fragment', {staff_key: 'linxiaoman', idem_key: idem()}, tok)).j.error.code, 'INSUFFICIENT_MATERIAL');
  assert.equal(staffRow(uid, 'linxiaoman').star, 1);
  // 1→2 人才碎片 ×50
  grantMat(uid, 'talent_fragment', 50);
  const s2 = await call('POST', '/api/game/staff/starup/fragment', {staff_key: 'linxiaoman', idem_key: idem()}, tok);
  assert.equal(s2.s, 200, JSON.stringify(s2.j));
  assert.equal(s2.j.star, 2); assert.equal(s2.j.material, 'talent_fragment'); assert.equal(s2.j.cost, 50);
  assert.equal(matCount(uid, 'talent_fragment'), 0);
  // 2→3 人才碎片 ×100
  grantMat(uid, 'talent_fragment', 100);
  const s3 = await call('POST', '/api/game/staff/starup/fragment', {staff_key: 'linxiaoman', idem_key: idem()}, tok);
  assert.equal(s3.j.star, 3); assert.equal(s3.j.material, 'talent_fragment'); assert.equal(s3.j.cost, 100);
  // 3→4 升星碎片 ×15
  grantMat(uid, 'starup_fragment', 15);
  const s4 = await call('POST', '/api/game/staff/starup/fragment', {staff_key: 'linxiaoman', idem_key: idem()}, tok);
  assert.equal(s4.j.star, 4); assert.equal(s4.j.material, 'starup_fragment'); assert.equal(s4.j.cost, 15);
  // 4→5 升星碎片 ×15
  grantMat(uid, 'starup_fragment', 15);
  const s5 = await call('POST', '/api/game/staff/starup/fragment', {staff_key: 'linxiaoman', idem_key: idem()}, tok);
  assert.equal(s5.j.star, 5); assert.equal(s5.j.material, 'starup_fragment'); assert.equal(s5.j.cost, 15);
  // 满星拒
  assert.equal((await call('POST', '/api/game/staff/starup/fragment', {staff_key: 'linxiaoman', idem_key: idem()}, tok)).j.error.code, 'STAR_MAX');
  // 未拥有拒
  assert.equal((await call('POST', '/api/game/staff/starup/fragment', {staff_key: 'sutang', idem_key: idem()}, tok)).j.error.code, 'STAFF_NOT_OWNED');
});

test('星光卡/魅力卡合成与分解：50/20 同价往返、count 1–10、不足拒', async () => {
  const {tok, uid} = await regUser(5);
  // 合成：50 星光碎片 → 1 星光卡（先给 550：合 1 张 50 + 合 10 张 500）
  grantMat(uid, 'star_shard', 550);
  const syn1 = await call('POST', '/api/game/cards/synthesize', {card: 'starlight', idem_key: idem()}, tok);
  assert.equal(syn1.s, 200, JSON.stringify(syn1.j));
  assert.equal(syn1.j.cards, 1); assert.equal(syn1.j.material_left, 500);
  // 合成 ×10
  const syn10 = await call('POST', '/api/game/cards/synthesize', {card: 'starlight', count: 10, idem_key: idem()}, tok);
  assert.equal(syn10.s, 200, JSON.stringify(syn10.j));
  assert.equal(syn10.j.cards, 11); assert.equal(syn10.j.material_cost, 500);
  assert.equal(matCount(uid, 'star_shard'), 0);
  // 魅力卡合成：20 魅力碎片 → 1
  grantMat(uid, 'charm_fragment', 20);
  const synC = await call('POST', '/api/game/cards/synthesize', {card: 'charm', idem_key: idem()}, tok);
  assert.equal(synC.j.cards, 1); assert.equal(synC.j.material, 'charm_fragment');
  // 校验
  assert.equal((await call('POST', '/api/game/cards/synthesize', {card: 'hr', idem_key: idem()}, tok)).j.error.code, 'BAD_PARAM');
  assert.equal((await call('POST', '/api/game/cards/synthesize', {card: 'starlight', count: 0, idem_key: idem()}, tok)).j.error.code, 'BAD_PARAM');
  assert.equal((await call('POST', '/api/game/cards/synthesize', {card: 'starlight', count: 11, idem_key: idem()}, tok)).j.error.code, 'BAD_PARAM');
  assert.equal((await call('POST', '/api/game/cards/synthesize', {card: 'starlight', idem_key: idem()}, tok)).j.error.code, 'INSUFFICIENT_MATERIAL');
  // 分解：1 星光卡 → 50 星光碎片
  const br1 = await call('POST', '/api/game/cards/breakdown', {card: 'starlight', idem_key: idem()}, tok);
  assert.equal(br1.s, 200, JSON.stringify(br1.j));
  assert.equal(br1.j.material_gained, 50); assert.equal(br1.j.cards, 10);
  assert.equal(matCount(uid, 'star_shard'), 50);
  // 分解 ×10
  const br10 = await call('POST', '/api/game/cards/breakdown', {card: 'starlight', count: 10, idem_key: idem()}, tok);
  assert.equal(br10.j.material_gained, 500); assert.equal(br10.j.cards, 0);
  // 卡不足
  assert.equal((await call('POST', '/api/game/cards/breakdown', {card: 'starlight', idem_key: idem()}, tok)).j.error.code, 'CARD_SHORT');
  // 魅力卡分解
  const brC = await call('POST', '/api/game/cards/breakdown', {card: 'charm', idem_key: idem()}, tok);
  assert.equal(brC.j.material_gained, 20); assert.equal(matCount(uid, 'charm_fragment'), 20);
});
