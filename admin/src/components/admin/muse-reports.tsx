import { useEffect, useState } from "react";
import { useAdmin } from "@/lib/admin/store";
import { museReportsApi } from "@/lib/admin/ai-api";
import {
  MUSE_REPORT_MODULES, formatMuseReportTime, statusLabel, validateMuseReportDraft,
  validateMuseReply, type MuseReport,
} from "@/lib/admin/muse-reports";
import { DataHint, EmptyState, Field, inputClass, Pill, PrimaryButton, Screen, Seg, Sheet } from "./ui";
import { hapticLight } from "@/lib/admin/native";
import { sanitizeText } from "@/lib/admin/sanitize";

type Tab = "all" | "open" | "done";

const TAB_OPTIONS: { id: Tab; label: string }[] = [
  { id: "open", label: "未处理" },
  { id: "all", label: "全部" },
  { id: "done", label: "已处理" },
];

function statusTone(status: string): "warn" | "ok" | "muted" {
  if (status === "done") return "muted";
  if (status === "read") return "ok";
  return "warn";
}

export function MuseReportsScreen() {
  const back = useAdmin((s) => s.back);
  const flash = useAdmin((s) => s.flash);
  const [tab, setTab] = useState<Tab>("open");
  const [reports, setReports] = useState<MuseReport[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadMore, setLoadMore] = useState(false);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [module, setModule] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [current, setCurrent] = useState<MuseReport | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replyError, setReplyError] = useState("");
  const [replying, setReplying] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  async function refresh(status: Tab, cursor?: string | null) {
    if (cursor) setLoadMore(true);
    else setLoading(true);
    setError("");
    const r = await museReportsApi.list({
      status: status === "all" ? undefined : status,
      cursor: cursor || undefined,
      limit: 20,
    });
    if (cursor) setLoadMore(false);
    else setLoading(false);
    if (!r.ok) {
      setError(r.error || "加载失败");
      return;
    }
    setReports((prev) => (cursor ? [...prev, ...r.data.reports] : r.data.reports));
    setNextCursor(r.data.nextCursor);
  }

  useEffect(() => {
    refresh(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function submit() {
    const errs = validateMuseReportDraft({ title, description, module, steps });
    if (errs.length) {
      setFormError(errs[0]);
      return;
    }
    setFormError("");
    setSubmitting(true);
    const r = await museReportsApi.submit({ title, description, module, steps });
    setSubmitting(false);
    if (!r.ok) {
      setFormError(r.error || "提交失败");
      return;
    }
    setTitle("");
    setModule("");
    setDescription("");
    setSteps("");
    setShowForm(false);
    hapticLight();
    flash("已记录");
    refresh(tab);
  }

  async function openDetail(id: string) {
    setDetailLoading(true);
    const r = await museReportsApi.get(id);
    setDetailLoading(false);
    if (!r.ok) {
      flash(r.error || "打开失败");
      return;
    }
    setCurrent(r.data.report);
    setReplyText("");
    setReplyError("");
  }

  async function sendReply() {
    if (!current) return;
    const err = validateMuseReply(replyText);
    if (err) {
      setReplyError(err);
      return;
    }
    setReplyError("");
    setReplying(true);
    const r = await museReportsApi.reply(current.id, replyText.trim());
    setReplying(false);
    if (!r.ok) {
      setReplyError(r.error || "发送失败");
      return;
    }
    setCurrent(r.data.report);
    setReplyText("");
    hapticLight();
    refresh(tab);
  }

  async function changeStatus(status: "read" | "done") {
    if (!current) return;
    setStatusBusy(true);
    const r = await museReportsApi.setStatus(current.id, status);
    setStatusBusy(false);
    if (!r.ok) {
      flash(r.error || "修改失败");
      return;
    }
    setCurrent(r.data.report);
    hapticLight();
    flash(status === "done" ? "已标记为已处理" : "已重新打开");
    refresh(tab);
  }

  return (
    <Screen
      title="向慕斯报问题"
      onBack={back}
      right={
        <button type="button" className="h-11 px-2 text-[15px] text-primary" onClick={() => refresh(tab)}>
          刷新
        </button>
      }
    >
      <div className="px-4 pb-4 pt-3">
        <DataHint>
          慕斯不在管理端里实时在线：问题存在服务器上，慕斯来查的时候会在下面回复；
          有新回复时下次打开就能看到。
        </DataHint>
        <div className="mt-3">
          <PrimaryButton onClick={() => setShowForm((v) => !v)}>
            {showForm ? "收起上报表单" : "＋ 报一个新问题"}
          </PrimaryButton>
        </div>
        {showForm && (
          <div className="mt-3 rounded-2xl border border-line bg-surface p-3">
            <Field label="问题标题（必填，最多 100 字）">
              <input
                className={inputClass}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="一句话说清是什么问题"
                maxLength={120}
              />
            </Field>
            <Field label="出的页面 / 模块（可选）">
              <select className={inputClass} value={module} onChange={(e) => setModule(e.target.value)}>
                <option value="">不选</option>
                {MUSE_REPORT_MODULES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="问题描述（必填）">
              <textarea
                className="min-h-24 w-full rounded-xl border border-line bg-subtle px-3 py-2 text-[16px] outline-none focus:border-primary"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="发生了什么？哪里不对？"
              />
            </Field>
            <Field label="复现步骤（可选）">
              <textarea
                className="min-h-16 w-full rounded-xl border border-line bg-subtle px-3 py-2 text-[16px] outline-none focus:border-primary"
                value={steps}
                onChange={(e) => setSteps(e.target.value)}
                placeholder="比如：1. 打开管理端 2. 点 AI 内部账号 3. …"
              />
            </Field>
            <DataHint>不要在里面写密码、密钥、Token——提交前系统会检查，带密钥的内容会被拒绝。</DataHint>
            {formError && <p className="mt-2 text-[13px] text-danger">{sanitizeText(formError)}</p>}
            <div className="mt-3">
              <PrimaryButton onClick={submit} disabled={submitting}>
                {submitting ? "提交中…" : "提交给慕斯"}
              </PrimaryButton>
            </div>
          </div>
        )}
      </div>
      <Seg
        value={tab}
        options={TAB_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
        onChange={(id) => setTab(id as Tab)}
      />
      <div className="px-4 pb-4 pt-3">
        {error && <p className="mb-3 text-[13px] text-danger">{sanitizeText(error)}</p>}
        {loading ? (
          <p className="py-6 text-center text-[13px] text-muted">加载中…</p>
        ) : reports.length === 0 ? (
          <EmptyState title="还没有上报的问题" hint="点上面的「报一个新问题」。" />
        ) : (
          <div className="space-y-2">
            {reports.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => openDetail(r.id)}
                className="block w-full rounded-2xl border border-line bg-surface p-3 text-left"
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{sanitizeText(r.title)}</span>
                  <Pill tone={statusTone(r.status)}>{statusLabel(r.status)}</Pill>
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] text-muted">{sanitizeText(r.description)}</p>
                <p className="mt-1 text-[12px] text-muted">
                  {r.module ? `${sanitizeText(r.module)} · ` : ""}
                  {formatMuseReportTime(r.createdAt)}
                  {r.replyCount > 0 ? ` · ${r.replyCount} 条回复` : ""}
                </p>
              </button>
            ))}
            {nextCursor && (
              <PrimaryButton onClick={() => refresh(tab, nextCursor)} disabled={loadMore}>
                {loadMore ? "加载中…" : "加载更多"}
              </PrimaryButton>
            )}
          </div>
        )}
      </div>
      <Sheet open={!!current} title={current ? current.title : ""} onClose={() => setCurrent(null)}>
        {detailLoading ? (
          <p className="py-6 text-center text-[13px] text-muted">加载中…</p>
        ) : current ? (
          <div className="pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={statusTone(current.status)}>{statusLabel(current.status)}</Pill>
              {current.module && <span className="text-[12px] text-muted">{sanitizeText(current.module)}</span>}
              <span className="text-[12px] text-muted">{formatMuseReportTime(current.createdAt)}</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-[14px]">{sanitizeText(current.description)}</p>
            {current.steps && (
              <div className="mt-2 rounded-xl bg-subtle p-3">
                <p className="text-[12px] font-semibold text-muted">复现步骤</p>
                <p className="mt-1 whitespace-pre-wrap text-[13px]">{sanitizeText(current.steps)}</p>
              </div>
            )}
            <p className="mb-2 mt-4 text-[13px] font-semibold">对话记录</p>
            <div className="nova-scroll max-h-[40dvh] space-y-2 overflow-y-auto pr-1">
              {(current.replies || []).length === 0 ? (
                <p className="text-[13px] text-muted">还没有回复。</p>
              ) : (
                current.replies!.map((rep) => (
                  <div
                    key={rep.id}
                    className={rep.author === "muse" ? "rounded-xl bg-subtle p-3" : "rounded-xl border border-line p-3"}
                  >
                    <p className="text-[12px] font-semibold text-muted">
                      {rep.author === "muse" ? "慕斯" : "我"} · {formatMuseReportTime(rep.createdAt)}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-[14px]">{sanitizeText(rep.content)}</p>
                  </div>
                ))
              )}
            </div>
            <div className="mt-3">
              <textarea
                className="min-h-16 w-full rounded-xl border border-line bg-subtle px-3 py-2 text-[16px] outline-none focus:border-primary"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="继续追问慕斯…"
              />
              {replyError && <p className="mt-1 text-[13px] text-danger">{sanitizeText(replyError)}</p>}
              <div className="mt-2">
                <PrimaryButton onClick={sendReply} disabled={replying}>
                  {replying ? "发送中…" : "发送追问"}
                </PrimaryButton>
              </div>
              <div className="mt-2">
                {current.status === "done" ? (
                  <button
                    type="button"
                    className="h-11 w-full rounded-xl border border-line text-[15px] text-primary"
                    onClick={() => changeStatus("read")}
                    disabled={statusBusy}
                  >
                    重新打开
                  </button>
                ) : (
                  <button
                    type="button"
                    className="h-11 w-full rounded-xl border border-line text-[15px] text-primary"
                    onClick={() => changeStatus("done")}
                    disabled={statusBusy}
                  >
                    标记已处理
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Sheet>
    </Screen>
  );
}
