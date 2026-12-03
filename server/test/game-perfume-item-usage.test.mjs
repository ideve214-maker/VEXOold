// 香水三档 + 道具 V1 使用（P1 ②③：perfume-three-tiers-v1.md + item-usage-v1.md；主聊 2026-12-03 05:00 裁定 + 05:49 派单）
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-perfume-item-usage.test.mjs（:memory: 库，不碰线上）
// 覆盖：①配置（materialDefs 49、扭蛋池普通香水 2,000/8 普通各 -250/合计 100,000、香水商城 3 件、宴会店 +3 香水、
//       perfumeCharm 1/10/20）；②store() 含 perfume_shop；③香水商城买（扣钻石、每日限 10/5/3、钻石不足、BAD_SKU）；
//       ④宴会店买香水（30 级门、宴会币扣费、每日限 10/5/3）；⑤artist/perfume（+1/+10/+20、不限次数、错码、重放不双扣）；
//       ⑥artist/charm-point（count 1..10、超限 BAD_PARAM、不足）；⑦artist/cheer（+20、每艺人每天 3 根上限、隔天重置、
//       不同艺人分开计、好感不加）；⑧staff/aptitude-exp（字面：耗 1 给 1 净 0、错码、重放）；⑨filmShoot 耗胶卷 ×1
//       （无胶卷 FILM_ROLL_SHORT、有胶卷拍 1 部扣 1、重放不双扣）；⑩胶卷来源口（宴会店 banquet_film_roll 可买；
//       会馆店 guild_film_roll_5 配置在位）。
// 时间可控（createApp clock）：2026-12-02 08:00 上海时间起。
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'perf_user' + n, email: 'perf' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const giveMat = (uid, key, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, key, n);
const matCount = (uid, key) => { const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key); return r ? r.count : 0; };
const charmOf = (uid, artistKey) => db().prepare('SELECT charm FROM game_artists WHERE user_id=? AND artist_key=?').get(uid, artistKey).charm;
const setProfile = (uid, patch) => {
  const cols = Object.keys(patch);
  db().prepare(`UPDATE game_profiles SET ${cols.map(c => c + '=?').join(',')} WHERE user_id=?`).run(...cols.map(c => patch[c]), uid);
};
const addArtist = (uid, key, tier, charm) => db().prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)').run(uid, key, tier, charm, 'test', nowMs);
const errCode = j => j && j.error && j.error.code;

test('配置：materialDefs 52（香水三档全在 + 差旅券 + 阅历卡 2 种 V3 §15）+ 扭蛋池普通香水 2,000（8 普通各 -250、合计 100,000）+ 两店香水配置', async () => {
  assert.equal(CFG.materialDefs.length, 52);
  for (const k of ['perfume_common', 'perfume_collection', 'perfume_supreme']) {
    assert.ok(CFG.materialDefs.find(m => m.key === k), k);
  }
  assert.equal(CFG.materialDefs.find(m => m.key === 'perfume_collection').name, '香水·典藏');
  assert.equal(CFG.materialDefs.find(m => m.key === 'perfume_supreme').name, '香水·至臻');
  const expected = {
    star_shard: 12000, lottery_ticket: 12000, starup_fragment: 12000, partner_exp: 12000,
    freshness: 12000, aptitude_exp: 12000, charm_point: 12000, random_material: 11995,
    perfume_common: 2000, talent_fragment: 2000, starlight_card: 2, charm_card: 2, hr_card: 1,
  };
  assert.equal(CFG.gacha.pool.length, 13);
  assert.equal(CFG.gacha.pool.reduce((a, p) => a + p.weight, 0), 100000);
  for (const p of CFG.gacha.pool) assert.equal(p.weight, expected[p.key], p.key);
  assert.deepEqual(CFG.perfumeCharm, {perfume_common: 1, perfume_collection: 10, perfume_supreme: 20});
  assert.deepEqual(CFG.perfumeShop.map(s => [s.sku, s.price_diamond, s.limit.count]), [
    ['perfume_common', 10, 10], ['perfume_collection', 50, 5], ['perfume_supreme', 100, 3],
  ]);
  assert.equal(CFG.banquetShop.length, 20, '宴会商城 20 件（18 件 + 阅历卡 2 件 V3 §15）');
  assert.deepEqual(CFG.banquetShop.filter(s => s.sku.includes('perfume')).map(s => [s.sku, s.price_banquet_coin, s.limit.count]), [
    ['banquet_perfume_common', 50, 10], ['banquet_perfume_collection', 200, 5], ['banquet_perfume_supreme', 500, 3],
  ]);
});

test('store() 含 perfume_shop 3 件；香水商城买：扣钻石、每日限 10/5/3、钻石不足、BAD_SKU', async () => {
  const u = await regUser(1);
  setProfile(u.uid, {diamond: 1000});
  const st = await call('GET', '/api/game/store', null, u.tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  assert.equal(st.j.perfume_shop.length, 3);
  assert.equal(st.j.perfume_shop[0].sku, 'perfume_common');
  const buy = (sku) => call('POST', '/api/game/store/buy', {sku, idem_key: idem()}, u.tok);
  let r = await buy('perfume_common');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'perfume_common'), 1);
  assert.equal(db().prepare('SELECT diamond FROM game_profiles WHERE user_id=?').get(u.uid).diamond, 990);
  // 每日限 10：再买 9 瓶满额，第 11 瓶 LIMIT_REACHED（不扣钻石）
  for (let i = 0; i < 9; i++) { r = await buy('perfume_common'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal(matCount(u.uid, 'perfume_common'), 10);
  r = await buy('perfume_common');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LIMIT_REACHED');
  assert.equal(db().prepare('SELECT diamond FROM game_profiles WHERE user_id=?').get(u.uid).diamond, 900);
  // 典藏限 5、至臻限 3
  for (let i = 0; i < 5; i++) { r = await buy('perfume_collection'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  r = await buy('perfume_collection');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LIMIT_REACHED');
  for (let i = 0; i < 3; i++) { r = await buy('perfume_supreme'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  r = await buy('perfume_supreme');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LIMIT_REACHED');
  assert.equal(matCount(u.uid, 'perfume_collection'), 5);
  assert.equal(matCount(u.uid, 'perfume_supreme'), 3);
  // 钻石不足：只剩 900 - 250 - 300 = 350，买不起至臻（100 够）——先花到 <100 再试
  setProfile(u.uid, {diamond: 50});
  r = await buy('perfume_supreme');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LIMIT_REACHED', '已满 3 个先报限购');
  const u2 = await regUser(2);
  setProfile(u2.uid, {diamond: 50});
  r = await call('POST', '/api/game/store/buy', {sku: 'perfume_supreme', idem_key: idem()}, u2.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_DIAMOND');
  r = await call('POST', '/api/game/store/buy', {sku: 'perfume_nope', idem_key: idem()}, u2.tok);
  assert.equal(r.s, 404); assert.equal(errCode(r.j), 'BAD_SKU');
});

test('宴会店买香水：30 级门、宴会币扣费、每日限 10/5/3', async () => {
  const u = await regUser(3);
  giveMat(u.uid, 'banquet_coin', 10000);
  const buy = (sku) => call('POST', '/api/game/banquet/shop/buy', {sku, idem_key: idem()}, u.tok);
  let r = await buy('banquet_perfume_common');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LEVEL_LOW', '<30 级不能进宴会店');
  setProfile(u.uid, {level: 30});
  r = await buy('banquet_perfume_common');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'perfume_common'), 1);
  assert.equal(matCount(u.uid, 'banquet_coin'), 9950);
  r = await buy('banquet_perfume_collection');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'banquet_coin'), 9750);
  // 至臻限 3：买 3 瓶，第 4 瓶 LIMIT_REACHED
  for (let i = 0; i < 3; i++) { r = await buy('banquet_perfume_supreme'); assert.equal(r.s, 200, JSON.stringify(r.j)); }
  assert.equal(matCount(u.uid, 'perfume_supreme'), 3);
  assert.equal(matCount(u.uid, 'banquet_coin'), 9750 - 1500);
  r = await buy('banquet_perfume_supreme');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'LIMIT_REACHED');
  // 宴会币不足
  setProfile(u.uid, {level: 30});
  db().prepare('UPDATE game_materials SET count=10 WHERE user_id=? AND material_key=?').run(u.uid, 'banquet_coin');
  r = await buy('banquet_perfume_collection');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_BANQUET_COIN');
});

test('artist/perfume：普通 +1、典藏 +10、至臻 +20，不限次数；错码；重放不双扣', async () => {
  const u = await regUser(4);
  giveMat(u.uid, 'perfume_common', 2);
  giveMat(u.uid, 'perfume_collection', 1);
  giveMat(u.uid, 'perfume_supreme', 1);
  const use = (key) => call('POST', '/api/game/artist/perfume', {artist_key: 'anqi', perfume_key: key, idem_key: idem()}, u.tok);
  const c0 = charmOf(u.uid, 'anqi');
  let r = await use('perfume_common');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.charm_gained, 1); assert.equal(r.j.charm, c0 + 1);
  assert.equal(matCount(u.uid, 'perfume_common'), 1);
  r = await use('perfume_common');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.charm, c0 + 2, '不限每天次数，第 2 瓶照常加');
  assert.equal(matCount(u.uid, 'perfume_common'), 0);
  r = await use('perfume_collection');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.charm_gained, 10); assert.equal(r.j.charm, c0 + 12);
  r = await use('perfume_supreme');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.charm_gained, 20); assert.equal(r.j.charm, c0 + 32);
  // 用完：再点 INSUFFICIENT_MATERIAL；错艺人 ARTIST_NOT_OWNED；错香水 BAD_PARAM
  r = await use('perfume_common');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_MATERIAL');
  r = await call('POST', '/api/game/artist/perfume', {artist_key: 'nobody', perfume_key: 'perfume_common', idem_key: idem()}, u.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'ARTIST_NOT_OWNED');
  r = await call('POST', '/api/game/artist/perfume', {artist_key: 'anqi', perfume_key: 'perfume_nope', idem_key: idem()}, u.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'BAD_PARAM');
  // 重放：同一 idem_key 不双扣（典藏已 0，再重放也不报错不扣）
  giveMat(u.uid, 'perfume_collection', 1);
  const k = idem();
  r = await call('POST', '/api/game/artist/perfume', {artist_key: 'anqi', perfume_key: 'perfume_collection', idem_key: k}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const c1 = charmOf(u.uid, 'anqi');
  r = await call('POST', '/api/game/artist/perfume', {artist_key: 'anqi', perfume_key: 'perfume_collection', idem_key: k}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(charmOf(u.uid, 'anqi'), c1, '重放不重复加魅力');
  assert.equal(matCount(u.uid, 'perfume_collection'), 0, '重放不重复扣香水');
});

test('artist/charm-point：count 1..10，超限 BAD_PARAM，不足 INSUFFICIENT_MATERIAL', async () => {
  const u = await regUser(5);
  giveMat(u.uid, 'charm_point', 25);
  const use = (count) => call('POST', '/api/game/artist/charm-point', {artist_key: 'anqi', count, idem_key: idem()}, u.tok);
  const c0 = charmOf(u.uid, 'anqi');
  let r = await use(undefined);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.charm_gained, 1, 'count 缺省为 1');
  r = await use(10);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.charm_gained, 10); assert.equal(r.j.charm, c0 + 11);
  assert.equal(matCount(u.uid, 'charm_point'), 14);
  for (const bad of [0, 11, 2.5, 'x']) {
    r = await use(bad);
    assert.equal(r.s, 400, 'count=' + bad); assert.equal(errCode(r.j), 'BAD_PARAM');
  }
  assert.equal(matCount(u.uid, 'charm_point'), 14, '超限不扣');
  r = await use(10);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'charm_point'), 4);
  r = await use(10);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_MATERIAL');
  r = await call('POST', '/api/game/artist/charm-point', {artist_key: 'nobody', count: 1, idem_key: idem()}, u.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'ARTIST_NOT_OWNED');
});

test('artist/cheer：+20 魅力、每艺人每天 3 根上限、隔天重置、不同艺人分开计', async () => {
  const u = await regUser(6);
  giveMat(u.uid, 'cheer_stick', 10);
  addArtist(u.uid, 'suke', 2, 300);
  const cheer = (key) => call('POST', '/api/game/artist/cheer', {artist_key: key, idem_key: idem()}, u.tok);
  const c0 = charmOf(u.uid, 'anqi');
  for (let i = 1; i <= 3; i++) {
    const r = await cheer('anqi');
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.charm_gained, 20); assert.equal(r.j.cheered_today, i);
    assert.equal(r.j.charm, c0 + 20 * i);
  }
  assert.equal(matCount(u.uid, 'cheer_stick'), 7);
  let r = await cheer('anqi');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'CHEER_DAILY_LIMIT', '第 4 根被拦');
  assert.equal(matCount(u.uid, 'cheer_stick'), 7, '被拦不扣荧光棒');
  // 不同艺人分开计：苏可还能送 3 根
  const s0 = charmOf(u.uid, 'suke');
  r = await cheer('suke');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.charm, s0 + 20); assert.equal(r.j.cheered_today, 1);
  // 隔天重置
  advance(DAY);
  r = await cheer('anqi');
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.cheered_today, 1);
  assert.equal(matCount(u.uid, 'cheer_stick'), 5);
  // 错艺人 / 没棒
  r = await call('POST', '/api/game/artist/cheer', {artist_key: 'nobody', idem_key: idem()}, u.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'ARTIST_NOT_OWNED');
  db().prepare('UPDATE game_materials SET count=0 WHERE user_id=? AND material_key=?').run(u.uid, 'cheer_stick');
  advance(DAY);
  r = await cheer('anqi');
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_MATERIAL');
});

test('staff/aptitude-exp：再裁——耗 1 得 10，净 +9；错码；重放不双变', async () => {
  const u = await regUser(7);
  giveMat(u.uid, 'aptitude_exp', 5);
  const use = () => call('POST', '/api/game/staff/aptitude-exp', {staff_key: 'linxiaoman', idem_key: idem()}, u.tok);
  let r = await use();
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.granted, 10); assert.equal(r.j.consumed, 1);
  assert.equal(r.j.aptitude_exp, 14, '耗 1 得 10，余额 5→14（净 +9；旧净 0 口径已废）');
  assert.equal(matCount(u.uid, 'aptitude_exp'), 14);
  r = await call('POST', '/api/game/staff/aptitude-exp', {staff_key: 'nobody', idem_key: idem()}, u.tok);
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'STAFF_NOT_OWNED');
  db().prepare('UPDATE game_materials SET count=0 WHERE user_id=? AND material_key=?').run(u.uid, 'aptitude_exp');
  r = await use();
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'INSUFFICIENT_MATERIAL');
  giveMat(u.uid, 'aptitude_exp', 3);
  const k = idem();
  r = await call('POST', '/api/game/staff/aptitude-exp', {staff_key: 'linxiaoman', idem_key: k}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  r = await call('POST', '/api/game/staff/aptitude-exp', {staff_key: 'linxiaoman', idem_key: k}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'aptitude_exp'), 12, '重放不重复耗/给（3 - 1 + 10 = 12）');
});

test('filmShoot 耗胶卷 ×1：无胶卷 FILM_ROLL_SHORT；有胶卷拍 1 部扣 1；重放不双扣', async () => {
  const u = await regUser(8);
  const shoot = () => call('POST', '/api/game/film/shoot', {artist_key: 'anqi', script_key: 'small', idem_key: idem()}, u.tok);
  let r = await shoot();
  assert.equal(r.s, 400); assert.equal(errCode(r.j), 'FILM_ROLL_SHORT');
  giveMat(u.uid, 'film_roll', 2);
  const k = idem();
  r = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', script_key: 'small', idem_key: k}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'film_roll'), 1, '拍 1 部扣 1 张');
  r = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', script_key: 'small', idem_key: k}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'film_roll'), 1, '重放不重复扣胶卷');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_works WHERE user_id=?").get(u.uid).n, 1);
});

test('胶卷来源口：宴会店 banquet_film_roll 可买；会馆店 guild_film_roll_5 配置在位', async () => {
  assert.ok(CFG.guildShop.find(s => s.sku === 'guild_film_roll_5'), '会馆店胶卷 ×5/100 会馆币/每日限 2');
  assert.equal(CFG.guildShop.find(s => s.sku === 'guild_film_roll_5').contents.materials.film_roll, 5);
  const u = await regUser(9);
  setProfile(u.uid, {level: 30});
  giveMat(u.uid, 'banquet_coin', 100);
  const r = await call('POST', '/api/game/banquet/shop/buy', {sku: 'banquet_film_roll', idem_key: idem()}, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(matCount(u.uid, 'film_roll'), 1);
  assert.equal(matCount(u.uid, 'banquet_coin'), 95);
});
