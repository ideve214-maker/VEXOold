/**
 * 管理端 2.1.4：向慕斯报问题（异步对话）。类型、纯函数和接口封装。
 * 不依赖 React / 浏览器，node --test 可以直接跑。
 *
 * 这不是即时聊天：慕斯的回复是来查的时候才写进数据库的，管理端只负责
 * 上报、看回复、继续追问；不要做“正在输入…”之类的假实时效果。
 */
export type MuseReportStatus = "new" | "read" | "done";
export type MuseReplyAuthor = "muse" | "user";
export type MuseReply = {
  id: number;
  author: MuseReplyAuthor;
  authorLabel: string;
  content: string;
  createdAt: number;
};
export type MuseReport = {
  id: string;
  title: string;
  description: string;
  module: string;
  steps: string;
  status: MuseReportStatus;
  queueStatus: "open" | "done";
  adminUsername: string;
  replyCount: number;
  lastReplyAt: number | null;
  createdAt: number;
  updatedAt: number;
  replies?: MuseReply[];
};
export type MuseReportDraft = { title: string; description: string; module: string; steps: string };

export const MUSE_REPORT_MODULES = ["用户端", "管理端", "服务端", "AI 账号", "其他"];

export const MUSE_REPORT_STATUS_LABEL: Record<MuseReportStatus, string> = {
  new: "待处理",
  read: "处理中",
  done: "已处理",
};
export function statusLabel(status: string): string {
  return (MUSE_REPORT_STATUS_LABEL as Record<string, string>)[status] || status;
}

export function formatMuseReportTime(t: number | null | undefined): string {
  if (!t) return "";
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return "";
  const p = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return p.format(d).replace(/\//g, "-");
}

// 与服务端 server/muse-reports.mjs 保持一致的密钥模式（客户端只做提示，服务端才真正拦截）。
const SECRET_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9]{16,}/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /(api[_-]?key|apikey|secret|password|passwd|pwd|private[_-]?key|access[_-]?token)\s*[:=]\s*['"]?\S{6,}/i,
];
export function looksLikeSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(text || ""));
}

export function validateMuseReportDraft(d: MuseReportDraft): string[] {
  const errs: string[] = [];
  const title = d.title.trim();
  if (!title) errs.push("请填写问题标题");
  else if ([...title].length > 100) errs.push("标题最多 100 字");
  const desc = d.description.trim();
  if (!desc) errs.push("请填写问题描述");
  else if ([...desc].length > 5000) errs.push("描述最多 5000 字");
  if ([...d.module.trim()].length > 40) errs.push("模块名过长");
  if ([...d.steps.trim()].length > 5000) errs.push("复现步骤最多 5000 字");
  if (looksLikeSecret(title + "\n" + desc + "\n" + d.steps)) errs.push("内容里可能有密码或密钥，请删掉再提交");
  return errs;
}

export function validateMuseReply(content: string): string | null {
  const c = content.trim();
  if (!c) return "请填写追问内容";
  if ([...c].length > 5000) return "追问最多 5000 字";
  if (looksLikeSecret(c)) return "内容里可能有密码或密钥，请删掉再提交";
  return null;
}

export function mapMuseReply(raw: unknown): MuseReply | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.content !== "string") return null;
  const author: MuseReplyAuthor = r.author === "muse" ? "muse" : "user";
  return {
    id: Number(r.id) || 0,
    author,
    authorLabel: author === "muse" ? "慕斯" : "管理员",
    content: r.content,
    createdAt: Number(r.createdAt) || 0,
  };
}

export function mapMuseReport(raw: unknown): MuseReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.title !== "string") return null;
  const status: MuseReportStatus =
    r.status === "new" || r.status === "read" || r.status === "done" ? r.status : "new";
  const replies = Array.isArray(r.replies)
    ? r.replies.map(mapMuseReply).filter((x): x is MuseReply => x !== null)
    : undefined;
  return {
    id: r.id,
    title: r.title,
    description: typeof r.description === "string" ? r.description : "",
    module: typeof r.module === "string" ? r.module : "",
    steps: typeof r.steps === "string" ? r.steps : "",
    status,
    queueStatus: status === "done" ? "done" : "open",
    adminUsername: typeof r.adminUsername === "string" ? r.adminUsername : "",
    replyCount: Number.isFinite(Number(r.replyCount)) ? Number(r.replyCount) : replies ? replies.length : 0,
    lastReplyAt: r.lastReplyAt == null ? null : Number(r.lastReplyAt),
    createdAt: Number(r.createdAt) || 0,
    updatedAt: Number(r.updatedAt) || 0,
    replies,
  };
}

export type CallResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: number; code?: string };
export type CallFn = <T>(
  name: string,
  opts?: {
    method?: string;
    body?: unknown;
    params?: Record<string, string>;
    query?: Record<string, string | number | undefined>;
    timeoutMs?: number;
  },
) => Promise<CallResult<T>>;

export function makeMuseReportsApi(call: CallFn) {
  async function one<T>(p: Promise<CallResult<{ report: Record<string, unknown> }>>): Promise<CallResult<T>> {
    const r = await p;
    if (!r.ok) return r as CallResult<T>;
    const report = mapMuseReport(r.data.report);
    if (!report) return { ok: false, error: "服务器返回的数据不对", status: 200 };
    return { ok: true, data: { report } as T };
  }
  return {
    list: async (q: { status?: string; cursor?: string | null; limit?: number } = {}): Promise<
      CallResult<{ reports: MuseReport[]; nextCursor: string | null }>
    > => {
      const r = await call<{ reports: Record<string, unknown>[]; nextCursor: number | null }>(
        "adminMuseReports",
        { query: { status: q.status || undefined, cursor: q.cursor || undefined, limit: q.limit ?? 20 } },
      );
      if (!r.ok) return r;
      const reports = Array.isArray(r.data.reports)
        ? r.data.reports.map(mapMuseReport).filter((x): x is MuseReport => x !== null)
        : [];
      return { ok: true, data: { reports, nextCursor: r.data.nextCursor == null ? null : String(r.data.nextCursor) } };
    },
    get: (id: string) =>
      one<{ report: MuseReport }>(call("adminMuseReport", { params: { id } })),
    submit: (draft: MuseReportDraft) =>
      one<{ report: MuseReport }>(
        call("adminMuseReports", {
          method: "POST",
          body: {
            title: draft.title.trim(),
            description: draft.description.trim(),
            module: draft.module.trim(),
            steps: draft.steps.trim(),
          },
        }),
      ),
    reply: (id: string, content: string) =>
      one<{ report: MuseReport }>(
        call("adminMuseReportReplies", { method: "POST", params: { id }, body: { content } }),
      ),
    setStatus: (id: string, status: MuseReportStatus) =>
      one<{ report: MuseReport }>(
        call("adminMuseReportStatus", { method: "POST", params: { id }, body: { status } }),
      ),
  };
}
