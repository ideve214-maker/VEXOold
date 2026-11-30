// m7r14 服务器实时状态：GET /api/admin/server-status（只读）。
// 内存/CPU/磁盘、crowdsec 封禁与告警、systemd 服务状态、nova 日志尾部。
// 硬约束：只执行固定命令，绝不拼接客户端输入；任何一段失败只降级该段。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../index.mjs';
import {
  createServerStatus, parseCrowdsecDecisions, parseCrowdsecAlerts,
  SERVICE_WHITELIST,
} from '../server-status.mjs';

const ADMIN = {adminUsername: 'svm_admin', adminPassword: 'SvmPassw0rd1'};

async function listen(app) {
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  return 'http://127.0.0.1:' + app.address().port;
}
const call = async (base, m, p, body, tok) => {
  const r = await fetch(base + p, {method: m, headers: {'Content-Type': 'application/json', ...(tok ? {Authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined});
  return {s: r.status, j: await r.json()};
};
async function adminToken(base) {
  const r = await call(base, 'POST', '/api/admin/auth/login', {account: ADMIN.adminUsername, password: ADMIN.adminPassword});
  assert.equal(r.s, 200, JSON.stringify(r.j));
  return r.j.token;
}

// ---------- 解析：crowdsec JSON 字段在版本间有差异 ----------

test('解析封禁决定：v2 字段（scenario/source/duration）', () => {
  const rows = parseCrowdsecDecisions([
    {id: 2790267, source: 'crowdsec', type: 'ban', scope: 'Ip', value: '204.76.203.38', duration: '1h47m50s', scenario: 'crowdsecurity/http-open-proxy', country: 'NL', events: 1, created_at: '2026-11-29T17:35:39+08:00'},
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ip, '204.76.203.38');
  assert.equal(rows[0].reason, 'crowdsecurity/http-open-proxy');
  assert.equal(rows[0].action, 'ban');
  assert.equal(rows[0].expiration, '1h47m50s');
  assert.equal(rows[0].country, 'NL');
  assert.equal(rows[0].events, 1);
});

test('解析封禁决定：v1 字段（reason/origin/until）与无 IP 的行丢弃', () => {
  const rows = parseCrowdsecDecisions([
    {id: 3, origin: 'crowdsec', scope: 'Ip', value: 'Ip:162.142.125.29', reason: 'crowdsecurity/http-probing', until: '2026-11-29T20:00:00Z'},
    {id: 4, source: 'crowdsec'},
    null,
    'nope',
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ip, '162.142.125.29');
  assert.equal(rows[0].reason, 'crowdsecurity/http-probing');
  assert.equal(rows[0].source, 'crowdsec');
  assert.equal(rows[0].expiration, '2026-11-29T20:00:00Z');
});

test('解析告警：decision 对象与字符串都收敛成字符串列表', () => {
  const rows = parseCrowdsecAlerts([
    {id: 537, value: 'Ip:172.180.64.72', reason: 'crowdsecurity/http-technology-probing', country: 'US', as: '8075 MICROSOFT-CORP-MSN-AS-BLOCK', decisions: [{type: 'ban'}, 'captcha:1'], events_count: 2, created_at: '2026-11-29T19:13:20+08:00'},
    {id: 538, value: '', reason: 'x'},
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ip, '172.180.64.72');
  assert.deepEqual(rows[0].decisions, ['ban', 'captcha:1']);
  assert.equal(rows[0].as, '8075 MICROSOFT-CORP-MSN-AS-BLOCK');
});

test('解析告警：真实 cscli 形状——IP/国家/ASN 都嵌在 source 里', () => {
  // 2026-11-30 真机 cscli alerts list -o json 实测：顶层没有 value/ip，
  // IP 在 source.value/source.ip，国家在 source.cn，ASN 在 source.as_number/as_name。
  const rows = parseCrowdsecAlerts([
    {id: 1, capacity: 0, created_at: '2026-11-29T11:13:20Z', decisions: null, events_count: 1, scenario: 'crowdsecurity/http-technology-probing', source: {as_name: 'MICROSOFT-CORP-MSN-AS-BLOCK', as_number: '8075', cn: 'US', ip: '172.180.64.72', range: '172.128.0.0/10', scope: 'Ip', value: '172.180.64.72'}},
    {id: 2, created_at: '2026-11-29T11:14:00Z', scenario: 'x', source: {}},
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ip, '172.180.64.72');
  assert.equal(rows[0].reason, 'crowdsecurity/http-technology-probing');
  assert.equal(rows[0].country, 'US');
  assert.equal(rows[0].as, '8075 MICROSOFT-CORP-MSN-AS-BLOCK');
  assert.equal(rows[0].events, 1);
});

// ---------- 路由：鉴权与只读 ----------

test('未登录返回 401；POST 同路径不是 200', async () => {
  const srv = createApp({...ADMIN});
  const base = await listen(srv);
  try {
    const r = await call(base, 'GET', '/api/admin/server-status');
    assert.equal(r.s, 401);
    const p = await call(base, 'POST', '/api/admin/server-status', {});
    assert.notEqual(p.s, 200);
  } finally { srv.close(); }
});

test('真命令环境：资源段有数，cscli 缺失时只降级 crowdsec 段', async () => {
  const srv = createApp({...ADMIN});
  const base = await listen(srv);
  try {
    const tok = await adminToken(base);
    const r = await call(base, 'GET', '/api/admin/server-status', null, tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.ok, true);
    assert.ok(r.j.resources.memory.total > 0);
    assert.ok(r.j.resources.memory.usedPct >= 0 && r.j.resources.memory.usedPct <= 100);
    assert.ok(r.j.resources.cpu.cores >= 1);
    assert.equal(r.j.resources.disk.available, true);
    assert.ok(r.j.resources.disk.total > 0);
    assert.equal(r.j.services.length, SERVICE_WHITELIST.length);
    for (const s of r.j.services) {
      assert.ok(SERVICE_WHITELIST.includes(s.name));
      assert.ok(['active', 'inactive', 'failed', 'activating', 'deactivating', 'unknown'].includes(s.state));
    }
    // 本机没有 cscli：crowdsec 段降级，但整体仍 200，且不含密钥字段。
    assert.equal(r.j.crowdsec.available, false);
    assert.equal(typeof r.j.crowdsec.error, 'string');
    assert.equal(JSON.stringify(r.j).includes('Passw0rd'), false);
  } finally { srv.close(); }
});

// ---------- stub exec：解析、服务白名单、注入面、超时 ----------

function makeExecStub() {
  const calls = [];
  const decisions = JSON.stringify([
    {id: 1, source: 'crowdsec', type: 'ban', scope: 'Ip', value: '1.2.3.4', duration: '3h59m46s', scenario: 'crowdsecurity/ssh-bf', country: 'US', events: 6, created_at: '2026-11-29T10:00:00Z'},
    {id: 2, source: 'crowdsec', type: 'captcha', scope: 'Ip', value: '5.6.7.8', duration: '1h', scenario: 'crowdsecurity/http-bad-user-agent', country: 'PL', events: 2, created_at: '2026-11-29T11:00:00Z'},
  ]);
  const alerts = JSON.stringify([
    {id: 9, value: 'Ip:1.2.3.4', reason: 'crowdsecurity/ssh-bf', country: 'US', as: '1234 EXAMPLE', decisions: ['ban:1'], events_count: 6, created_at: '2026-11-29T10:00:00Z'},
  ]);
  const execFn = (cmd, args, _opts, cb) => {
    calls.push({cmd, args: [...args]});
    if (cmd === 'cscli' && args[0] === 'decisions') return cb(null, decisions, '');
    if (cmd === 'cscli' && args[0] === 'alerts') return cb(null, alerts, '');
    if (cmd === 'systemctl') {
      // 非 0 退出码 + stdout：is-active 对未运行服务就是这样。
      const err = new Error('Command failed');
      err.code = 3;
      return cb(err, args[1] === 'nova' ? 'active\n' : 'inactive\n', '');
    }
    if (cmd === 'journalctl') return cb(null, 'Nov 29 10:00:01 host nova[1]: started\nNov 29 10:00:02 host nova[1]: listening\n', '');
    const err = new Error('spawn ENOENT');
    err.code = 'ENOENT';
    return cb(err, '', '');
  };
  return {calls, execFn};
}

test('stub exec：封禁/告警解析正确，服务只查白名单，日志取尾部', async () => {
  const stub = makeExecStub();
  const srv = createApp({...ADMIN, serverStatusExec: stub.execFn});
  const base = await listen(srv);
  try {
    const tok = await adminToken(base);
    // 注入尝试：query 里的任何输入都不应进命令参数。
    const r = await call(base, 'GET', '/api/admin/server-status?service=nova;rm%20-rf%20/', null, tok);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.crowdsec.available, true);
    assert.equal(r.j.crowdsec.decisions.length, 2);
    assert.equal(r.j.crowdsec.decisions[0].ip, '1.2.3.4');
    assert.equal(r.j.crowdsec.decisions[1].action, 'captcha');
    assert.equal(r.j.crowdsec.alerts.length, 1);
    assert.deepEqual(r.j.crowdsec.alerts[0].decisions, ['ban:1']);
    assert.equal(r.j.services.find((s) => s.name === 'nova').state, 'active');
    assert.equal(r.j.services.find((s) => s.name === 'nginx').state, 'inactive');
    assert.equal(r.j.logs.available, true);
    assert.equal(r.j.logs.lines.length, 2);
    assert.ok(r.j.logs.lines[0].includes('listening') === false);
    // 所有命令参数都来自白名单/写死值，没有任何客户端输入。
    const joined = JSON.stringify(stub.calls);
    assert.equal(joined.includes('rm'), false);
    assert.equal(joined.includes(';'), false);
    for (const c of stub.calls.filter((x) => x.cmd === 'systemctl')) {
      assert.equal(c.args[0], 'is-active');
      assert.ok(SERVICE_WHITELIST.includes(c.args[1]));
    }
    for (const c of stub.calls.filter((x) => x.cmd === 'cscli')) {
      assert.deepEqual(c.args.slice(0, 2), [c.args[0], 'list']);
      assert.ok(c.args.includes('-o') && c.args.includes('json'));
    }
    assert.deepEqual(stub.calls.find((x) => x.cmd === 'journalctl').args.slice(0, 2), ['-u', 'nova']);
  } finally { srv.close(); }
});

test('cscli 输出不是 JSON：crowdsec 段降级，其他段正常', async () => {
  const execFn = (cmd, args, _opts, cb) => {
    if (cmd === 'cscli') return cb(null, 'not json at all', '');
    if (cmd === 'systemctl') return cb(null, 'active\n', '');
    if (cmd === 'journalctl') return cb(null, '', '');
    const err = new Error('spawn ENOENT');
    err.code = 'ENOENT';
    return cb(err, '', '');
  };
  const srv = createApp({...ADMIN, serverStatusExec: execFn});
  const base = await listen(srv);
  try {
    const tok = await adminToken(base);
    const r = await call(base, 'GET', '/api/admin/server-status', null, tok);
    assert.equal(r.s, 200);
    assert.equal(r.j.crowdsec.available, false);
    assert.equal(typeof r.j.crowdsec.error, 'string');
    assert.equal(r.j.services.every((s) => s.state === 'active'), true);
  } finally { srv.close(); }
});

test('命令挂起：超时后整段降级，不挂住请求', async () => {
  const hanging = (_cmd, _args, _opts, _cb) => { /* 永远不回调 */ };
  const st = createServerStatus({execFn: hanging, execTimeoutMs: 50});
  const started = Date.now();
  const snap = await st.snapshot();
  assert.ok(Date.now() - started < 5000, 'snapshot 应在超时后返回');
  assert.equal(snap.ok, true);
  assert.equal(snap.crowdsec.available, false);
  assert.equal(snap.crowdsec.error, '超时');
  assert.equal(snap.logs.available, false);
  assert.equal(snap.services.every((s) => s.state === 'unknown'), true);
});
