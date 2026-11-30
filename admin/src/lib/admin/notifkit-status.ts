// notifkit 投递状态：服务端 GET /api/admin/notifkit/status 的返回归一化。
// 只做字段提取与默认值，任何缺字段/异形都收敛成安全默认值，不抛错。
// 密钥不在这个接口的返回里，这里也不处理密钥。

export type NotifkitLogRow = {
  taskId: string;
  templateId: string;
  channel: string;
  status: string;
  at: string;
};

export type NotifkitStatus = {
  configured: boolean;
  enabled: boolean;
  flagOn: boolean;
  url: string | null;
  template: string;
  channels: string[];
  sent: number;
  failed: number;
  lastError: string | null;
  lastOkAt: number | null;
  reachable: boolean | null; // health 探查结果；null = 未配置/未测
  healthError: string | null;
  queueDepths: { label: string; depth: number }[];
  logs: NotifkitLogRow[];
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
function asStrArr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => asStr(x)).filter(Boolean);
  if (typeof v === "string" && v.trim()) return v.split(",").map((s) => s.trim()).filter(Boolean);
  return [];
}

function readQueueDepths(body: unknown): { label: string; depth: number }[] {
  const rec = asRecord(body);
  if (!rec) return [];
  const src = asRecord(rec.queues) || asRecord(rec.streams) || asRecord(rec.queueDepths) || null;
  if (!src) return [];
  return Object.entries(src)
    .map(([label, depth]) => ({ label, depth: asNum(depth) }))
    .slice(0, 8);
}

function readLogRow(v: unknown): NotifkitLogRow | null {
  const rec = asRecord(v);
  if (!rec) return null;
  return {
    taskId: asStr(rec.taskId ?? rec.task_id ?? rec.id),
    templateId: asStr(rec.templateId ?? rec.template_id ?? rec.template),
    channel: asStr(rec.channel),
    status: asStr(rec.status ?? rec.state),
    at: asStr(rec.timestamp ?? rec.created_at ?? rec.createdAt ?? rec.at),
  };
}

export function readNotifkitStatus(json: unknown): NotifkitStatus | null {
  const rec = asRecord(json);
  if (!rec) return null;
  const health = asRecord(rec.health);
  const metrics = asRecord(rec.metrics);
  const logs = asRecord(rec.logs);
  const rows = logs && Array.isArray(logs.rows) ? logs.rows : [];
  const healthOk = health ? asBool(health.ok, false) : null;
  return {
    configured: asBool(rec.configured, false),
    enabled: asBool(rec.enabled, false),
    flagOn: asBool(rec.flagOn, true),
    url: typeof rec.url === "string" && rec.url ? rec.url : null,
    template: asStr(rec.template, "nova-notification"),
    channels: asStrArr(rec.channels),
    sent: asNum(rec.sent),
    failed: asNum(rec.failed),
    lastError: typeof rec.lastError === "string" && rec.lastError ? rec.lastError : null,
    lastOkAt: rec.lastOkAt != null && Number.isFinite(Number(rec.lastOkAt)) ? Number(rec.lastOkAt) : null,
    reachable: healthOk,
    healthError: health && typeof health.error === "string" && health.error ? health.error : null,
    queueDepths: metrics ? readQueueDepths(metrics.body ?? metrics) : [],
    logs: rows.map(readLogRow).filter((r): r is NotifkitLogRow => !!r),
  };
}
