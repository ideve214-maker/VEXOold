// 游戏接口按用户限流（2026-12-02 主聊派单，NAT 下按 IP 限流误伤玩家）
// 跑法：NODE_TEST_CONTEXT=1 node test/game-rate-limit.test.mjs（:memory: 库，不碰线上）
// 覆盖：① strict 下单用户游戏口 300/60s（双扣修后是真 300 次，不是 150）；
// ② 同 IP 不同用户互不干扰（NAT 隔离）；③ 未登录游戏口 401 不 429；④ 游戏桶满不影响主 App 口。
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

test('strict 下单用户游戏口 300/60s：双扣修后 profile+299 次 state 全 200，第 301 次才 429', async () => {
  const {tok} = await regUser(1);
  const prof = await call('GET', '/api/game/profile', null, tok);
  assert.equal(prof.s, 200, JSON.stringify(prof.j));
  let ok = 0, limited = 0;
  for (let i = 0; i < 310; i++) {
    const r = await call('GET', '/api/game/state', null, tok);
    if (r.s === 200) ok++;
    else if (r.s === 429) { limited++; assert.equal(r.j.error.code, 'RATE_LIMIT', JSON.stringify(r.j)); }
    else assert.fail('unexpected status ' + r.s + ' ' + JSON.stringify(r.j));
  }
  // 1 次 profile 已占 1 个位置，300 桶余 299 次 state；双扣未修时 150 次就 429。
  assert.equal(ok, 299, '应 299 次 200，实测 ' + ok);
  assert.equal(limited, 11, '应 11 次 429，实测 ' + limited);
});

test('同 IP 不同用户互不干扰：A 把游戏桶刷满后，B 的游戏口仍 200（NAT 隔离）', async () => {
  const {tok: tokA} = await regUser(2);
  await call('GET', '/api/game/profile', null, tokA);
  for (let i = 0; i < 299; i++) assert.equal((await call('GET', '/api/game/state', null, tokA)).s, 200);
  assert.equal((await call('GET', '/api/game/state', null, tokA)).j.error.code, 'RATE_LIMIT', 'A 的第 301 个游戏请求应 429');
  const {tok: tokB} = await regUser(3);
  const stB = await call('GET', '/api/game/state', null, tokB);
  assert.equal(stB.s, 200, 'B 与 A 同 IP，但应有独立用户桶: ' + JSON.stringify(stB.j));
  const meB = await call('GET', '/api/me', null, tokB);
  assert.equal(meB.s, 200, '主 App 口走 IP 桶，不应被游戏桶影响: ' + JSON.stringify(meB.j));
});

test('未登录游戏口 401 不 429；游戏桶满不影响主 App 口', async () => {
  const {tok} = await regUser(4);
  await call('GET', '/api/game/profile', null, tok);
  for (let i = 0; i < 299; i++) assert.equal((await call('GET', '/api/game/state', null, tok)).s, 200);
  assert.equal((await call('GET', '/api/game/state', null, tok)).j.error.code, 'RATE_LIMIT');
  const me = await call('GET', '/api/me', null, tok);
  assert.equal(me.s, 200, '游戏桶满后主 App 口仍应 200: ' + JSON.stringify(me.j));
  for (let i = 0; i < 5; i++) {
    const r = await call('GET', '/api/game/state');
    assert.equal(r.s, 401, '未登录应 401: ' + JSON.stringify(r.j));
  }
});
