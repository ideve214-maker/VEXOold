import { useState } from "react";
import { apiRequest, readErrorMessage } from "@/lib/admin/backend";
import { useAdmin } from "@/lib/admin/store";
import { Card } from "./marketing";
import { Field, inputClass, PrimaryButton, Screen, Seg } from "./ui";

/** 时尚都市游戏管理：管理页内入口。先接已实现的 3 个管理端接口。 */

const GRANT_MAX = 100000;
const ROUND_DAYS_DEFAULT = 4;
const SERIES_CAP_DEFAULT = 3;

const BOARDS = [
  { id: "mall", label: "商场榜" },
  { id: "popularity", label: "人气榜" },
  { id: "income", label: "收益榜" },
  { id: "friends", label: "好友榜" },
] as const;

/** 系列列表与服务端 seriesConfig 同步；服务端出系列一览读口后改从接口取。 */
const SERIES = [
  { id: "zhiyeliren", label: "职业丽人" },
  { id: "zhixingganlian", label: "知性干练" },
  { id: "mingyanhuagui", label: "明艳华贵" },
  { id: "qingchunhuoli", label: "青春活力" },
  { id: "shangwujingying", label: "商务精英" },
  { id: "zhixingxuezhe", label: "知性学者" },
  { id: "xiuxianjietou", label: "休闲街头" },
  { id: "jiangxinzhiren", label: "匠心职人" },
  { id: "guofeng", label: "国风" },
  { id: "kusayese", label: "酷飒夜色" },
  { id: "cuicanxingguang", label: "璀璨星光" },
  { id: "shenshilifu", label: "绅士礼服" },
  { id: "kushuaijietou", label: "酷帅街头" },
  { id: "yangguangxingnan", label: "阳光型男" },
] as const;

const SERIES_STATUS = [
  { id: "upcoming", label: "待开始" },
  { id: "active", label: "进行中" },
  { id: "ended", label: "已结束" },
] as const;

const PENDING = [
  "礼包码",
  "数据看板",
  "数值配置",
  "排行榜奖励配置",
  "玩家管理",
  "封禁",
  "公告",
  "给道具与补偿",
] as const;

function rec(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}
function fmtTime(ms: number | null): string {
  if (ms == null) return "服务器默认";
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? "服务器默认" : d.toLocaleString("zh-CN", { hour12: false });
}
function fmtNum(n: number | null): string {
  return n == null ? "—" : n.toLocaleString("zh-CN");
}
function newIdemKey(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
function toMs(v: string): number | null {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

function GrantForm() {
  const flash = useAdmin((s) => s.flash);
  const [userId, setUserId] = useState("");
  const [currency, setCurrency] = useState<"vb" | "diamond">("vb");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState<{ userId: number; currency: string; amount: number; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ granted: number; currency: string; vb: number | null; diamond: number | null } | null>(null);

  const submit = () => {
    const uid = Number(userId);
    if (!/^\d+$/.test(userId.trim()) || !Number.isInteger(uid) || uid <= 0) { setErr("用户 ID 须为正整数"); return; }
    const n = Number(amount);
    if (!/^\d+$/.test(amount.trim()) || !Number.isInteger(n) || n < 1 || n > GRANT_MAX) { setErr(`数量须为 1–${GRANT_MAX} 的整数`); return; }
    if (note.length > 200) { setErr("备注最多 200 字"); return; }
    setErr("");
    setConfirm({ userId: uid, currency, amount: n, note });
  };

  const doGrant = async () => {
    if (!confirm) return;
    setBusy(true);
    const r = await apiRequest("adminGameVbGrant", {
      method: "POST",
      body: { user_id: confirm.userId, amount: confirm.amount, currency: confirm.currency, note: confirm.note, idem_key: newIdemKey() },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "发放失败")); return; }
    const body = rec(r.json);
    const balances = body ? rec(body.balances) : null;
    setResult({
      granted: num(body?.granted) ?? 0,
      currency: str(body?.currency) ?? confirm.currency,
      vb: balances ? num(balances.vb) : null,
      diamond: balances ? num(balances.diamond) : null,
    });
    setConfirm(null);
    setAmount("");
    setNote("");
    flash("已发放");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">VB 与钻石只能官方发放。单次上限 {GRANT_MAX.toLocaleString("zh-CN")}。</p>
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Field label="用户 ID">
            <input className={inputClass} type="text" inputMode="numeric" value={userId} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="数字用户 ID" enterKeyHint="next" onChange={(e) => { setUserId(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="发放种类">
            <Seg value={currency} options={[{ id: "vb", label: "VB" }, { id: "diamond", label: "钻石" }]} onChange={(id) => setCurrency(id as "vb" | "diamond")} />
          </Field>
          <Field label={`数量（1–${GRANT_MAX.toLocaleString("zh-CN")}）`}>
            <input className={inputClass} type="text" inputMode="numeric" value={amount} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="发放数量" enterKeyHint="next" onChange={(e) => { setAmount(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="备注（可选，最多 200 字）">
            <input className={inputClass} type="text" value={note} maxLength={200} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="发放原因" enterKeyHint="done" onChange={(e) => { setNote(e.target.value); setErr(""); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在发放…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对发放内容</p>
          <p className="text-[13px] leading-5 text-muted">用户 ID：{confirm.userId}</p>
          <p className="text-[13px] leading-5 text-muted">发放：{confirm.currency === "vb" ? "VB" : "钻石"} × {fmtNum(confirm.amount)}</p>
          {confirm.note && <p className="text-[13px] leading-5 text-muted">备注：{confirm.note}</p>}
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doGrant()}>{busy ? "正在发放…" : "确认发放"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">已发放 {result.currency === "vb" ? "VB" : "钻石"} × {fmtNum(result.granted)}</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">该用户当前 VB：{fmtNum(result.vb)}；钻石：{fmtNum(result.diamond)}</p>
        </Card>
      )}
    </div>
  );
}

function RoundForm() {
  const flash = useAdmin((s) => s.flash);
  const [boards, setBoards] = useState<string[]>(BOARDS.map((b) => b.id));
  const [days, setDays] = useState(String(ROUND_DAYS_DEFAULT));
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [confirm, setConfirm] = useState<{ boards: string[]; durationDays: number; startsAt: number | null; endsAt: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ id: number | null; boards: string[]; startsAt: number | null; endsAt: number | null; status: string | null } | null>(null);

  const toggleBoard = (id: string) => {
    setBoards((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setErr("");
    setResult(null);
  };

  const submit = () => {
    if (boards.length === 0) { setErr("至少选一个榜"); return; }
    const d = Number(days);
    if (!/^\d+$/.test(days.trim()) || !Number.isInteger(d) || d <= 0) { setErr("天数须为正整数"); return; }
    const s = toMs(startsAt);
    const e = toMs(endsAt);
    if (startsAt && s == null) { setErr("开始时间格式不正确"); return; }
    if (endsAt && e == null) { setErr("结束时间格式不正确"); return; }
    if (s != null && e != null && e <= s) { setErr("结束时间须晚于开始时间"); return; }
    if (s == null && e != null && e <= Date.now()) { setErr("结束时间须在未来"); return; }
    setErr("");
    setConfirm({ boards, durationDays: d, startsAt: s, endsAt: e });
  };

  const doStart = async () => {
    if (!confirm) return;
    setBusy(true);
    const body: Record<string, unknown> = { boards: confirm.boards, duration_days: confirm.durationDays };
    if (confirm.startsAt != null) body.starts_at = confirm.startsAt;
    if (confirm.endsAt != null) body.ends_at = confirm.endsAt;
    const r = await apiRequest("adminGameLeaderboardStartRound", { method: "POST", body, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "开轮失败")); return; }
    const round = rec(rec(r.json)?.round);
    setResult({
      id: round ? num(round.id) : null,
      boards: Array.isArray(round?.boards) ? (round.boards as unknown[]).map(String) : confirm.boards,
      startsAt: round ? num(round.starts_at) : null,
      endsAt: round ? num(round.ends_at) : null,
      status: round ? str(round.status) : null,
    });
    setConfirm(null);
    flash("轮次已开启");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">一轮默认 {ROUND_DAYS_DEFAULT} 天。同一时间只能有一个进行中的轮次。</p>
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Field label="榜单">
            <div className="flex flex-wrap gap-2">
              {BOARDS.map((b) => (
                <button key={b.id} type="button" aria-pressed={boards.includes(b.id)} onClick={() => toggleBoard(b.id)}
                  className={`h-9 rounded-full px-3 text-[13px] ${boards.includes(b.id) ? "bg-primary text-on-primary" : "bg-subtle text-fg"}`}>
                  {b.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="天数">
            <input className={inputClass} type="text" inputMode="numeric" value={days} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              enterKeyHint="next" onChange={(e) => { setDays(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="开始时间（不填为现在）">
            <input className={inputClass} type="datetime-local" value={startsAt}
              onChange={(e) => { setStartsAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="结束时间（不填为开始 + 天数）">
            <input className={inputClass} type="datetime-local" value={endsAt}
              onChange={(e) => { setEndsAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在开启…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对轮次</p>
          <p className="text-[13px] leading-5 text-muted">榜单：{confirm.boards.map((id) => BOARDS.find((b) => b.id === id)?.label ?? id).join("、")}</p>
          <p className="text-[13px] leading-5 text-muted">天数：{confirm.durationDays}</p>
          <p className="text-[13px] leading-5 text-muted">开始：{fmtTime(confirm.startsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(confirm.endsAt)}</p>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doStart()}>{busy ? "正在开启…" : "确认开启"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">轮次已开启{result.id != null ? `（第 ${result.id} 轮）` : ""}</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">榜单：{result.boards.map((id) => BOARDS.find((b) => b.id === id)?.label ?? id).join("、")}</p>
          <p className="text-[13px] leading-5 text-muted">开始：{fmtTime(result.startsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(result.endsAt)}</p>
          {result.status && <p className="text-[13px] leading-5 text-muted">状态：{result.status}</p>}
        </Card>
      )}
    </div>
  );
}

function SeriesForm() {
  const flash = useAdmin((s) => s.flash);
  const [seriesId, setSeriesId] = useState<string>(SERIES[0].id);
  const [status, setStatus] = useState<"upcoming" | "active" | "ended">("upcoming");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [cap, setCap] = useState(String(SERIES_CAP_DEFAULT));
  const [confirm, setConfirm] = useState<{ seriesId: string; status: string; startsAt: number | null; endsAt: number | null; dailyCap: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ seriesId: string; status: string; startsAt: number | null; endsAt: number | null; dailyCap: number | null } | null>(null);

  const submit = () => {
    const c = Number(cap);
    if (!/^\d+$/.test(cap.trim()) || !Number.isInteger(c) || c < 1 || c > 10) { setErr("每日上限须为 1–10 的整数"); return; }
    const s = toMs(startsAt);
    const e = toMs(endsAt);
    if (startsAt && s == null) { setErr("开始时间格式不正确"); return; }
    if (endsAt && e == null) { setErr("结束时间格式不正确"); return; }
    if (s != null && e != null && e <= s) { setErr("结束时间须晚于开始时间"); return; }
    setErr("");
    setConfirm({ seriesId, status, startsAt: s, endsAt: e, dailyCap: c });
  };

  const doSave = async () => {
    if (!confirm) return;
    setBusy(true);
    const r = await apiRequest("adminGameSeriesEvent", {
      method: "POST",
      body: { series_id: confirm.seriesId, status: confirm.status, starts_at: confirm.startsAt, ends_at: confirm.endsAt, daily_cap: confirm.dailyCap },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "保存失败")); return; }
    const body = rec(r.json);
    setResult({
      seriesId: str(body?.series_id) ?? confirm.seriesId,
      status: str(body?.status) ?? confirm.status,
      startsAt: num(body?.starts_at),
      endsAt: num(body?.ends_at),
      dailyCap: num(body?.daily_cap),
    });
    setConfirm(null);
    flash("已保存");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">每日上限默认 {SERIES_CAP_DEFAULT}，范围 1–10。</p>
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Field label="系列">
            <select className={inputClass} value={seriesId} onChange={(e) => { setSeriesId(e.target.value); setErr(""); setResult(null); }}>
              {SERIES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </Field>
          <Field label="状态">
            <Seg value={status} options={SERIES_STATUS.map((s) => ({ id: s.id, label: s.label }))} onChange={(id) => setStatus(id as "upcoming" | "active" | "ended")} />
          </Field>
          <Field label="开始时间（可不填）">
            <input className={inputClass} type="datetime-local" value={startsAt}
              onChange={(e) => { setStartsAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="结束时间（可不填）">
            <input className={inputClass} type="datetime-local" value={endsAt}
              onChange={(e) => { setEndsAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="每日上限（1–10）">
            <input className={inputClass} type="text" inputMode="numeric" value={cap} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              enterKeyHint="done" onChange={(e) => { setCap(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在保存…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对系列活动</p>
          <p className="text-[13px] leading-5 text-muted">系列：{SERIES.find((s) => s.id === confirm.seriesId)?.label ?? confirm.seriesId}</p>
          <p className="text-[13px] leading-5 text-muted">状态：{SERIES_STATUS.find((s) => s.id === confirm.status)?.label ?? confirm.status}</p>
          <p className="text-[13px] leading-5 text-muted">开始：{fmtTime(confirm.startsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(confirm.endsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">每日上限：{confirm.dailyCap}</p>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doSave()}>{busy ? "正在保存…" : "确认保存"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">{SERIES.find((s) => s.id === result.seriesId)?.label ?? result.seriesId}：{SERIES_STATUS.find((s) => s.id === result.status)?.label ?? result.status}</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">开始：{fmtTime(result.startsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(result.endsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">每日上限：{result.dailyCap ?? "—"}</p>
        </Card>
      )}
    </div>
  );
}

function PendingList() {
  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">以下功能的管理端接口未定，接口一定下来再接。</p>
        <div className="mt-2 divide-y divide-line">
          {PENDING.map((label) => (
            <div key={label} className="flex items-center justify-between py-2.5">
              <span className="text-[15px]">{label}</span>
              <span className="text-[13px] text-muted">接口未定</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

type GameTab = "grant" | "round" | "series" | "other";

export function GameScreen() {
  const back = useAdmin((s) => s.back);
  const [tab, setTab] = useState<GameTab>("grant");
  return (
    <Screen title="游戏管理" onBack={back}>
      <Seg
        value={tab}
        options={[
          { id: "grant", label: "发放" },
          { id: "round", label: "排行榜轮次" },
          { id: "series", label: "系列活动" },
          { id: "other", label: "其他" },
        ]}
        onChange={(id) => setTab(id as GameTab)}
      />
      {tab === "grant" && <GrantForm />}
      {tab === "round" && <RoundForm />}
      {tab === "series" && <SeriesForm />}
      {tab === "other" && <PendingList />}
    </Screen>
  );
}
