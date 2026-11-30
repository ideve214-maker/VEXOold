// 服务器实时状态（只读，供管理端“服务器状态”页）：内存/CPU/磁盘、crowdsec
// 封禁与告警、systemd 服务状态、nova 日志尾部。
// 安全边界：只执行固定命令（命令名与参数全部写死），绝不拼接任何客户端
// 输入；路由不读任何 query/body 参数。任何一段失败只在该段写明原因，
// 不抛错、不影响其他段；返回不含密钥。
// crowdsec JSON 字段在版本间有差异（reason/scenario、origin/source、
// duration/until），解析时按多个候选键取值，缺失则为空。
// 注意：日志用 journalctl -u nova；若 nova 进程用户无权读系统 journal，
// 日志段会返回不可用，部署时把 nova 用户加入 systemd-journal 组即可。
import {execFile} from 'node:child_process';
import {statfsSync} from 'node:fs';
import * as os from 'node:os';

/** 只查白名单里的服务；客户端传来的名字永远不会进 systemctl 参数。 */
export const SERVICE_WHITELIST = [
  'nova', 'crowdsec', 'crowdsec-firewall-bouncer', 'nginx', 'mysql',
  'postgresql', 'redis-server', 'notifkit', 'im-server', 'networkd-dispatcher',
];
export const LOG_MAX_LINES = 30;
export const LOG_MAX_LINE_CHARS = 500;
const CROWDSEC_MAX_DECISIONS = 50;
const CROWDSEC_MAX_ALERTS = 10;

function asStr(v) {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}
function asNum(v, dflt = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}
/** "Ip:1.2.3.4" -> "1.2.3.4"；裸 IP 原样返回。 */
function stripScopePrefix(v) {
  const s = asStr(v).trim();
  const m = /^(?:ip|range|country):/i.exec(s);
  return m ? s.slice(m[0].length) : s;
}

/**
 * 执行一条固定命令。argv 由调用方写死，不经过 shell；即使目标命令以非 0
 * 退出码结束，只要有 stdout 也照常用（systemctl is-active 对未运行的
 * 服务返回 3，stdout 是 "inactive"）。自带超时计时，超时后按失败处理。
 */
function runExec(execFn, cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const timer = setTimeout(() => done({ok: false, error: '超时'}), timeoutMs);
    try {
      execFn(cmd, args, {timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true}, (err, stdout, stderr) => {
        clearTimeout(timer);
        const out = String(stdout || '');
        if (err && err.code === 'ENOENT') return done({ok: false, error: '命令不存在'});
        if (err && err.code === 'EACCES') return done({ok: false, error: '无执行权限'});
        if (err && err.killed) return done({ok: false, error: '超时'});
        if (err && !out) return done({ok: false, error: String(err.message || err)});
        done({ok: true, code: err ? err.code : 0, stdout: out, stderr: String(stderr || '')});
      });
    } catch (e) {
      clearTimeout(timer);
      done({ok: false, error: String((e && e.message) || e)});
    }
  });
}

/**
 * cscli decisions list -o json：一行一个封禁决定。
 * 字段兼容 v1（reason/origin/until）与 v2（scenario/source/duration）。
 */
export function parseCrowdsecDecisions(json) {
  const arr = Array.isArray(json) ? json : (json && Array.isArray(json.decisions) ? json.decisions : []);
  return arr.map((d) => {
    if (!d || typeof d !== 'object') return null;
    const src = (d.source && typeof d.source === 'object') ? d.source : null;
    const ip = stripScopePrefix(src?.value ?? src?.ip ?? d.value ?? d.ip ?? d.Value);
    if (!ip) return null;
    return {
      id: asNum(d.id ?? d.ID, 0),
      ip,
      scope: asStr(d.scope ?? d.Scope ?? src?.scope).toLowerCase() || 'ip',
      reason: asStr(d.scenario ?? d.reason ?? d.Scenario ?? d.Reason),
      action: asStr(d.type ?? d.action ?? d.Type ?? d.Action).toLowerCase() || 'ban',
      source: asStr(typeof d.source === 'string' ? d.source : d.origin ?? d.Source ?? d.Origin),
      country: asStr(src?.cn ?? d.country ?? d.Country),
      events: asNum(d.events ?? d.events_count ?? d.Events),
      expiration: asStr(d.duration ?? d.until ?? d.expiration ?? d.Duration ?? d.Until ?? d.Expiration),
      createdAt: asStr(d.created_at ?? d.createdAt ?? d.Created_at),
    };
  }).filter(Boolean);
}

/** cscli alerts list -o json：一行一个告警事件。字段兼容新旧版本。
 * 实测（2026-11-30）：IP 不在顶层，而在 source 里
 * （source: {ip, value, cn, as_number, as_name, scope}）。 */
export function parseCrowdsecAlerts(json) {
  const arr = Array.isArray(json) ? json : (json && Array.isArray(json.alerts) ? json.alerts : []);
  return arr.map((a) => {
    if (!a || typeof a !== 'object') return null;
    const src = (a.source && typeof a.source === 'object') ? a.source : null;
    const ip = stripScopePrefix(src?.value ?? src?.ip ?? a.value ?? a.ip ?? a.Value);
    if (!ip) return null;
    const rawDecisions = Array.isArray(a.decisions) ? a.decisions : [];
    const decisions = rawDecisions.map((x) => {
      if (typeof x === 'string') return x;
      if (x && typeof x === 'object') {
        const t = asStr(x.type ?? x.action ?? x.Type ?? x.Action);
        return t || '';
      }
      return '';
    }).filter(Boolean);
    const asNumStr = src?.as_number != null ? String(src.as_number) : '';
    const asName = asStr(src?.as_name);
    const asField = asStr(a.as ?? a.AS ?? (asNumStr ? asNumStr + (asName ? ' ' + asName : '') : ''));
    return {
      id: asNum(a.id ?? a.ID, 0),
      ip,
      reason: asStr(a.scenario ?? a.reason ?? a.Scenario ?? a.Reason),
      country: asStr(src?.cn ?? a.country ?? a.Country),
      as: asField,
      decisions,
      events: asNum(a.events_count ?? a.events ?? a.Events),
      createdAt: asStr(a.created_at ?? a.createdAt ?? a.Created_at),
    };
  }).filter(Boolean);
}

function normalizeServiceState(out) {
  const s = String(out || '').trim().toLowerCase().split(/\s+/)[0] || '';
  return s === 'active' || s === 'inactive' || s === 'failed' || s === 'activating' || s === 'deactivating' ? s : 'unknown';
}

function readResources(osImpl, statfsFn) {
  const total = osImpl.totalmem();
  const free = osImpl.freemem();
  const used = Math.max(0, total - free);
  const loads = osImpl.loadavg() || [];
  const cpus = typeof osImpl.cpus === 'function' ? osImpl.cpus() : [];
  let disk = {available: false, total: 0, free: 0, used: 0, usedPct: 0, reason: ''};
  try {
    const s = statfsFn('/');
    const bsize = s.bsize || 4096;
    const totalB = (s.blocks || 0) * bsize;
    const freeB = (s.bavail ?? s.bfree ?? 0) * bsize;
    disk = {
      available: true, total: totalB, free: freeB,
      used: Math.max(0, totalB - freeB),
      usedPct: totalB > 0 ? Math.round((totalB - freeB) / totalB * 100) : 0,
      reason: '',
    };
  } catch (e) {
    disk = {available: false, total: 0, free: 0, used: 0, usedPct: 0, reason: String((e && e.message) || e)};
  }
  return {
    memory: {total, free, used, usedPct: total > 0 ? Math.round(used / total * 100) : 0},
    cpu: {cores: Array.isArray(cpus) ? cpus.length : 0, load1: loads[0] ?? 0, load5: loads[1] ?? 0, load15: loads[2] ?? 0},
    disk,
  };
}

export function createServerStatus({
  execFn = execFile, now = Date.now, osImpl = os, statfsFn = statfsSync,
  version = '', commit = '', execTimeoutMs = 5000,
} = {}) {
  async function readCrowdsec() {
    const [decisionsRes, alertsRes] = await Promise.all([
      runExec(execFn, 'cscli', ['decisions', 'list', '-o', 'json'], execTimeoutMs),
      runExec(execFn, 'cscli', ['alerts', 'list', '-o', 'json', '-l', String(CROWDSEC_MAX_ALERTS)], execTimeoutMs),
    ]);
    let decisions = [];
    let alerts = [];
    let error = null;
    let decisionsOk = false;
    let alertsOk = false;
    if (decisionsRes.ok) {
      try { decisions = parseCrowdsecDecisions(JSON.parse(decisionsRes.stdout)); decisionsOk = true; }
      catch { error = '封禁列表解析失败'; }
    } else {
      error = decisionsRes.error;
    }
    if (alertsRes.ok) {
      try { alerts = parseCrowdsecAlerts(JSON.parse(alertsRes.stdout)); alertsOk = true; }
      catch { error = error || '告警列表解析失败'; }
    } else if (!error) {
      error = alertsRes.error;
    }
    const available = decisionsOk || alertsOk;
    return {
      available,
      decisions: decisions.slice(0, CROWDSEC_MAX_DECISIONS),
      alerts: alerts.slice(0, CROWDSEC_MAX_ALERTS),
      error: available ? null : error,
    };
  }

  async function readServices() {
    const rows = await Promise.all(SERVICE_WHITELIST.map(async (name) => {
      const r = await runExec(execFn, 'systemctl', ['is-active', name], execTimeoutMs);
      return {name, state: r.ok ? normalizeServiceState(r.stdout) : 'unknown'};
    }));
    return rows;
  }

  async function readLogs() {
    const r = await runExec(
      execFn, 'journalctl',
      ['-u', 'nova', '-n', String(LOG_MAX_LINES), '--no-pager', '-o', 'short'],
      execTimeoutMs,
    );
    if (!r.ok) return {available: false, lines: [], error: r.error};
    const lines = String(r.stdout || '').split('\n')
      .map((l) => l.slice(0, LOG_MAX_LINE_CHARS))
      .filter((l) => l.trim() !== '' && !l.startsWith('-- No entries --'))
      .slice(-LOG_MAX_LINES);
    return {available: true, lines, error: null};
  }

  async function snapshot() {
    const [crowdsec, services, logs] = await Promise.all([
      readCrowdsec(), readServices(), readLogs(),
    ]);
    return {
      ok: true,
      at: now(),
      uptimeSec: Math.round(process.uptime()),
      node: process.version,
      version,
      commit,
      resources: readResources(osImpl, statfsFn),
      crowdsec,
      services,
      logs,
    };
  }

  return {snapshot, SERVICE_WHITELIST};
}
