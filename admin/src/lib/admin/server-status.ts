// 服务器状态：服务端 GET /api/admin/server-status 的返回归一化。
// 只做字段提取与默认值，任何缺字段/异形都收敛成安全默认值，不抛错。
// 密钥不在这个接口的返回里，这里也不处理密钥。

export type ServerMemory = { total: number; free: number; used: number; usedPct: number };
export type ServerCpu = { cores: number; load1: number; load5: number; load15: number };
export type ServerDisk = {
  available: boolean;
  total: number;
  free: number;
  used: number;
  usedPct: number;
  reason: string;
};

export type CrowdsecDecision = {
  id: number;
  ip: string;
  scope: string;
  reason: string;
  action: string;
  source: string;
  country: string;
  events: number;
  expiration: string;
  createdAt: string;
};

export type CrowdsecAlert = {
  id: number;
  ip: string;
  reason: string;
  country: string;
  as: string;
  decisions: string[];
  events: number;
  createdAt: string;
};

export type ServiceState = {
  name: string;
  state: string; // active / inactive / failed / activating / deactivating / unknown
};

export type ServerStatus = {
  at: number;
  uptimeSec: number;
  node: string;
  version: string;
  commit: string;
  memory: ServerMemory;
  cpu: ServerCpu;
  disk: ServerDisk;
  crowdsec: { available: boolean; decisions: CrowdsecDecision[]; alerts: CrowdsecAlert[]; error: string | null };
  services: ServiceState[];
  logs: { available: boolean; lines: string[]; error: string | null };
};

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function asBool(v: unknown, dflt: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (v == null || v === "") return dflt;
  const s = String(v).trim().toLowerCase();
  if (s === "1" || s === "true" || s === "yes" || s === "on") return true;
  if (s === "0" || s === "false" || s === "no" || s === "off") return false;
  return dflt;
}
function asNum(v: unknown, dflt = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}
function asStr(v: unknown, dflt = ""): string {
  return typeof v === "string" ? v : v == null ? dflt : String(v);
}
function asStrArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => asStr(x)).filter((x) => x !== "");
}

function readDecision(v: unknown): CrowdsecDecision | null {
  const rec = asRecord(v);
  if (!rec) return null;
  const ip = asStr(rec.ip);
  if (!ip) return null;
  return {
    id: asNum(rec.id),
    ip,
    scope: asStr(rec.scope, "ip"),
    reason: asStr(rec.reason),
    action: asStr(rec.action, "ban"),
    source: asStr(rec.source),
    country: asStr(rec.country),
    events: asNum(rec.events),
    expiration: asStr(rec.expiration),
    createdAt: asStr(rec.createdAt ?? rec.created_at),
  };
}

function readAlert(v: unknown): CrowdsecAlert | null {
  const rec = asRecord(v);
  if (!rec) return null;
  const ip = asStr(rec.ip);
  if (!ip) return null;
  return {
    id: asNum(rec.id),
    ip,
    reason: asStr(rec.reason),
    country: asStr(rec.country),
    as: asStr(rec.as),
    decisions: asStrArray(rec.decisions),
    events: asNum(rec.events),
    createdAt: asStr(rec.createdAt ?? rec.created_at),
  };
}

function readService(v: unknown): ServiceState | null {
  const rec = asRecord(v);
  if (!rec) return null;
  const name = asStr(rec.name);
  if (!name) return null;
  const state = asStr(rec.state, "unknown").toLowerCase();
  return {
    name,
    state:
      state === "active" || state === "inactive" || state === "failed" || state === "activating" || state === "deactivating"
        ? state
        : "unknown",
  };
}

export function readServerStatus(json: unknown): ServerStatus | null {
  const rec = asRecord(json);
  if (!rec) return null;
  const res = asRecord(rec.resources);
  const mem = asRecord(res?.memory);
  const cpu = asRecord(res?.cpu);
  const disk = asRecord(res?.disk);
  const cs = asRecord(rec.crowdsec);
  const logs = asRecord(rec.logs);
  const memTotal = asNum(mem?.total);
  const memFree = asNum(mem?.free);
  const memUsed = asNum(mem?.used, Math.max(0, memTotal - memFree));
  const diskTotal = asNum(disk?.total);
  const diskFree = asNum(disk?.free);
  const diskUsed = asNum(disk?.used, Math.max(0, diskTotal - diskFree));
  return {
    at: asNum(rec.at),
    uptimeSec: asNum(rec.uptimeSec),
    node: asStr(rec.node),
    version: asStr(rec.version),
    commit: asStr(rec.commit),
    memory: { total: memTotal, free: memFree, used: memUsed, usedPct: asNum(mem?.usedPct) },
    cpu: {
      cores: asNum(cpu?.cores),
      load1: asNum(cpu?.load1),
      load5: asNum(cpu?.load5),
      load15: asNum(cpu?.load15),
    },
    disk: {
      available: asBool(disk?.available, diskTotal > 0),
      total: diskTotal,
      free: diskFree,
      used: diskUsed,
      usedPct: asNum(disk?.usedPct),
      reason: asStr(disk?.reason),
    },
    crowdsec: {
      available: asBool(cs?.available, false),
      decisions: Array.isArray(cs?.decisions) ? cs.decisions.map(readDecision).filter((d): d is CrowdsecDecision => !!d) : [],
      alerts: Array.isArray(cs?.alerts) ? cs.alerts.map(readAlert).filter((a): a is CrowdsecAlert => !!a) : [],
      error: typeof cs?.error === "string" && cs.error ? cs.error : null,
    },
    services: Array.isArray(rec.services) ? rec.services.map(readService).filter((s): s is ServiceState => !!s) : [],
    logs: {
      available: asBool(logs?.available, false),
      lines: asStrArray(logs?.lines).slice(0, 100),
      error: typeof logs?.error === "string" && logs.error ? logs.error : null,
    },
  };
}

/** 服务状态中文显示。 */
export function serviceStateLabel(state: string): string {
  if (state === "active") return "运行中";
  if (state === "inactive") return "已停止";
  if (state === "failed") return "失败";
  if (state === "activating") return "启动中";
  if (state === "deactivating") return "停止中";
  return "未知";
}
