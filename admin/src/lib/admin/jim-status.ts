// JuggleIM 状态：服务端 GET /api/admin/jim/status 的返回归一化。
// 只做字段提取与默认值，任何缺字段/异形都收敛成安全默认值，不抛错。
// 密钥不在这个接口的返回里，这里也不处理密钥。

export type JimConversation = {
  novaConvId: string;
  jimConverId: string;
  jimGroupId: string | null;
  kind: string;
  e2ee: boolean;
  enabled: boolean;
  migratedAt: number | null;
};

export type JimRequiredSetting = {
  key: string;
  want: string | boolean | number;
  why: string;
};

export type JimStatus = {
  configured: boolean;
  mode: string; // off / pilot / on
  appKey: string;
  wsUrl: string | null;
  apiBase: string | null;
  mapsReady: boolean;
  mappedConversations: number;
  mappedMessages: number;
  sent: number;
  failed: number;
  imported: number;
  recalled: number;
  markedRead: number;
  lastError: string | null;
  lastOkAt: number | null;
  reachable: boolean | null; // health 探查结果；null = 未配置/未测
  healthError: string | null;
  conversations: JimConversation[];
  requiredServerSettings: JimRequiredSetting[];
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

function readConversation(v: unknown): JimConversation | null {
  const rec = asRecord(v);
  if (!rec) return null;
  const id = asStr(rec.novaConvId ?? rec.nova_conv_id);
  if (!id) return null;
  return {
    novaConvId: id,
    jimConverId: asStr(rec.jimConverId ?? rec.jim_conver_id),
    jimGroupId: typeof rec.jimGroupId === "string" && rec.jimGroupId ? rec.jimGroupId : typeof rec.jim_group_id === "string" && rec.jim_group_id ? rec.jim_group_id : null,
    kind: asStr(rec.kind, "dm"),
    e2ee: asBool(rec.e2ee, false),
    enabled: asBool(rec.enabled, true),
    migratedAt: rec.migratedAt != null && Number.isFinite(Number(rec.migratedAt)) ? Number(rec.migratedAt) : rec.migrated_at != null && Number.isFinite(Number(rec.migrated_at)) ? Number(rec.migrated_at) : null,
  };
}

function readRequiredSetting(v: unknown): JimRequiredSetting | null {
  const rec = asRecord(v);
  if (!rec || typeof rec.key !== "string" || !rec.key) return null;
  const want = rec.want;
  return {
    key: rec.key,
    want: typeof want === "boolean" || typeof want === "number" || typeof want === "string" ? want : String(want ?? ""),
    why: asStr(rec.why),
  };
}

export function readJimStatus(json: unknown): JimStatus | null {
  const rec = asRecord(json);
  if (!rec) return null;
  const mode = asStr(rec.mode, "off");
  return {
    configured: asBool(rec.configured, false),
    mode: mode === "pilot" || mode === "on" || mode === "off" ? mode : "off",
    appKey: asStr(rec.appKey ?? rec.app_key),
    wsUrl: typeof rec.wsUrl === "string" && rec.wsUrl ? rec.wsUrl : null,
    apiBase: typeof rec.apiBase === "string" && rec.apiBase ? rec.apiBase : null,
    mapsReady: asBool(rec.mapsReady, false),
    mappedConversations: asNum(rec.mappedConversations),
    mappedMessages: asNum(rec.mappedMessages),
    sent: asNum(rec.sent),
    failed: asNum(rec.failed),
    imported: asNum(rec.imported),
    recalled: asNum(rec.recalled),
    markedRead: asNum(rec.markedRead),
    lastError: typeof rec.lastError === "string" && rec.lastError ? rec.lastError : null,
    lastOkAt: rec.lastOkAt != null && Number.isFinite(Number(rec.lastOkAt)) ? Number(rec.lastOkAt) : null,
    reachable: rec.reachable == null ? null : asBool(rec.reachable, false),
    healthError: typeof rec.healthError === "string" && rec.healthError ? rec.healthError : null,
    conversations: Array.isArray(rec.conversations) ? rec.conversations.map(readConversation).filter((c): c is JimConversation => !!c) : [],
    requiredServerSettings: Array.isArray(rec.requiredServerSettings) ? rec.requiredServerSettings.map(readRequiredSetting).filter((s): s is JimRequiredSetting => !!s) : [],
  };
}
