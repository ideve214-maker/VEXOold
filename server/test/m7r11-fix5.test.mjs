// 第三轮修复（fix5）服务端测试：
// 任务 1：取名/简介去标识（名字库 + 查库查重 + 简介不再写「官方内部账号」）、头像 10 种 CC0 风格 + 10 背景色；
// 任务 2：AI 关注（快速通道，不调 AI；官方账号优先；每天上限；去重）；
// 任务 3：管理端用户列表按类型过滤 kind=all/ai/human。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {openDb} from '../db.mjs';
import {NAME_POOL, NAME_A, NAME_B, uniqueDisplayName, assertDisplayNameAvailable, personaBio} from '../ai-personas-names.mjs';
import {AVATAR_STYLES, AVATAR_BG, DEFAULT_AVATAR_STYLES, isAvatarStyle, avatarSvg} from '../ai-personas-avatar.mjs';

// 确定性随机数（mulberry32），测试不依赖 Math.random。
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function memProfiles() {
  // openDb 跑全部迁移，profiles 表（带 updated_at NOT NULL）已存在；只清数据。
  const db = openDb(':memory:');
  db.exec('DELETE FROM profiles');
  return db;
}
const T0 = Date.parse('2026-11-21T12:00:00+08:00');
const insProfile = (db, id, name) => {
  // profiles.user_id 外键引用 users(id)，先补一行用户。
  db.prepare('INSERT OR IGNORE INTO users(id,username,email,password_hash,role,status,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, 'u' + id, 'u' + id + '@x.test', 'x', 'user', 'active', T0);
  db.prepare('INSERT INTO profiles(user_id, display_name, updated_at) VALUES(?,?,?)').run(id, name, T0);
};
const BANNED = ['老王', '学姐', '观察员', '阿杰', '小林', '小陈', '大叔', '小周'];

// ---------- 任务 1 ----------
test('fix5-1：名字库本身干净——无重复、每个 1–20 字、不含老词（老王/学姐/观察员…）', () => {
  assert.equal(new Set(NAME_POOL).size, NAME_POOL.length, '名字库里有重复');
  assert.ok(NAME_POOL.length > 200, '名字库太小：' + NAME_POOL.length);
  for (const n of NAME_POOL) {
    const len = [...n].length;
    assert.ok(len >= 1 && len <= 20, `名字长度不对：${n}（${len}）`);
    for (const b of BANNED) assert.ok(!n.includes(b), `名字里还有老词 ${b}：${n}`);
  }
});

test('fix5-2：固定种子随机数循环 300 次 uniqueDisplayName、每次写进 profiles，300 个全不相同', () => {
  const db = memProfiles();
  const random = seeded(20261129);
  const got = [];
  for (let i = 0; i < 300; i++) {
    const n = uniqueDisplayName(db, {random});
    assert.ok(!got.includes(n), '撞名：' + n);
    got.push(n);
    insProfile(db, 10000 + i, n);
  }
  assert.equal(new Set(got).size, 300);
});

test('fix5-3：先塞 50 个名字再生成 100 个，返回的都不在库里', () => {
  const db = memProfiles();
  const random = seeded(7);
  const taken = new Set();
  for (let i = 0; i < 50; i++) {
    const n = NAME_POOL[i];
    taken.add(n);
    insProfile(db, 20000 + i, n);
  }
  for (let i = 0; i < 100; i++) {
    const n = uniqueDisplayName(db, {random});
    assert.ok(!taken.has(n), '生成了已占用的名字：' + n);
    taken.add(n);
    insProfile(db, 30000 + i, n);
  }
});

test('fix5-4：小 pool（只有 A/B 且库里已有 A、B）+ 组合名全部占满时，后缀兜底返回 A2 或 B2', () => {
  const db = memProfiles();
  let id = 40000;
  insProfile(db, id++, 'A');
  insProfile(db, id++, 'B');
  // 名字库耗尽：NAME_A×NAME_B 的 1560 种组合也全部占满，才会走到数字后缀兜底。
  for (const a of NAME_A) for (const b of NAME_B) {
    insProfile(db, id++, (a + b).slice(0, 20));
  }
  const n = uniqueDisplayName(db, {random: seeded(3), pool: ['A', 'B']});
  assert.ok(n === 'A2' || n === 'B2', '后缀兜底不对：' + n);
});

test('fix5-5：assertDisplayNameAvailable——已占用抛 400 DISPLAY_NAME_TAKEN，空闲不抛，改回自己原名不抛', () => {
  const db = memProfiles();
  insProfile(db, 1, '雾岛阿月');
  insProfile(db, 2, '星野阿星');
  assert.throws(() => assertDisplayNameAvailable(db, '雾岛阿月'),
    e => e.s === 400 && e.code === 'DISPLAY_NAME_TAKEN');
  assert.doesNotThrow(() => assertDisplayNameAvailable(db, '没人用的名字'));
  assert.doesNotThrow(() => assertDisplayNameAvailable(db, '雾岛阿月', 1));
  assert.throws(() => assertDisplayNameAvailable(db, '雾岛阿月', 2),
    e => e.s === 400 && e.code === 'DISPLAY_NAME_TAKEN');
});

test('fix5-6：几组兴趣各生成 20 条简介，没有任何一条含“官方内部账号”或“AI”，长度都不超过 80 字', () => {
  for (const interests of [['新闻', '体育'], ['科技'], ['时政', '经济', '娱乐'], []]) {
    for (let i = 0; i < 20; i++) {
      const bio = personaBio(interests, seeded(100 + i));
      assert.ok(!bio.includes('官方内部账号'), '简介还暴露身份：' + bio);
      assert.ok(!/ai/i.test(bio), '简介含 AI：' + bio);
      assert.ok([...bio].length <= 80, '简介超 80 字：' + bio);
      assert.ok([...bio].length > 0, '简介为空');
    }
  }
});

test('fix5-7：头像风格表 key 全在 CC0 清单里；isAvatarStyle 对不存在的 key 返回 false；背景色至少 8 个且全是合法 hex；10 种风格都能出 SVG', async () => {
  const CC0 = new Set(['notionists', 'lorelei', 'notionistsNeutral', 'loreleiNeutral', 'openPeeps', 'pixelArt', 'pixelArtNeutral', 'rings', 'shapes', 'identicon']);
  assert.equal(AVATAR_STYLES.length, 10);
  for (const s of AVATAR_STYLES) {
    assert.ok(CC0.has(s.key), '风格不在 CC0 清单里：' + s.key);
    assert.equal(s.license, 'CC0 1.0');
  }
  assert.deepEqual([...DEFAULT_AVATAR_STYLES], ['notionists', 'lorelei']);
  assert.equal(isAvatarStyle('notionists'), true);
  assert.equal(isAvatarStyle('glass'), false);
  assert.equal(isAvatarStyle('thumbs'), false);
  assert.equal(isAvatarStyle('不存在'), false);
  assert.ok(AVATAR_BG.length >= 8, '背景色太少：' + AVATAR_BG.length);
  for (const c of AVATAR_BG) assert.match(c, /^[0-9a-fA-F]{6}$/, '背景色不是合法 hex：' + c);
  for (const s of AVATAR_STYLES) {
    const svg = await avatarSvg(s.key, 'fix5-test-seed', {size: 64});
    assert.ok(svg.includes('<svg'), s.key + ' 生成不了 SVG');
  }
});

// ---------- 任务 2 / 3：整站启动 ----------
let seq = 0;
let T = Date.parse('2026-11-21T12:00:00+08:00');
const clock = () => T;
function boot() {
  return createApp({clock, adminUsername: 'fix5_ops', adminPassword: 'Fix5Pass1',
    aiEnv: {AI_API_KEY: 'zhipu-env-key-NOT-REAL-5678'},
    aiFetch: async () => { throw new Error('offline'); },
    adminAiOpts: {fetchImpl: async () => { throw new Error('offline'); }},
    importAuto: false, scheduleAuto: false});
}
async function listen(srv) {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const call = async (m, p, body, tok) => {
    const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
    let j = null; try { j = await r.json(); } catch {}
    return {s: r.status, j};
  };
  const adminTok = (await call('POST', '/api/admin/auth/login', {username: 'fix5_ops', password: 'Fix5Pass1'}, null)).j.token;
  const acc = async (n) => {
    const u = n + (++seq);
    const r = await call('POST', '/api/auth/register', {agree: true, username: u, email: u + '@x.test', password: 'Passw0rd123'});
    assert.equal(r.s, 200, JSON.stringify(r.j));
    return {tok: r.j.token, id: r.j.user.id, u};
  };
  const close = () => new Promise(r => { srv.close(r); srv.closeAllConnections?.(); });
  return {srv, base, call, adminTok, acc, close, db: srv.db};
}
function insertPersona(db, userId, displayName) {
  db.prepare('INSERT INTO users(username,email,password_hash,role,status,created_at) VALUES(?,?,?,?,?,?)')
    .run('vx_in_fix5_' + userId, 'vx_in_fix5_' + userId + '@ai.vexo.invalid', 'x', 'user', 'active', T);
  const uid = Number(db.prepare('SELECT id FROM users WHERE username=?').get('vx_in_fix5_' + userId).id);
  db.prepare('INSERT INTO profiles(user_id, display_name, bio, updated_at) VALUES(?,?,?,?)').run(uid, displayName, '平时看新闻，随便聊聊', T);
  db.prepare("INSERT INTO ai_personas(user_id,status,persona,avatar_style,avatar_seed,next_at,next_post_at,created_at) VALUES(?,'active',?,'notionists',?,?,?,?)")
    .run(uid, JSON.stringify({interests: ['news'], tone: '温和友善', displayName}), 'seed-' + uid, T, T, T);
  return uid;
}

test('fix5-8：AI 关注——官方账号优先、每天上限 5、去重；0 关掉；超范围设置 400', async () => {
  const b = await listen(boot());
  try {
    const officials = [];
    for (let i = 0; i < 6; i++) {
      const a = await b.acc('official' + i);
      const r = await b.call('POST', `/api/admin/users/${a.id}/badge`, {badge: 'official'}, b.adminTok);
      assert.equal(r.s, 200, JSON.stringify(r.j));
      officials.push(a.id);
    }
    const follower = insertPersona(b.db, 1, '关注测试号甲');
    const otherAi = insertPersona(b.db, 2, '关注测试号乙');
    const row = b.db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(follower);
    const user = b.db.prepare('SELECT * FROM users WHERE id=?').get(follower);
    const s = b.srv.aiPersonas.settings();
    assert.equal(s.limits.maxFollowsPerDay, 5);
    assert.equal(s.defaults.followOfficialFirst, true);
    // 5 次都成功，且都先关注官方账号
    for (let i = 0; i < 5; i++) {
      const r = await b.srv.aiPersonas.doFollow(row, user, b.srv.aiPersonas.settings());
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.ok(officials.includes(Number(r.target.replace('user:', ''))), '优先关注的不是官方账号：' + r.target);
    }
    assert.equal(b.db.prepare('SELECT COUNT(*) n FROM follows WHERE follower_id=?').get(follower).n, 5);
    // 第 6 次到每天上限
    const capped = await b.srv.aiPersonas.doFollow(row, user, b.srv.aiPersonas.settings());
    assert.equal(capped.ok, false);
    assert.equal(capped.reason, 'daily_cap');
    // 上限调到 50：剩下的 1 个官方 + 1 个 AI 账号能关注，再往后就没有目标了，且绝不重复关注
    const up = await b.call('POST', '/api/admin/ai/personas/settings', {limits: {maxFollowsPerDay: 50}}, b.adminTok);
    assert.equal(up.s, 200, JSON.stringify(up.j));
    const r6 = await b.srv.aiPersonas.doFollow(row, user, b.srv.aiPersonas.settings());
    assert.equal(r6.ok, true, JSON.stringify(r6));
    const r7 = await b.srv.aiPersonas.doFollow(row, user, b.srv.aiPersonas.settings());
    assert.equal(r7.ok, true, JSON.stringify(r7));
    assert.equal(r7.target, 'user:' + otherAi);
    const none = await b.srv.aiPersonas.doFollow(row, user, b.srv.aiPersonas.settings());
    assert.equal(none.ok, false);
    assert.equal(none.reason, 'no_targets');
    assert.equal(b.db.prepare('SELECT COUNT(*) n FROM follows WHERE follower_id=?').get(follower).n, 7);
    // 0 = 关掉 AI 关注
    await b.call('POST', '/api/admin/ai/personas/settings', {limits: {maxFollowsPerDay: 0}}, b.adminTok);
    const off = await b.srv.aiPersonas.doFollow(row, user, b.srv.aiPersonas.settings());
    assert.equal(off.ok, false);
    assert.equal(off.reason, 'disabled');
    // 超范围设置直接 400
    for (const v of [51, -1, 1.5]) {
      const bad = await b.call('POST', '/api/admin/ai/personas/settings', {limits: {maxFollowsPerDay: v}}, b.adminTok);
      assert.equal(bad.s, 400, JSON.stringify(bad.j));
    }
    // followOfficialFirst=false：新账号先找 AI 账号，不找官方账号
    await b.call('POST', '/api/admin/ai/personas/settings', {limits: {maxFollowsPerDay: 5}, defaults: {followOfficialFirst: false}}, b.adminTok);
    const follower2 = insertPersona(b.db, 3, '关注测试号丙');
    const row2 = b.db.prepare('SELECT * FROM ai_personas WHERE user_id=?').get(follower2);
    const user2 = b.db.prepare('SELECT * FROM users WHERE id=?').get(follower2);
    const first = await b.srv.aiPersonas.doFollow(row2, user2, b.srv.aiPersonas.settings());
    assert.equal(first.ok, true, JSON.stringify(first));
    const tid = Number(first.target.replace('user:', ''));
    assert.ok(b.db.prepare('SELECT 1 FROM ai_personas WHERE user_id=?').get(tid), 'followOfficialFirst=false 时第一个关注的应该是 AI 账号：' + first.target);
  } finally { await b.close(); }
});

test('fix5-9：管理端用户列表 kind 过滤——ai 只列 AI 账号，human 只列真人，all/默认列全部，非法值 400', async () => {
  const b = await listen(boot());
  try {
    const human = await b.acc('realhuman');
    const byBadge = await b.acc('bybadge');
    b.db.prepare("UPDATE users SET badge='internal' WHERE id=?").run(byBadge.id);
    const byTable = insertPersona(b.db, 9, '只在表里的AI号');
    const get = async (q) => (await b.call('GET', '/api/admin/users' + q, null, b.adminTok)).j;
    const ai = await get('?kind=ai&limit=100');
    const aiIds = ai.users.map(u => u.id);
    assert.ok(aiIds.includes(byBadge.id), 'badge=internal 的账号没进 ai 列表');
    assert.ok(aiIds.includes(byTable), '只在 ai_personas 表里的账号没进 ai 列表');
    assert.ok(!aiIds.includes(human.id), '真人混进了 ai 列表');
    const hu = await get('?kind=human&limit=100');
    const huIds = hu.users.map(u => u.id);
    assert.ok(huIds.includes(human.id), '真人没进 human 列表');
    assert.ok(!huIds.includes(byBadge.id) && !huIds.includes(byTable), 'AI 账号混进了 human 列表');
    const all = await get('?kind=all&limit=100');
    const allIds = all.users.map(u => u.id);
    assert.ok(allIds.includes(human.id) && allIds.includes(byBadge.id) && allIds.includes(byTable), 'all 列表缺人');
    const def = await get('?limit=100');
    assert.ok(def.users.map(u => u.id).includes(byTable), '默认（不传 kind）应该列全部');
    const bad = await b.call('GET', '/api/admin/users?kind=bogus', null, b.adminTok);
    assert.equal(bad.s, 400, JSON.stringify(bad.j));
    assert.equal(bad.j.error.code, 'BAD_KIND');
  } finally { await b.close(); }
});
