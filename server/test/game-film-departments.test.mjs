// 影视推广部门 2.4（V3 §9/§2.2）：4 部门各 1–10 级；宣传→小成本、公关→中成本、美工→大制作各 +5%/级，剪辑→全部 +2%/级；
// 升 1 级 = 当前级 × 10,000 钞票 + 当前级 × 10 钻石（升满累计 550,000 + 550）；拍戏收入 × (1 + 部门加成)。
// 注意：部门默认 1 级，新号拍戏已吃 +7%（对应部门 5% + 剪辑 2%），拍戏收入基线随之变。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-film-departments.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

const DAY = 86400000;
let nowMs = Date.UTC(2026, 11, 2);
const clock = () => nowMs;
let srv, base, seq = 0;
const idem = () => 'idem-' + (++seq) + '-' + nowMs;
test.before(async () => { srv = createApp({adminUsername: 'ops_usr', adminPassword: 'OpsUsrPass1', clock}); await new Promise(r => srv.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => srv.close());
const call = async (m, p, body, t) => { const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(t ? {Authorization: 'Bearer ' + t} : {})}, body: body ? JSON.stringify(body) : undefined}); return {s: r.status, j: await r.json()}; };
const regUser = async (n) => { const reg = await call('POST', '/api/auth/register', {agree: true, username: 'dept_user' + n, email: 'dept' + n + '@x.test', password: 'Passw0rd123'}); assert.equal(reg.s, 200, JSON.stringify(reg.j)); await call('GET', '/api/game/profile', null, reg.j.token); return {tok: reg.j.token, uid: reg.j.user.id}; };
const db = () => srv.db;
const fund = (uid, cash, diamond) => db().prepare('UPDATE game_profiles SET cash=?, diamond=? WHERE user_id=?').run(cash, diamond, uid);
const roll = (uid, n) => db().prepare("INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=count+excluded.count").run(uid, 'film_roll', n);

test('配置：4 部门映射 + 费率 + 费用表', () => {
  const d = CFG.filmDepartments;
  assert.equal(d.maxLevel, 10);
  assert.equal(d.costCashPerLevel, 10000);
  assert.equal(d.costDiamondPerLevel, 10);
  assert.deepEqual(Object.keys(d.departments).sort(), ['art', 'editing', 'pr', 'publicity']);
  assert.equal(d.departments.publicity.script, 'small');
  assert.equal(d.departments.pr.script, 'medium');
  assert.equal(d.departments.art.script, 'big');
  assert.equal(d.departments.editing.script, null);
  assert.equal(d.departments.publicity.rate, 0.05);
  assert.equal(d.departments.editing.rate, 0.02);
  // 升满累计：现金 Σ L×10,000（L=1..9）= 45×10,000 = 450,000？不：升到 10 级要升 9 次，费用按升前等级 1..9
  let cash = 0, dia = 0;
  for (let l = 1; l < 10; l++) { cash += l * 10000; dia += l * 10; }
  assert.equal(cash, 450000, '升满累计现金 450,000（9 次：1+…+9=45）');
  assert.equal(dia, 450, '升满累计钻石 450');
});

test('查询：新号 4 部门全 1 级，script_bonus 全 +7%', async () => {
  const u = await regUser(1);
  const r = await call('GET', '/api/game/film/departments', null, u.tok);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.departments.length, 4);
  const byKey = Object.fromEntries(r.j.departments.map(d => [d.dept_key, d]));
  assert.equal(byKey.publicity.level, 1);
  assert.equal(byKey.publicity.bonus_pct, 5);
  assert.equal(byKey.publicity.script_key, 'small');
  assert.equal(byKey.publicity.script_name, '小成本');
  assert.deepEqual(byKey.publicity.upgrade_cost_next, {cash: 10000, diamond: 10});
  assert.equal(byKey.editing.bonus_pct, 2);
  assert.equal(byKey.editing.script_key, null);
  assert.equal(byKey.editing.script_name, '全部类型');
  assert.deepEqual(r.j.script_bonus, {small: 7, medium: 7, big: 7}, '新号每种剧本都 +7%');
});

test('升级：Lv.1→2 扣 10,000 钞票 + 10 钻石；重放幂等；剪辑 Lv.2 = +4%', async () => {
  const u = await regUser(2);
  fund(u.uid, 1000000, 1000);
  const k = idem();
  const r1 = await call('POST', '/api/game/film/departments/promote', {dept_key: 'publicity', idem_key: k}, u.tok);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  assert.equal(r1.j.level, 2);
  assert.equal(r1.j.bonus_pct, 10);
  assert.equal(r1.j.cash, 990000);
  assert.equal(r1.j.diamond, 990);
  assert.deepEqual(r1.j.upgrade_cost_next, {cash: 20000, diamond: 20});
  const r1r = await call('POST', '/api/game/film/departments/promote', {dept_key: 'publicity', idem_key: k}, u.tok);
  assert.equal(r1r.j.level, 2, '重放返回同一等级');
  assert.equal(r1r.j.cash, 990000, '重放不重复扣费');
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason='film_dept_promote'").get(u.uid).n, 1);
  const r2 = await call('POST', '/api/game/film/departments/promote', {dept_key: 'editing', idem_key: idem()}, u.tok);
  assert.equal(r2.j.level, 2);
  assert.equal(r2.j.bonus_pct, 4);
  const rd = await call('GET', '/api/game/film/departments', null, u.tok);
  assert.deepEqual(rd.j.script_bonus, {small: 14, medium: 9, big: 9}, '宣传 2 级 + 剪辑 2 级：小成本 10+4=14%，其余 5+4=9%');
});

test('错码：BAD_DEPT / CASH_SHORT / INSUFFICIENT_DIAMOND / DEPT_MAX', async () => {
  const u = await regUser(3);
  assert.equal((await call('POST', '/api/game/film/departments/promote', {dept_key: 'nope', idem_key: idem()}, u.tok)).j.error.code, 'BAD_DEPT');
  fund(u.uid, 0, 1000);
  assert.equal((await call('POST', '/api/game/film/departments/promote', {dept_key: 'pr', idem_key: idem()}, u.tok)).j.error.code, 'CASH_SHORT');
  fund(u.uid, 1000000, 0);
  assert.equal((await call('POST', '/api/game/film/departments/promote', {dept_key: 'pr', idem_key: idem()}, u.tok)).j.error.code, 'INSUFFICIENT_DIAMOND');
  db().prepare('INSERT INTO game_film_departments(user_id,dept_key,level) VALUES(?,?,10)').run(u.uid, 'art');
  fund(u.uid, 1000000, 1000);
  assert.equal((await call('POST', '/api/game/film/departments/promote', {dept_key: 'art', idem_key: idem()}, u.tok)).j.error.code, 'DEPT_MAX');
  const rd = await call('GET', '/api/game/film/departments', null, u.tok);
  const art = rd.j.departments.find(d => d.dept_key === 'art');
  assert.equal(art.level, 10);
  assert.equal(art.bonus_pct, 50);
  assert.equal(art.upgrade_cost_next, null, '满级无下一级费用');
  assert.equal(rd.j.script_bonus.big, 52, '美工 10 级 + 剪辑 1 级：大制作 50+2=52%');
});

test('拍戏收入：默认 +7%，升宣传后小成本 +12%，大制作 +7% 不变', async () => {
  const u = await regUser(4);
  // 安琪是唯一艺人（无配角），魅力置 300 = 2 星、1 档：300×1×2×1.0×10 = 6,000
  db().prepare('UPDATE game_artists SET charm=? WHERE user_id=? AND artist_key=?').run(300, u.uid, 'anqi');
  roll(u.uid, 3);
  const s1 = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', idem_key: idem()}, u.tok);
  assert.equal(s1.s, 200, JSON.stringify(s1.j));
  assert.equal(s1.j.work.income, 6420, '6,000 × 1.07');
  assert.equal(s1.j.dept_bonus_pct, 7);
  assert.deepEqual(s1.j.work.supporting, []);
  fund(u.uid, 1000000, 1000);
  const p = await call('POST', '/api/game/film/departments/promote', {dept_key: 'publicity', idem_key: idem()}, u.tok);
  assert.equal(p.j.level, 2);
  // 第二部：魅力 330 仍 2 星，基础 330×1×2×10 = 6,600，小成本 +12%（宣传 10% + 剪辑 2%）→ 7,392
  const s2 = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', idem_key: idem()}, u.tok);
  assert.equal(s2.j.work.income, 7392, '6,600 × 1.12');
  assert.equal(s2.j.dept_bonus_pct, 12);
  // 第三部大制作：魅力 360 仍 2 星，基础 360×1×2×2.0×10 = 14,400，美工 1 级 5% + 剪辑 1 级 2% = +7% → 15,408
  const s3 = await call('POST', '/api/game/film/shoot', {artist_key: 'anqi', script_key: 'big', idem_key: idem()}, u.tok);
  assert.equal(s3.j.work.income, 15408, '14,400 × 1.07');
  assert.equal(s3.j.dept_bonus_pct, 7);
  const w = db().prepare('SELECT income FROM game_works WHERE user_id=? ORDER BY id ASC LIMIT 1').get(u.uid);
  assert.equal(w.income, 6420, '作品表存的是加成后收入');
});
