// 福利 online 档服务端验时长（主聊 2026-12-03 07:16 定，修 online_60min 白嫖口）：
// taskClaim 对 kind='online' 要求 online_minutes_today >= target，不够 → TASK_NOT_DONE；
// checkin 档不动（连续天数服务端没记，仍由客户端断言，服务端只控每天 1 个格子）。
// 在线时长服务端记（迁移 088）：每次游戏接口调用（gameAuth → touchOnline）累积，与上次间隔 <= 5 分钟才计入。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-welfare-online-gate.test.mjs（:memory: 库，不碰线上）
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';

const DAY = 86400000, MIN = 60000;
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
  const reg = await call('POST', '/api/auth/register', {agree: true, username: 'wgate_user' + n, email: 'wgate' + n + '@x.test', password: 'Passw0rd123'});
  assert.equal(reg.s, 200, JSON.stringify(reg.j));
  await call('GET', '/api/game/profile', null, reg.j.token);
  return {tok: reg.j.token, uid: reg.j.user.id};
};
const db = () => srv.db;
const claim = (tok, key) => call('POST', '/api/game/task/claim', {task_key: key, idem_key: idem()}, tok);
const matCount = (uid, key) => {
  const r = db().prepare('SELECT count FROM game_materials WHERE user_id=? AND material_key=?').get(uid, key);
  return r ? r.count : 0;
};
// 攒在线时长：时钟每次前进 gap（<= 5 分钟），再调一次游戏口（gameAuth → touchOnline 累积该 gap）
const accrue = async (tok, minutes) => {
  let left = minutes;
  while (left > 0) {
    const step = Math.min(5, left);
    advance(step * MIN);
    const st = await call('GET', '/api/game/state', null, tok);
    assert.equal(st.s, 200, JSON.stringify(st.j));
    left -= step;
  }
};
const onlineMinutes = async (tok) => {
  const st = await call('GET', '/api/game/state', null, tok);
  return st.j.online_minutes_today;
};

test('新号立刻领 online 档全拒（TASK_NOT_DONE）；攒够才给；边界 4 分钟拒、5 分钟过', async () => {
  const u = await regUser(1);
  // 新号 0 分钟：5/15/30/60/90 全拒
  for (const key of ['online_5min', 'online_15min', 'online_30min', 'online_60min', 'online_90min']) {
    const r = await claim(u.tok, key);
    assert.equal(r.s, 400, JSON.stringify(r.j));
    assert.equal(r.j.error.code, 'TASK_NOT_DONE', JSON.stringify(r.j));
  }
  assert.equal(await onlineMinutes(u.tok), 0, '新号 0 分钟');
  // 攒 4 分钟：5 分钟档仍拒
  await accrue(u.tok, 4);
  assert.equal(await onlineMinutes(u.tok), 4);
  assert.equal((await claim(u.tok, 'online_5min')).j.error.code, 'TASK_NOT_DONE');
  // 再攒 1 分钟到 5 分钟：5 分钟档过（2000 钞票 + 随机材料 1），重领 ALREADY_CLAIMED
  await accrue(u.tok, 1);
  assert.equal(await onlineMinutes(u.tok), 5);
  const c5 = await claim(u.tok, 'online_5min');
  assert.equal(c5.s, 200, JSON.stringify(c5.j));
  assert.equal(c5.j.reward.cash, 2000, JSON.stringify(c5.j));
  assert.equal((await claim(u.tok, 'online_5min')).j.error.code, 'ALREADY_CLAIMED');
});

test('60 分钟档：59 分钟拒、60 分钟过（5000 钞票 + 抽奖券 1）；90 分钟档同理（钻石 5）', async () => {
  const u = await regUser(2);
  await accrue(u.tok, 59);
  assert.equal(await onlineMinutes(u.tok), 59);
  assert.equal((await claim(u.tok, 'online_60min')).j.error.code, 'TASK_NOT_DONE');
  await accrue(u.tok, 1);
  assert.equal(await onlineMinutes(u.tok), 60);
  const c60 = await claim(u.tok, 'online_60min');
  assert.equal(c60.s, 200, JSON.stringify(c60.j));
  assert.equal(c60.j.reward.cash, 5000, JSON.stringify(c60.j));
  assert.equal(matCount(u.uid, 'lottery_ticket'), 1, '抽奖券 1 张到账');
  // 90 分钟档：89 分钟拒，90 分钟过，钻石 5
  await accrue(u.tok, 29);
  assert.equal(await onlineMinutes(u.tok), 89);
  assert.equal((await claim(u.tok, 'online_90min')).j.error.code, 'TASK_NOT_DONE');
  await accrue(u.tok, 1);
  const c90 = await claim(u.tok, 'online_90min');
  assert.equal(c90.s, 200, JSON.stringify(c90.j));
  assert.equal(c90.j.diamond, 5, JSON.stringify(c90.j));
  assert.equal(matCount(u.uid, 'aptitude_exp'), 10, '资质经验 10 到账');
});

test('签到档不动：新号立刻领 checkin_d1 成功（每天 1 个格子仍控）', async () => {
  const u = await regUser(3);
  const c1 = await claim(u.tok, 'checkin_d1');
  assert.equal(c1.s, 200, JSON.stringify(c1.j));
  assert.equal(c1.j.diamond, 5, JSON.stringify(c1.j));
  assert.equal(matCount(u.uid, 'lottery_ticket'), 1, '签到抽奖券 1 张到账');
  // 同一天再领别的签到格子 → ALREADY_CLAIMED（每天 1 个）
  assert.equal((await claim(u.tok, 'checkin_d2')).j.error.code, 'ALREADY_CLAIMED');
});

test('在线时长跨天归零：昨天攒的 60 分钟今天不能领', async () => {
  const u = await regUser(4);
  await accrue(u.tok, 60);
  assert.equal(await onlineMinutes(u.tok), 60);
  advance(DAY); // 跨 0 点到次日 08:00
  assert.equal(await onlineMinutes(u.tok), 0, '次日在线分钟归零');
  assert.equal((await claim(u.tok, 'online_60min')).j.error.code, 'TASK_NOT_DONE');
});
