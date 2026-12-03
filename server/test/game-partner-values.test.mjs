// 伙伴数值表 ×3（策划 partner-values-update-anchor-recalc-v1.md，主聊 2026-12-03 02:07 派单）：
// 结论先行——后端没有按人存的“收入/秒”字段可写：52 人的值是派生数，
//   收入/秒 = 派驻店 Lv.1 基础收入 × (1 + 赚钱加成) / 60，
//   赚钱加成 = 委派（资质×星级×0.02%×委派等级）+ 打理（资质×星级×0.01%×打理等级），
// 星 1、技能 1 时 = base × (1 + apt×0.0003) / 60；店基础收入已在平衡 V1 ×3（item 1），
// 所以 ×3 已在服上，本批后端零改动，本文件把 52 行派生值钉死（防配表回退）。
// 跑法：NODE_TEST_CONTEXT=1 node test/game-partner-values.test.mjs（:memory: 库，不碰线上）
// 覆盖：① 52 人店/旧值/新值全量；② 6 家原店基础 = 平衡 V1 ×3 值 + 两技能费率；
//       ③ API 现场验：林小满快餐店 eps（商场 Lv.1 +1% 在内）+ 两家抽查。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {GAME_CONFIG as CFG} from '../game-config.mjs';

// [名字, CFG 派驻店, 平衡 V1 前旧值, 平衡 V1 ×3 后新值]——旧值列是交叉验证：
// 用旧店基础（10/18/30/55/95/160）按同一公式算，与策划表旧值列 52/52 全对，
// 证明“赚钱加成 = 委派+打理 = 资质×0.03%”这个口径；新值列是重算后取 2 位小数，
// 不是旧值×3——策划表新值列 29 行差 0.01（旧值先取 2 位小数再×3，双重四舍五入），以重算值为准。
// （更正 2026-12-03 ~02:2x：我原注 31 行有误；前端独立重算 + 我复核均为 29 行，名单见 MEMORY 前端条。）
// 另：4 人派驻店与策划表/前端 VALUES 不一致（唐婉儿/汪晓芸/王小美/赵雨欣，两两对调），
// 本表按后端 CFG 一侧钉死（唐婉儿 clothing、汪晓芸 supermarket、王小美 clothing、赵雨欣 toy），
// 4 人都是系列成员（unlock 'series'），店字段不驱动开店赠送；主聊已裁定以后端 CFG 为准（2026-12-03 ~02:14），策划两份文档已按 CFG 改，前端 VALUES 已同步。
const OLD_BASE = {fastfood: 10, supermarket: 18, clothing: 30, toy: 55, dessert: 95, beauty: 160};
const ROWS = [
  ['林小满', 'fastfood', 0.17, 0.51],
  ['苏棠', 'supermarket', 0.31, 0.93],
  ['顾晚晴', 'clothing', 0.52, 1.55],
  ['沈星野', 'toy', 0.96, 2.87],
  ['陆甜甜', 'dessert', 1.63, 4.89],
  ['白芷', 'beauty', 2.76, 8.28],
  ['乔一诺', 'fastfood', 0.17, 0.52],
  ['陈默', 'supermarket', 0.31, 0.93],
  ['唐小糖', 'dessert', 1.65, 4.94],
  ['艾琳', 'clothing', 0.52, 1.57],
  ['江潮生', 'toy', 0.96, 2.89],
  ['米朵朵', 'toy', 0.95, 2.86],
  ['秦观澜', 'toy', 0.95, 2.84],
  ['许蔓', 'beauty', 2.75, 8.24],
  ['叶青禾', 'beauty', 2.73, 8.2],
  ['沈曼卿', 'beauty', 2.76, 8.28],
  ['程聿', 'dessert', 1.63, 4.89],
  ['何晓雨', 'fastfood', 0.17, 0.51],
  ['赵砚舟', 'supermarket', 0.31, 0.92],
  ['韩亦安', 'supermarket', 0.31, 0.92],
  ['苏晴', 'supermarket', 0.31, 0.93],
  ['唐悠悠', 'supermarket', 0.31, 0.93],
  ['陈思雨', 'supermarket', 0.31, 0.92],
  ['林梦瑶', 'supermarket', 0.31, 0.93],
  ['汪晓芸', 'supermarket', 0.31, 0.93],
  ['李婉婷', 'supermarket', 0.31, 0.93],
  ['苏文静', 'supermarket', 0.31, 0.92],
  ['张丽华', 'supermarket', 0.31, 0.92],
  ['赵婉清', 'clothing', 0.52, 1.55],
  ['陈美玲', 'clothing', 0.52, 1.55],
  ['高雅', 'clothing', 0.51, 1.53],
  ['唐婉儿', 'clothing', 0.52, 1.57],
  ['夏梦', 'clothing', 0.51, 1.54],
  ['王小美', 'clothing', 0.51, 1.53],
  ['许晴', 'clothing', 0.52, 1.55],
  ['赵雨欣', 'toy', 0.94, 2.83],
  ['王浩宇', 'supermarket', 0.31, 0.93],
  ['赵天宇', 'supermarket', 0.31, 0.93],
  ['郭天成', 'supermarket', 0.31, 0.94],
  ['陈志远', 'supermarket', 0.31, 0.94],
  ['李明远', 'supermarket', 0.31, 0.93],
  ['刘文博', 'supermarket', 0.31, 0.92],
  ['梁正言', 'supermarket', 0.31, 0.93],
  ['徐子昂', 'supermarket', 0.31, 0.93],
  ['张伟', 'toy', 0.94, 2.82],
  ['张宇航', 'toy', 0.96, 2.87],
  ['周子豪', 'toy', 0.94, 2.83],
  ['罗子杰', 'toy', 0.94, 2.81],
  ['高永年', 'fastfood', 0.17, 0.52],
  ['张劲松', 'toy', 0.94, 2.82],
  ['崔建军', 'fastfood', 0.17, 0.52],
  ['赵大海', 'fastfood', 0.17, 0.51],
];
const r2 = v => Math.round(v * 100) / 100;
// 派生公式与 game.mjs epsOf 一致：委派 apt×星×0.02% + 打理 apt×星×0.01%，星 1 技能 1；
// 费率写死字面量（不读 CFG），改费率就该挂。
const derived = (base, apt) => r2(base * (1 + apt * (0.0002 + 0.0001)) / 60);

test('52 人派生值：店/旧值/新值全钉死', () => {
  assert.equal(CFG.staff.length, 52);
  assert.equal(new Set(CFG.staff.map(s => s.name)).size, 52);
  assert.equal(ROWS.length, 52);
  for (const [name, shop, oldV, newV] of ROWS) {
    const def = CFG.staff.find(s => s.name === name);
    assert.ok(def, name + ' 不在 CFG.staff');
    assert.equal(def.shop, shop, name + ' 派驻店');
    const apt = CFG.talentTiers[def.tier].aptitude;
    assert.equal(derived(OLD_BASE[shop], apt), oldV, name + ' 旧值');
    assert.equal(derived(CFG.shops[shop].baseCashPerMin, apt), newV, name + ' 新值');
  }
});

test('6 家原店基础已是平衡 V1 ×3 值 + 两技能费率', () => {
  assert.deepEqual(
    Object.fromEntries(['fastfood', 'supermarket', 'clothing', 'toy', 'dessert', 'beauty']
      .map(k => [k, CFG.shops[k].baseCashPerMin])),
    {fastfood: 30, supermarket: 54, clothing: 90, toy: 165, dessert: 285, beauty: 480});
  assert.equal(CFG.staffDelegateRate, 0.0002);
  assert.equal(CFG.staffManageRate, 0.0001);
});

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
const close = (a, b) => Math.abs(a - b) < 1e-9;

test('API 现场验：三家店 eps（委派全店吃、打理只吃本店、商场 Lv.1 +1%）', async () => {
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'pval_user1', email: 'pval_1@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  const tok = reg.j.token, uid = reg.j.user.id;
  const prof = await call('GET', '/api/game/profile', null, tok);
  assert.equal(prof.s, 200, JSON.stringify(prof.j));
  // 先只看快餐店：只有林小满（T2，apt 85）派驻，艺人安琪 1 档店加成 0。
  // (30 + 2110/1000)/60 × (1 + 委派 1.70% + 打理 0.85% + 商场 1%) = 0.5541650833（人才项加入后，旧 0.51775 作废；2.3 羁绊 +100）
  let st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  let eps = Object.fromEntries(st.j.shops.map(s => [s.shop_key, s.eps_per_sec]));
  assert.ok(close(eps.fastfood, 0.5541650833333334), 'fastfood ' + eps.fastfood);
  // 再抽查两家：生鲜超市派刘文博（T2）、服装店派唐婉儿（T6，按 CFG 一侧）。
  // 注意委派全店都吃：三家店都吃到三个人的委派（林小满 1.70% + 刘文博 1.70% + 唐婉儿 2.90%），
  // 打理只吃本店（超市刘文博 0.85%、服装唐婉儿 1.45%），另加商场 1%。
  // 人才总能力 4130/1000 = 4.13 进底数（三人各 2110/1010/1010，安琪羁绊 +100）。
  // 超市：(54 + 4.13)/60 × (1 + 0.017 + 0.017 + 0.029 + 0.0085 + 0.01) = 1.04779325
  // 服装：(90 + 4.13)/60 × (1 + 0.017 + 0.017 + 0.029 + 0.0145 + 0.01) = 1.70610625
  const now = Date.now();
  const db = srv.db;
  db.prepare('INSERT INTO game_shops(user_id,shop_key,level,unlocked_at,accrued_cash,accrued_updated_at) VALUES(?,?,?,?,?,?)')
    .run(uid, 'supermarket', 1, now, 0, now);
  db.prepare('INSERT INTO game_shops(user_id,shop_key,level,unlocked_at,accrued_cash,accrued_updated_at) VALUES(?,?,?,?,?,?)')
    .run(uid, 'clothing', 1, now, 0, now);
  db.prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,?,?,?,?)')
    .run(uid, 'liuwenbo', 1, 'supermarket', now, 'test');
  db.prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,?,?,?,?)')
    .run(uid, 'tangwaner', 1, 'clothing', now, 'test');
  st = await call('GET', '/api/game/state', null, tok);
  assert.equal(st.s, 200, JSON.stringify(st.j));
  eps = Object.fromEntries(st.j.shops.map(s => [s.shop_key, s.eps_per_sec]));
  assert.ok(close(eps.supermarket, 1.0477932499999998), 'supermarket ' + eps.supermarket);
  assert.ok(close(eps.clothing, 1.7061062499999995), 'clothing ' + eps.clothing);
});
