// 游戏接口不限流（2026-12-02 用户原话：把游戏上的限流先全去掉，先保证游戏能正常玩）
// 跑法：NODE_TEST_CONTEXT=1 node test/game-rate-limit.test.mjs（:memory: 库，不碰线上）
// 覆盖：① strict 下游戏口狂刷 500 次全 200、按压 20 次无 429（新号钞票 0，按压是 CASH_SHORT 400 但绝不是 429）；
// ② 未登录游戏口 401 不 429；③ 主 App 口（/api/me）仍走 IP 桶（300/60s），证明登录/主站防护没动。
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'rl_user' + n, email: 'rl' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  return {tok: reg.j.token, uid: reg.j.user.id};
};

test('strict 下游戏口狂刷 500 次全 200、按压 20 次无 429（游戏口不限流）', async () => {
  const {tok, uid} = await regUser(1);
  await call('GET', '/api/game/profile', null, tok);
  // 给钞票，按压才能真正成功（不是 CASH_SHORT）
  srv.db.prepare('UPDATE game_profiles SET cash=100000 WHERE user_id=?').run(uid);
  const paths = ['/api/game/state', '/api/game/profile', '/api/game/mall', '/api/game/levels', '/api/game/backpack'];
  let ok = 0, r429 = 0;
  for (let i = 0; i < 500; i++) {
    const r = await call('GET', paths[i % paths.length], null, tok);
    if (r.s === 200) ok++; else if (r.s === 429) r429++; else assert.fail('unexpected ' + r.s + ' ' + JSON.stringify(r.j));
  }
  assert.equal(ok, 500, '500 次游戏读口应全 200，实测 ' + ok);
  assert.equal(r429, 0, '游戏口不应 429，实测 ' + r429);
  let pressOk = 0;
  for (let i = 0; i < 20; i++) {
    const r = await call('POST', '/api/game/levels/press', {idem_key: idem()}, tok);
    assert.notEqual(r.s, 429, '按压不应 429: ' + JSON.stringify(r.j));
    if (r.s === 200) pressOk++;
  }
  assert.equal(pressOk, 20, '20 次按压应全 200，实测 ' + pressOk);
});

test('未登录游戏口 401 不 429；主 App 口仍走 IP 桶（300/60s）', async () => {
  for (let i = 0; i < 5; i++) {
    const r = await call('GET', '/api/game/state');
    assert.equal(r.s, 401, '未登录应 401: ' + JSON.stringify(r.j));
  }
  const {tok} = await regUser(2);
  let ok = 0, limited = 0;
  for (let i = 0; i < 310; i++) {
    const r = await call('GET', '/api/me', null, tok);
    if (r.s === 200) ok++;
    else if (r.s === 429) { limited++; assert.equal(r.j.error.code, 'RATE_LIMIT'); }
    else assert.fail('unexpected ' + r.s + ' ' + JSON.stringify(r.j));
  }
  // 两个 register 调用（本文件两个测试各 1 次）也各占 1 个 IP global 位置（kind 桶 + global 桶），
  // 所以 /api/me 只剩 300−2 = 298 个位置。
  assert.equal(ok, 298, '主 App 口 IP 桶 300/60s，扣掉 2 次 register，应 298 次 200，实测 ' + ok);
  assert.equal(limited, 12, '应 12 次 429，实测 ' + limited);
});
