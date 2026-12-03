// 差旅系统 V4（2026-12-03 主聊派单，迁移 099）：单按钮随机 40 城（V3 §三表）+ 次数池/恢复 + 券 + 活跃度 + 两段式指定。
// 冻结时钟 Date.UTC(2026,11,2) = 08:00 上海；随机用 Math.random 桩——新号权重：10 艺人城未结识 ×4、其余 ×1，总权重 70，at(k) 按此算中点。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {travelCityWeightValue} from '../game.mjs';

let nowMs = Date.UTC(2026, 11, 2);
const clock = () => nowMs;
const srv = createApp({clock});
const app = srv.listen(0);
test.after(() => srv.close());
const base = `http://127.0.0.1:${app.address().port}`;
const db = () => srv.db;
const CFG = srv.game._config;

let seq = 0;
const idem = () => 'idem-' + (++seq) + '-' + Date.now();
async function call(m, p, body, t) {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json().catch(() => ({}))};
}
let n = 0;
async function regUser() {
  n++;
  const u = 'trv' + n, e = 'trv' + n + '@x.test';
  const r = await call('POST', '/api/auth/register', {agree: true, username: u, email: e, password: 'Passw0rd1'}, null);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const p = await call('GET', '/api/game/profile', null, r.j.token);
  assert.equal(p.s, 200, JSON.stringify(p.j));
  return {tok: r.j.token, uid: r.j.user.id};
}
function unlock(uid, level = 10) {
  db().prepare('UPDATE game_profiles SET level=? WHERE user_id=?').run(level, uid);
  db().prepare('INSERT OR IGNORE INTO game_exam_passes(user_id,exam_id,passed_at,rewards_json) VALUES(?,?,?,?)').run(uid, 'ch3', nowMs, '{}');
}
const travel = tok => call('GET', '/api/game/travel', null, tok);
const go = (tok, key) => call('POST', '/api/game/travel/go', {idem_key: key || idem()}, tok);
const confirm = (tok, body) => call('POST', '/api/game/travel/confirm', {idem_key: idem(), ...body}, tok);
const origRandom = Math.random;
const stubRandom = v => { Math.random = () => v; };
const restoreRandom = () => { Math.random = origRandom; };
// cities[k] 在新号（10 艺人城未结识 ×4、其余 ×1，总权重 70）时的桩值 = 该城权重区间中点
const at = k => {
  let before = 0;
  for (let i = 0; i < k; i++) before += CFG.travel.cities[i].kind === 'meet' ? 4 : 1;
  const w = CFG.travel.cities[k].kind === 'meet' ? 4 : 1;
  return (before + w / 2) / 70;
};
const matCount = (uid, k) => db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, k)?.count || 0;

test('配置：40 城（结识 10/阅历 6/人才 6/魅力 10/钞票材料 8），权重默认全 1，结识艺人都在 roster 且档位一致', async () => {
  const cities = CFG.travel.cities;
  assert.equal(cities.length, 40);
  const byKind = k => cities.filter(c => c.kind === k).length;
  assert.equal(byKind('meet'), 10); assert.equal(byKind('exp'), 6); assert.equal(byKind('talent'), 6);
  assert.equal(byKind('charm'), 10); assert.equal(byKind('cash'), 5); assert.equal(byKind('material'), 3);
  assert.equal(new Set(cities.map(c => c.key)).size, 40, '城键不重复');
  assert.equal(Object.values(CFG.travel.weights).length, 40);
  assert.ok(Object.values(CFG.travel.weights).every(w => w === 1), '基础权重仍全 1');
  assert.equal(CFG.travel.unmetMeetWeight, 4, '未结识艺人城 ×4（用户 2026-12-03 定）');
  for (const c of cities.filter(x => x.kind === 'meet')) {
    const a = CFG.artistRoster.find(x => x.key === c.artistKey);
    assert.ok(a, 'roster 有 ' + c.artistKey);
    assert.equal(a.tier, c.tier, c.artistKey + ' 档位与 roster 一致');
  }
  assert.deepEqual(CFG.travelTicketPack, [{sku: 'travel_ticket_pack', name: '差旅券礼包', price_diamond: 100, contents: {materials: {travel_ticket: 5}}, limit: {period: 'daily', count: 2}}]);
  assert.equal(CFG.materialDefs.find(m => m.key === 'travel_ticket').icon, 'mat_travel_ticket.png');
});

test('门：第 3 章未考 → travel 锁死 + go TRAVEL_LOCKED；考过 → 池 10/10、券 0', async () => {
  const u = await regUser();
  const t0 = await travel(u.tok);
  assert.equal(t0.s, 200);
  assert.equal(t0.j.locked, true);
  assert.equal(t0.j.lock_reason, 'exam_ch3');
  assert.equal(t0.j.required_level, 10);
  assert.equal((await go(u.tok)).j.error.code, 'TRAVEL_LOCKED');
  unlock(u.uid);
  const t1 = await travel(u.tok);
  assert.equal(t1.j.locked, false);
  assert.equal(t1.j.pool.remaining, 10);
  assert.equal(t1.j.pool.max, 10);
  assert.equal(t1.j.pool.next_recover_at, null);
  assert.equal(t1.j.pool.max_source, 'base');
  assert.equal(t1.j.tickets, 0);
  assert.equal(t1.j.cities.length, 40);
});

test('结识：京城 1 次即得洛雨霏（1 档魅力 0）；再抽变奖励城 +6 阅历', async () => {
  const u = await regUser(); unlock(u.uid);
  try {
    stubRandom(at(0)); // 京城
    const g1 = await go(u.tok);
    assert.equal(g1.s, 200, JSON.stringify(g1.j));
    assert.equal(g1.j.city.key, 'jingcheng');
    assert.equal(g1.j.reward.kind, 'meet');
    assert.equal(g1.j.reward.obtained, true);
    assert.equal(g1.j.reward.artist.artist_key, 'luoyufei');
    assert.equal(g1.j.reward.artist.tier, 1);
    assert.equal(g1.j.reward.artist.charm, 0);
    assert.equal(g1.j.pool.remaining, 9);
    assert.equal(g1.j.source, 'pool');
    assert.equal(g1.j.activity_gained, 5);
    assert.equal(g1.j.activity.travel_today, 5);
    const row = db().prepare('SELECT * FROM game_artists WHERE user_id=? AND artist_key=?').get(u.uid, 'luoyufei');
    assert.ok(row); assert.equal(row.tier, 1); assert.equal(row.charm, 0); assert.equal(row.obtained_via, 'travel');
    // 京城已得后权重 4→1、总权重 70→67：原桩值 2/70 落到鹿城去了，重桩到京城新区间 [0, 1/67) 内
    stubRandom(0.005);
    const g2 = await go(u.tok);
    assert.equal(g2.j.city.key, 'jingcheng');
    assert.equal(g2.j.reward.kind, 'exp');
    assert.equal(g2.j.reward.exp, 6);
    assert.equal(g2.j.reward.from, 'meet_obtained');
  } finally { restoreRandom(); }
});

test('结识：鹿城 5 次才得周聿深（2 档魅力 100），前 4 次只 +进度', async () => {
  const u = await regUser(); unlock(u.uid);
  try {
    stubRandom(at(1)); // 鹿城
    for (let i = 1; i <= 4; i++) {
      const g = await go(u.tok);
      assert.equal(g.j.reward.kind, 'meet');
      assert.equal(g.j.reward.obtained, false);
      assert.equal(g.j.reward.progress, i);
      assert.equal(g.j.reward.required, 5);
    }
    const g5 = await go(u.tok);
    assert.equal(g5.j.reward.obtained, true);
    assert.equal(g5.j.reward.artist.artist_key, 'zhouyushen');
    assert.equal(g5.j.reward.artist.tier, 2);
    assert.equal(g5.j.reward.artist.charm, 100);
  } finally { restoreRandom(); }
});

test('奖励城：蓉城 +20 阅历、汇城 +5000 钞票、林城升星碎片 ×2', async () => {
  const u = await regUser(); unlock(u.uid);
  const exp0 = db().prepare('SELECT exp FROM game_profiles WHERE user_id=?').get(u.uid).exp;
  const cash0 = db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash;
  try {
    stubRandom(at(10)); // 蓉城
    const g1 = await go(u.tok);
    assert.equal(g1.j.city.key, 'rongcheng_cd');
    assert.deepEqual(g1.j.reward, {kind: 'exp', exp: 20});
    assert.equal(db().prepare('SELECT exp FROM game_profiles WHERE user_id=?').get(u.uid).exp, exp0 + 20);
    stubRandom(at(32)); // 汇城
    const g2 = await go(u.tok);
    assert.equal(g2.j.city.key, 'huicheng');
    assert.deepEqual(g2.j.reward, {kind: 'cash', cash: 5000});
    assert.equal(db().prepare('SELECT cash FROM game_profiles WHERE user_id=?').get(u.uid).cash, cash0 + 5000);
    stubRandom(at(37)); // 林城
    const g3 = await go(u.tok);
    assert.equal(g3.j.city.key, 'lincheng');
    assert.deepEqual(g3.j.reward, {kind: 'material', material: 'starup_fragment', material_count: 2});
    assert.equal(matCount(u.uid, 'starup_fragment'), 2);
  } finally { restoreRandom(); }
});

test('魅力城两段式：羊城先 needs_pick，指定未拥有 → ARTIST_NOT_OWNED，指定安琪 → +20 魅力；重确 → TRIP_ALREADY_CONFIRMED；go 幂等回原 trip', async () => {
  const u = await regUser(); unlock(u.uid);
  const charm0 = db().prepare('SELECT charm FROM game_artists WHERE user_id=? AND artist_key=?').get(u.uid, 'anqi').charm;
  const key = idem();
  let tripId;
  try {
    stubRandom(at(22)); // 羊城
    const g = await go(u.tok, key);
    assert.equal(g.s, 200, JSON.stringify(g.j));
    assert.equal(g.j.city.key, 'yangcheng');
    assert.equal(g.j.reward.kind, 'charm');
    assert.equal(g.j.reward.needs_pick, true);
    tripId = g.j.reward.trip_id;
    assert.ok(tripId);
    assert.equal(g.j.pool.remaining, 9, '抽城即扣次数');
    const pend = db().prepare("SELECT * FROM game_travel_pending WHERE trip_id=?").get(tripId);
    assert.equal(pend.status, 'pending');
    assert.equal((await confirm(u.tok, {trip_id: tripId})).j.error.code, 'BAD_PARAM');
    assert.equal((await confirm(u.tok, {trip_id: tripId, artist_key: 'muxinglan'})).j.error.code, 'ARTIST_NOT_OWNED');
    const c = await confirm(u.tok, {trip_id: tripId, artist_key: 'anqi'});
    assert.equal(c.s, 200, JSON.stringify(c.j));
    assert.equal(c.j.reward.kind, 'charm');
    assert.equal(c.j.reward.charm_gained, 20);
    assert.equal(c.j.reward.charm, charm0 + 20);
    assert.equal((await confirm(u.tok, {trip_id: tripId, artist_key: 'anqi'})).j.error.code, 'TRIP_ALREADY_CONFIRMED');
    assert.equal(db().prepare("SELECT status FROM game_travel_pending WHERE trip_id=?").get(tripId).status, 'confirmed');
    // go 幂等：同 idem_key 回原响应（同 trip_id，不重抽不重扣）
    const g2 = await go(u.tok, key);
    assert.equal(g2.j.idempotent, true);
    assert.equal(g2.j.reward.trip_id, tripId);
    assert.equal(g2.j.pool.remaining, 9);
  } finally { restoreRandom(); }
});

test('人才城两段式：汴京指定林小满 → 临时能力值 1000–3000、24 小时过期；abilityOf 含临时加成', async () => {
  const u = await regUser(); unlock(u.uid);
  let tripId;
  try {
    stubRandom(at(16)); // 汴京
    const g = await go(u.tok);
    assert.equal(g.j.city.key, 'bianjing');
    assert.equal(g.j.reward.needs_pick, true);
    tripId = g.j.reward.trip_id;
    assert.equal((await confirm(u.tok, {trip_id: tripId, staff_key: 'nonexistent'})).j.error.code, 'STAFF_NOT_OWNED');
    const c = await confirm(u.tok, {trip_id: tripId, staff_key: 'linxiaoman'});
    assert.equal(c.s, 200, JSON.stringify(c.j));
    assert.equal(c.j.reward.kind, 'talent');
    assert.ok(c.j.reward.ability_gained >= 1000 && c.j.reward.ability_gained <= 3000, '在汴京范围内');
    assert.equal(c.j.reward.ability_expires_at, nowMs + 24 * 3600 * 1000);
    const row = db().prepare('SELECT temp_ability, temp_ability_expires_at FROM game_staff WHERE user_id=? AND staff_key=?').get(u.uid, 'linxiaoman');
    assert.equal(row.temp_ability, c.j.reward.ability_gained);
    assert.equal(row.temp_ability_expires_at, nowMs + 24 * 3600 * 1000);
  } finally { restoreRandom(); }
});

test('次数池：10 次用完 → TRAVEL_NO_TURNS；买券礼包（100 钻 5 张、日限 2）后池空自动用券', async () => {
  const u = await regUser(); unlock(u.uid);
  try {
    stubRandom(at(0)); // 京城（已得 → +6 阅历，不干扰）
    await go(u.tok); // 先得一次，池 9
    for (let i = 0; i < 9; i++) await go(u.tok);
    assert.equal((await travel(u.tok)).j.pool.remaining, 0);
    assert.equal((await go(u.tok)).j.error.code, 'TRAVEL_NO_ATTEMPTS');
    db().prepare('UPDATE game_profiles SET diamond=1000 WHERE user_id=?').run(u.uid);
    const b1 = await call('POST', '/api/game/store/buy', {sku: 'travel_ticket_pack', idem_key: idem()}, u.tok);
    assert.equal(b1.s, 200, JSON.stringify(b1.j));
    assert.equal(b1.j.purchases.travel_ticket_pack.count, 1);
    assert.equal(matCount(u.uid, 'travel_ticket'), 5);
    assert.equal(db().prepare('SELECT diamond FROM game_profiles WHERE user_id=?').get(u.uid).diamond, 900);
    const b2 = await call('POST', '/api/game/store/buy', {sku: 'travel_ticket_pack', idem_key: idem()}, u.tok);
    assert.equal(b2.j.purchases.travel_ticket_pack.count, 2);
    assert.equal((await call('POST', '/api/game/store/buy', {sku: 'travel_ticket_pack', idem_key: idem()}, u.tok)).j.error.code, 'LIMIT_REACHED');
    const g = await go(u.tok);
    assert.equal(g.s, 200, JSON.stringify(g.j));
    assert.equal(g.j.source, 'ticket');
    assert.equal(g.j.pool.remaining, 0);
    assert.equal(g.j.tickets, 9);
  } finally { restoreRandom(); }
});

test('恢复：池 9 + 30 分钟前 → 补满 10；池 5 + 65 分钟前 → +2 且计时只进 60 分钟；满池 next_recover_at 为 null', async () => {
  const u = await regUser(); unlock(u.uid);
  await travel(u.tok); // 建池（满 10）
  db().prepare('UPDATE game_travel_state SET pool_remaining=9, last_recover_at=? WHERE user_id=?').run(nowMs - 30 * 60 * 1000, u.uid);
  let t = await travel(u.tok);
  assert.equal(t.j.pool.remaining, 10);
  assert.equal(t.j.pool.next_recover_at, null);
  db().prepare('UPDATE game_travel_state SET pool_remaining=5, last_recover_at=? WHERE user_id=?').run(nowMs - 65 * 60 * 1000, u.uid);
  t = await travel(u.tok);
  assert.equal(t.j.pool.remaining, 7);
  assert.equal(t.j.pool.next_recover_at, nowMs - 65 * 60 * 1000 + 60 * 60 * 1000 + 30 * 60 * 1000);
});

test('上限/恢复取最高最快：月卡 60/20 分钟、年卡 90/15 分钟、双卡 120；身份 20 级 30；身份 40 级恢复 25 分钟', async () => {
  const mk = async (level, monthly, yearly) => {
    const u = await regUser(); unlock(u.uid, level);
    db().prepare('UPDATE game_profiles SET monthly_expires_at=?, yearly_expires_at=? WHERE user_id=?')
      .run(monthly ? nowMs + 30 * 86400 * 1000 : null, yearly ? nowMs + 365 * 86400 * 1000 : null, u.uid);
    return (await travel(u.tok)).j.pool;
  };
  assert.deepEqual([(await mk(10, true, false)).max, (await mk(10, true, false)).interval_ms], [60, 20 * 60 * 1000]);
  assert.deepEqual([(await mk(10, false, true)).max, (await mk(10, false, true)).interval_ms], [90, 15 * 60 * 1000]);
  assert.deepEqual([(await mk(10, true, true)).max, (await mk(10, true, true)).interval_ms], [120, 15 * 60 * 1000]);
  assert.equal((await mk(20, false, false)).max, 30);
  assert.equal((await mk(40, false, false)).interval_ms, 25 * 60 * 1000);
  assert.equal((await mk(40, true, false)).interval_ms, 20 * 60 * 1000, '月卡比身份 40 级更快');
});

test('活跃度：每次 +5，每天差旅贡献封顶 +30（第 7 次不再加）', async () => {
  const u = await regUser(); unlock(u.uid);
  try {
    stubRandom(at(0));
    for (let i = 0; i < 6; i++) await go(u.tok);
    let t = await travel(u.tok);
    assert.equal(t.j.activity.travel_today, 30);
    assert.equal(t.j.activity.points_today, 30);
    await go(u.tok);
    t = await travel(u.tok);
    assert.equal(t.j.activity.travel_today, 30);
    assert.equal(t.j.activity.points_today, 30);
  } finally { restoreRandom(); }
});

test('会馆任务：差旅 1 次推进 guild_travel（已放回池子），可领会馆币 20 + 贡献 10', async () => {
  const u = await regUser(); unlock(u.uid);
  db().prepare('UPDATE game_profiles SET diamond=500 WHERE user_id=?').run(u.uid);
  const g = await call('POST', '/api/game/guild/create', {name: '差旅会', motto: 'm', type: 'public', idem_key: idem()}, u.tok);
  assert.equal(g.s, 200, JSON.stringify(g.j));
  const gid = g.j.guild.id;
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(nowMs));
  db().prepare('INSERT OR IGNORE INTO game_guild_tasks(user_id,guild_id,day_key,task_key,progress,target,status) VALUES(?,?,?,?,?,?,?)').run(u.uid, gid, today, 'guild_travel', 0, 1, 'todo');
  try {
    stubRandom(at(0));
    const r = await go(u.tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    const row = db().prepare('SELECT * FROM game_guild_tasks WHERE user_id=? AND guild_id=? AND day_key=? AND task_key=?').get(u.uid, gid, today, 'guild_travel');
    assert.equal(row.progress, 1);
    assert.equal(row.status, 'claimable');
    const c = await call('POST', '/api/game/guild/task/claim', {task_key: 'guild_travel', idem_key: idem()}, u.tok);
    assert.equal(c.s, 200, JSON.stringify(c.j));
    // 奖励 = 任务奖会馆币 20 + 贡献 10 经 grantContribution 1:1 再得 10 会馆币，共 30（会馆既有口径，见 guildTaskClaim 注释）
    assert.equal(matCount(u.uid, 'club_coin'), 30);
    assert.equal(db().prepare('SELECT contribution FROM game_guild_members WHERE user_id=? AND guild_id=?').get(u.uid, gid).contribution, 10);
  } finally { restoreRandom(); }
});

test('权重可配：京城基础权重 40 时未结识 ×4 = 160，总权重 226；随机 0.1 落京城、0.9668 落汇城', async () => {
  const u = await regUser(); unlock(u.uid);
  const saved = CFG.travel.weights.jingcheng;
  try {
    CFG.travel.weights.jingcheng = 40;
    // 新号总权重 160 + 9×4 + 30 = 226；汇城区间 [218,219)/226，中点 218.5/226
    stubRandom(0.1);
    assert.equal((await go(u.tok)).j.city.key, 'jingcheng');
    const u2 = await regUser(); unlock(u2.uid);
    stubRandom(218.5 / 226);
    assert.equal((await go(u2.tok)).j.city.key, 'huicheng');
  } finally {
    CFG.travel.weights.jingcheng = saved;
    restoreRandom();
  }
});

test('弃抽：羊城 pending 可 discard，只删行不退次数；再 confirm → TRIP_NOT_FOUND', async () => {
  const u = await regUser(); unlock(u.uid);
  try {
    stubRandom(at(22)); // 羊城
    const g = await go(u.tok);
    const tripId = g.j.reward.trip_id;
    assert.equal(g.j.pool.remaining, 9);
    const d = await call('POST', '/api/game/travel/discard', {trip_id: tripId, idem_key: idem()}, u.tok);
    assert.equal(d.s, 200, JSON.stringify(d.j));
    assert.equal(d.j.discarded, true);
    assert.equal(db().prepare('SELECT COUNT(*) AS n FROM game_travel_pending WHERE trip_id=?').get(tripId).n, 0);
    assert.equal((await travel(u.tok)).j.pool.remaining, 9, '弃抽不退次数');
    assert.equal((await confirm(u.tok, {trip_id: tripId, artist_key: 'anqi'})).j.error.code, 'TRIP_NOT_FOUND');
  } finally { restoreRandom(); }
});

test('store() 含差旅券礼包；背包定表 52 项含差旅券', async () => {
  const u = await regUser();
  const s = await call('GET', '/api/game/store', null, u.tok);
  assert.equal(s.s, 200);
  assert.equal(s.j.travel_ticket_pack.length, 1);
  assert.equal(s.j.travel_ticket_pack[0].sku, 'travel_ticket_pack');
  const bp = await call('GET', '/api/game/backpack', null, u.tok);
  assert.equal(bp.j.materials.length, 52, '定表 52 项（50 项 + 阅历卡 2 种 V3 §15）');
  assert.ok(bp.j.materials.some(m => m.key === 'travel_ticket'));
});

test('GET travel 的 cities 带进度/已得：京城得后 obtained=true、其余 progress=0', async () => {
  const u = await regUser(); unlock(u.uid);
  try {
    stubRandom(at(0));
    await go(u.tok);
    const t = await travel(u.tok);
    const jc = t.j.cities.find(c => c.key === 'jingcheng');
    assert.equal(jc.obtained, true);
    assert.equal(jc.progress, 1);
    assert.equal(jc.visits_required, 1);
    const lc = t.j.cities.find(c => c.key === 'lucheng');
    assert.equal(lc.obtained, false);
    assert.equal(lc.progress, 0);
    assert.equal(lc.visits_required, 5);
  } finally { restoreRandom(); }
});

// 权重动态（用户 2026-12-03 定：未结识艺人城 ×4，其余 ×1）
test('权重动态：新号 10 艺人城 ×4、30 奖励城 ×1；结识/已拥有后该城降回 ×1', async () => {
  const u = await regUser(); unlock(u.uid);
  const t0 = await travel(u.tok);
  assert.ok(t0.j.cities.filter(c => c.kind === 'meet').every(c => c.weight === 4), '新号 10 艺人城全 ×4');
  assert.ok(t0.j.cities.filter(c => c.kind !== 'meet').every(c => c.weight === 1), '30 奖励城全 ×1');
  assert.equal(t0.j.cities.reduce((a, c) => a + c.weight, 0), 70, '总权重 70');
  // 结识进度满 1 城 → 该城 ×1；经他路已拥有艺人 → 该城 ×1
  db().prepare('INSERT INTO game_travel_progress(user_id,city_key,progress) VALUES(?,?,?)').run(u.uid, 'jingcheng', 1);
  db().prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)').run(u.uid, 'zhouyushen', 2, 100, 'travel', nowMs);
  const t1 = await travel(u.tok);
  const w = k => t1.j.cities.find(c => c.key === k).weight;
  assert.equal(w('jingcheng'), 1, '进度满的京城 ×1');
  assert.equal(w('lucheng'), 1, '已拥有周聿深的鹿城 ×1');
  assert.equal(w('pengcheng'), 4, '其余艺人城仍 ×4');
  assert.equal(w('rongcheng_cd'), 1, '奖励城仍 ×1');
  assert.equal(t1.j.cities.reduce((a, c) => a + c.weight, 0), 64, '总权重 70−3−3 = 64');
});

test('抽取用动态权重：边界桩值落城正确（京城 [0,4)、鹿城 [4,8)、星都 [66,67)）', async () => {
  const u = await regUser(); unlock(u.uid);
  try {
    stubRandom(3.99 / 70);
    assert.equal((await go(u.tok)).j.city.key, 'jingcheng');
    // 京城已得，总权重 70→67；桩值 4/70 仍落鹿城 [1,5)/67
    stubRandom(4 / 70);
    assert.equal((await go(u.tok)).j.city.key, 'lucheng');
    // 鹿城进度 1/5 仍 ×4；星都区间 [66,67)/67，中点 66.5/67
    stubRandom(66.5 / 67);
    assert.equal((await go(u.tok)).j.city.key, 'xingdu');
  } finally { restoreRandom(); }
});

test('集齐 10 艺人期望约 706 次（蒙特卡洛，定种 500 次；派单 388 次是恒定命中率的误算，见配置注释）', async () => {
  // 定种 mulberry32，可复现；用导出的真实权重函数 + 真实城表模拟全过程（结识进度按 visits，集齐 = 10 城全 obtained）
  const mulberry32 = seed => {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const cities = CFG.travel.cities;
  const meet = cities.filter(c => c.kind === 'meet');
  const TRIALS = 500;
  let total = 0;
  for (let t = 0; t < TRIALS; t++) {
    const rand = mulberry32(12345 + t);
    const progress = new Map(meet.map(c => [c.key, 0]));
    const obtained = new Set();
    let draws = 0;
    while (obtained.size < 10) {
      let tot = 0;
      const ws = cities.map(c => { const w = travelCityWeightValue(c, obtained.has(c.key)); tot += w; return w; });
      let r = rand() * tot, pick = cities[cities.length - 1];
      for (let i = 0; i < cities.length; i++) { r -= ws[i]; if (r < 0) { pick = cities[i]; break; } }
      draws++;
      if (pick.kind === 'meet' && !obtained.has(pick.key)) {
        const p = progress.get(pick.key) + 1;
        progress.set(pick.key, p);
        if (p >= pick.visits) obtained.add(pick.key);
      }
    }
    total += draws;
  }
  const mean = total / TRIALS;
  assert.ok(mean > 660 && mean < 760, '集齐均值约 706，实测 ' + mean.toFixed(1));
});
