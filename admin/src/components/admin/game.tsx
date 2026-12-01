import { useEffect, useState } from "react";
import { apiBinary, apiRequest, readErrorMessage } from "@/lib/admin/backend";
import { useAdmin } from "@/lib/admin/store";
import { Card } from "./marketing";
import { Field, inputClass, PrimaryButton, Screen, Seg } from "./ui";

/** 时尚都市游戏管理：管理页内入口。礼包码 #37–#40 按契约 V1.5 §A15 接；奖励档位 #42–#43 按 §A17 接；后端未实现前调了会报接口不存在。 */

const GRANT_MAX = 100000;
const ROUND_DAYS_DEFAULT = 4;
const SERIES_CAP_DEFAULT = 3;
const GIFT_DIAMOND_LIMIT = 500;
const GIFT_VB_LIMIT = 50;
const GIFT_PAGE_LIMIT = 50;
/** 奖励档位守门（契约 §A17）：含 VB 的档最大名次 ≤ 50；单档单人 VB ≤ 100，超了二次确认。 */
const REWARDS_VB_MAX_RANK = 50;
const REWARDS_TIER_VB_LIMIT = 100;

/** 奖励档位 V6 默认值（契约 §A17，已批；读口未实现时编辑器先按它填）。 */
const REWARDS_V6_PUBLIC = [
  { maxRank: 1, diamond: 500, lottery_ticket: 10, star_shard: 50, war_coin: 500, vb: 100, title: "商场之星" },
  { maxRank: 3, diamond: 300, lottery_ticket: 5, star_shard: 30, war_coin: 300, vb: 60 },
  { maxRank: 10, diamond: 100, lottery_ticket: 3, star_shard: 10, war_coin: 100, vb: 30 },
  { maxRank: 20, diamond: 50, lottery_ticket: 1, war_coin: 50, vb: 10 },
  { maxRank: 50, diamond: 50, lottery_ticket: 1, war_coin: 50, vb: 2 },
  { maxRank: 100, diamond: 50, lottery_ticket: 1, war_coin: 50 },
  { maxRank: 200, diamond: 30, lottery_ticket: 1, war_coin: 30 },
  { maxRank: 500, diamond: 20, war_coin: 20 },
  { maxRank: 1000, diamond: 10, war_coin: 10 },
];
const REWARDS_V6_FRIENDS = [
  { maxRank: 1, diamond: 100, lottery_ticket: 3, vb: 100 },
  { maxRank: 3, diamond: 50, lottery_ticket: 2, vb: 60 },
  { maxRank: 10, diamond: 20, lottery_ticket: 1, vb: 30 },
  { maxRank: 20, vb: 10 },
  { maxRank: 50, vb: 2 },
  { maxRank: 100, diamond: 10 },
  { maxRank: 1000, cash: 5000 },
];
const REWARDS_V6_BEYOND_PUBLIC_CASH = 10000;
const REWARDS_V6_BEYOND_FRIENDS_CASH = 1000;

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
  "数据看板",
  "数值配置",
  "玩家管理",
  "封禁",
  "公告",
  "给道具与补偿",
] as const;

const GIFT_STATUS = [
  { id: "", label: "全部" },
  { id: "active", label: "生效中" },
  { id: "invalidated", label: "已作废" },
  { id: "expired", label: "已过期" },
] as const;

function giftStatusLabel(s: string | null): string {
  if (s === "active") return "生效中";
  if (s === "invalidated") return "已作废";
  if (s === "expired") return "已过期";
  return s ?? "—";
}

function fmtRewards(v: unknown): string {
  const r = rec(v);
  if (!r) return "—";
  const parts: string[] = [];
  const cash = num(r.cash);
  if (cash != null && cash > 0) parts.push(`钞票 ×${fmtNum(cash)}`);
  const diamond = num(r.diamond);
  if (diamond != null && diamond > 0) parts.push(`钻石 ×${fmtNum(diamond)}`);
  const vb = num(r.vb);
  if (vb != null && vb > 0) parts.push(`VB ×${fmtNum(vb)}`);
  const mats = rec(r.materials);
  if (mats) {
    for (const [k, q] of Object.entries(mats)) {
      const n = num(q);
      if (n != null && n > 0) parts.push(`${k} ×${fmtNum(n)}`);
    }
  }
  return parts.length > 0 ? parts.join("、") : "—";
}

function fmtExpiry(ms: number | null): string {
  return ms == null ? "永不过期" : fmtTime(ms);
}

/** 6 或 8 位，大写字母 + 数字，字母不含 O、I、L。 */
function validGiftCode(code: string): boolean {
  if (code.length !== 6 && code.length !== 8) return false;
  return /^[0-9A-Z]+$/.test(code) && !/[OIL]/.test(code);
}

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

type GiftMaterialRow = { key: string; qty: string };

type GiftCreateConfirm = {
  code: string;
  rewards: { cash?: number; diamond?: number; vb?: number; materials?: Record<string, number> };
  maxUses: number | null;
  perUserLimit: number;
  expiresAt: number | null;
  note: string;
  overLimit: boolean;
};

function GiftCodeForm({ onCreated }: { onCreated: () => void }) {
  const flash = useAdmin((s) => s.flash);
  const [code, setCode] = useState("");
  const [cash, setCash] = useState("");
  const [diamond, setDiamond] = useState("");
  const [vb, setVb] = useState("");
  const [materials, setMaterials] = useState<GiftMaterialRow[]>([]);
  const [maxUses, setMaxUses] = useState("");
  const [perUserLimit, setPerUserLimit] = useState("1");
  const [expiresAt, setExpiresAt] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState<GiftCreateConfirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ code: string; status: string | null } | null>(null);

  const parseNonNegInt = (v: string): number | null => {
    if (v.trim() === "") return 0;
    if (!/^\d+$/.test(v.trim())) return null;
    const n = Number(v);
    return Number.isInteger(n) ? n : null;
  };

  const submit = () => {
    const c = code.trim().toUpperCase();
    if (c !== "" && !validGiftCode(c)) { setErr("礼包码须为 6 位或 8 位，字母不含 O、I、L"); return; }
    const cashN = parseNonNegInt(cash);
    const diamondN = parseNonNegInt(diamond);
    const vbN = parseNonNegInt(vb);
    if (cashN == null || diamondN == null || vbN == null) { setErr("钞票、钻石、VB 须为非负整数"); return; }
    const mats: Record<string, number> = {};
    const seen = new Set<string>();
    for (const row of materials) {
      const k = row.key.trim();
      if (k === "" && row.qty.trim() === "") continue;
      if (k === "") { setErr("材料键不能为空"); return; }
      if (!/^\d+$/.test(row.qty.trim()) || Number(row.qty) <= 0) { setErr("材料数量须为正整数"); return; }
      if (seen.has(k)) { setErr("材料键重复"); return; }
      seen.add(k);
      mats[k] = Number(row.qty);
    }
    if (cashN === 0 && diamondN === 0 && vbN === 0 && Object.keys(mats).length === 0) { setErr("至少填一种奖励"); return; }
    let maxN: number | null = null;
    if (maxUses.trim() !== "") {
      if (!/^\d+$/.test(maxUses.trim()) || Number(maxUses) <= 0) { setErr("总兑换上限须为正整数"); return; }
      maxN = Number(maxUses);
    }
    if (!/^\d+$/.test(perUserLimit.trim()) || Number(perUserLimit) <= 0) { setErr("每人限兑次数须为正整数"); return; }
    const exp = toMs(expiresAt);
    if (expiresAt && exp == null) { setErr("过期时间格式不正确"); return; }
    if (note.length > 200) { setErr("备注最多 200 字"); return; }
    const rewards: GiftCreateConfirm["rewards"] = {};
    if (cashN > 0) rewards.cash = cashN;
    if (diamondN > 0) rewards.diamond = diamondN;
    if (vbN > 0) rewards.vb = vbN;
    if (Object.keys(mats).length > 0) rewards.materials = mats;
    setErr("");
    setConfirm({
      code: c,
      rewards,
      maxUses: maxN,
      perUserLimit: Number(perUserLimit),
      expiresAt: exp,
      note,
      overLimit: diamondN > GIFT_DIAMOND_LIMIT || vbN > GIFT_VB_LIMIT,
    });
  };

  const doCreate = async () => {
    if (!confirm) return;
    setBusy(true);
    const body: Record<string, unknown> = {
      rewards: confirm.rewards,
      per_user_limit: confirm.perUserLimit,
      idem_key: newIdemKey(),
    };
    if (confirm.code !== "") body.code = confirm.code;
    if (confirm.maxUses != null) body.max_uses = confirm.maxUses;
    if (confirm.expiresAt != null) body.expires_at = confirm.expiresAt;
    if (confirm.note !== "") body.note = confirm.note;
    if (confirm.overLimit) body.confirm_over_limit = true;
    const r = await apiRequest("adminGameGiftCodeCreate", { method: "POST", body, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "创建失败")); return; }
    const b = rec(r.json);
    setResult({ code: str(b?.code) ?? confirm.code, status: str(b?.status) });
    setConfirm(null);
    setCode("");
    setCash("");
    setDiamond("");
    setVb("");
    setMaterials([]);
    setMaxUses("");
    setExpiresAt("");
    setNote("");
    flash("礼包码已创建");
    onCreated();
  };

  const setMat = (i: number, patch: Partial<GiftMaterialRow>) => {
    setMaterials((prev) => prev.map((row, j) => (j === i ? { ...row, ...patch } : row)));
    setErr("");
    setResult(null);
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">6 位是通用码（永不过期），8 位是限时码（有过期）。不填码由服务端生成。单码单人钻石最多 500、VB 最多 50，超了要二次确认。</p>
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Field label="礼包码（不填由服务端生成）">
            <input className={inputClass} type="text" value={code} maxLength={8} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              placeholder="6 或 8 位，字母不含 O、I、L" enterKeyHint="next" onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(""); setResult(null); }} />
          </Field>
          <Field label="钞票">
            <input className={inputClass} type="text" inputMode="numeric" value={cash} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="不填为 0" enterKeyHint="next" onChange={(e) => { setCash(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label={`钻石（单码单人最多 ${GIFT_DIAMOND_LIMIT}）`}>
            <input className={inputClass} type="text" inputMode="numeric" value={diamond} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="不填为 0" enterKeyHint="next" onChange={(e) => { setDiamond(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label={`VB（单码单人最多 ${GIFT_VB_LIMIT}）`}>
            <input className={inputClass} type="text" inputMode="numeric" value={vb} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="不填为 0" enterKeyHint="next" onChange={(e) => { setVb(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="材料（键与背包同口径，如 lottery_ticket）">
            {materials.map((row, i) => (
              <div key={i} className="mb-2 flex gap-2">
                <input className={inputClass} type="text" value={row.key} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  placeholder="材料键" onChange={(e) => setMat(i, { key: e.target.value })} />
                <input className={`${inputClass} w-24 shrink-0`} type="text" inputMode="numeric" value={row.qty} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  placeholder="数量" onChange={(e) => setMat(i, { qty: e.target.value })} />
                <button type="button" className="h-11 w-11 shrink-0 rounded-full bg-subtle text-[15px] font-semibold" onClick={() => setMaterials((prev) => prev.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            {materials.length < 5 && (
              <button type="button" className="h-9 rounded-full bg-subtle px-3 text-[13px] font-semibold" onClick={() => setMaterials((prev) => [...prev, { key: "", qty: "" }])}>+ 加一种材料</button>
            )}
          </Field>
          <Field label="总兑换上限（不填为不限）">
            <input className={inputClass} type="text" inputMode="numeric" value={maxUses} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="全服总兑换次数" enterKeyHint="next" onChange={(e) => { setMaxUses(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="每人限兑次数">
            <input className={inputClass} type="text" inputMode="numeric" value={perUserLimit} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              enterKeyHint="next" onChange={(e) => { setPerUserLimit(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="过期时间（不填为永不过期）">
            <input className={inputClass} type="datetime-local" value={expiresAt}
              onChange={(e) => { setExpiresAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="备注（可选，最多 200 字）">
            <input className={inputClass} type="text" value={note} maxLength={200} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="建码原因" enterKeyHint="done" onChange={(e) => { setNote(e.target.value); setErr(""); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在创建…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对礼包码</p>
          <p className="text-[13px] leading-5 text-muted">礼包码：{confirm.code !== "" ? confirm.code : "服务端生成"}</p>
          <p className="text-[13px] leading-5 text-muted">奖励：{fmtRewards(confirm.rewards)}</p>
          <p className="text-[13px] leading-5 text-muted">总兑换上限：{confirm.maxUses != null ? fmtNum(confirm.maxUses) : "不限"}</p>
          <p className="text-[13px] leading-5 text-muted">每人限兑：{confirm.perUserLimit} 次</p>
          <p className="text-[13px] leading-5 text-muted">过期：{fmtExpiry(confirm.expiresAt)}</p>
          {confirm.note && <p className="text-[13px] leading-5 text-muted">备注：{confirm.note}</p>}
          {confirm.code.length === 8 && confirm.expiresAt == null && (
            <p className="text-[13px] leading-5 text-muted">8 位码不填过期时间，服务端默认 +30 天。</p>
          )}
          {confirm.code === "" && confirm.expiresAt != null && (
            <p className="text-[13px] leading-5 text-muted">不填码且填了过期时间，服务端生成 8 位限时码。</p>
          )}
          {confirm.code === "" && confirm.expiresAt == null && (
            <p className="text-[13px] leading-5 text-muted">不填码且不填过期时间，服务端生成 6 位通用码。</p>
          )}
          {confirm.overLimit && (
            <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">钻石或 VB 超过单码单人上限（钻石 {GIFT_DIAMOND_LIMIT}、VB {GIFT_VB_LIMIT}）。确认后会传 confirm_over_limit，服务端放行并记审计。</p>
          )}
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doCreate()}>{busy ? "正在创建…" : confirm.overLimit ? "确认创建（超限放行）" : "确认创建"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">礼包码已创建：{result.code}</p>
          {result.status && <p className="mt-1 text-[13px] leading-5 text-muted">状态：{giftStatusLabel(result.status)}</p>}
        </Card>
      )}
    </div>
  );
}

type GiftCodeRow = {
  code: string;
  rewards: unknown;
  maxUses: number | null;
  usedCount: number | null;
  perUserLimit: number | null;
  expiresAt: number | null;
  status: string | null;
};

function GiftCodeList({ listKey, onSelect }: { listKey: number; onSelect: (code: string) => void }) {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState<{ status: string; q: string }>({ status: "", q: "" });
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<GiftCodeRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async (f: { status: string; q: string }, off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameGiftCodeList", {
      query: { status: f.status, q: f.q, limit: GIFT_PAGE_LIMIT, offset: off },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const body = rec(r.json);
    const list = body && Array.isArray(body.codes) ? body.codes : [];
    setRows(list.map((item) => {
      const it = rec(item);
      return {
        code: it ? str(it.code) ?? "" : "",
        rewards: it?.rewards ?? null,
        maxUses: it ? num(it.max_uses) : null,
        usedCount: it ? num(it.used_count) : null,
        perUserLimit: it ? num(it.per_user_limit) : null,
        expiresAt: it ? num(it.expires_at) : null,
        status: it ? str(it.status) : null,
      };
    }).filter((row) => row.code !== ""));
    setTotal(body ? num(body.total) : null);
  };

  useEffect(() => {
    void load(applied, offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, offset, listKey]);

  const search = () => {
    setApplied({ status, q: q.trim() });
    setOffset(0);
  };

  const doExport = async () => {
    setBusy(true);
    setErr("");
    const r = await apiBinary("adminGameGiftCodeList", {
      query: { status: applied.status, q: applied.q, format: "csv" },
      timeoutMs: 30000,
    });
    setBusy(false);
    if (!r.ok || !r.blob) { setErr(r.error || "导出失败"); return; }
    const url = URL.createObjectURL(r.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gift-codes.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <form
          onSubmit={(e) => { e.preventDefault(); void search(); }}
        >
          <Field label="状态">
            <Seg value={status} options={GIFT_STATUS.map((s) => ({ id: s.id, label: s.label }))} onChange={(id) => setStatus(id)} />
          </Field>
          <Field label="按码搜索">
            <input className={inputClass} type="text" value={q} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              placeholder="输入码的一部分" enterKeyHint="search" onChange={(e) => setQ(e.target.value.toUpperCase())} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <div className="flex gap-2">
            <PrimaryButton type="submit" disabled={busy}>{busy ? "正在查询…" : "查询"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => void doExport()}>导出 CSV</button>
          </div>
        </form>
      </Card>
      <Card>
        <p className="text-[13px] leading-5 text-muted">
          {total != null ? `共 ${fmtNum(total)} 个码` : "礼包码列表"}{busy ? "（加载中…）" : ""}
        </p>
        <div className="mt-2 divide-y divide-line">
          {rows.length === 0 && !busy && <p className="py-2.5 text-[13px] text-muted">没有符合条件的礼包码。</p>}
          {rows.map((row) => (
            <button key={row.code} type="button" className="block w-full py-2.5 text-left" onClick={() => onSelect(row.code)}>
              <span className="block text-[15px] font-medium">{row.code}</span>
              <span className="block text-[13px] leading-5 text-muted">{fmtRewards(row.rewards)}</span>
              <span className="block text-[13px] leading-5 text-muted">
                已兑 {fmtNum(row.usedCount)}{row.maxUses != null ? ` / ${fmtNum(row.maxUses)}` : " / 不限"} · 每人 {row.perUserLimit ?? "—"} 次 · {fmtExpiry(row.expiresAt)} · {giftStatusLabel(row.status)}
              </span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy || offset === 0} onClick={() => setOffset((o) => Math.max(0, o - GIFT_PAGE_LIMIT))}>上一页</button>
          <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy || rows.length < GIFT_PAGE_LIMIT} onClick={() => setOffset((o) => o + GIFT_PAGE_LIMIT)}>下一页</button>
        </div>
      </Card>
    </div>
  );
}

function GiftCodeDetail({ code, onBack, onChanged }: { code: string; onBack: () => void; onChanged: () => void }) {
  const flash = useAdmin((s) => s.flash);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [claims, setClaims] = useState<Array<{ userId: number | null; nickname: string | null; claimedAt: number | null; channel: string | null }>>([]);
  const [claimsTotal, setClaimsTotal] = useState<number | null>(null);
  const [claimsOffset, setClaimsOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [invalidateConfirm, setInvalidateConfirm] = useState(false);
  const [invalidatedAt, setInvalidatedAt] = useState<number | null>(null);

  const load = async (off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameGiftCodeDetail", {
      params: { code },
      query: { limit: GIFT_PAGE_LIMIT, offset: off },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "加载失败")); return; }
    const body = rec(r.json);
    setDetail(body);
    const list = body && Array.isArray(body.claims) ? body.claims : [];
    setClaims(list.map((item) => {
      const it = rec(item);
      return {
        userId: it ? num(it.user_id) : null,
        nickname: it ? str(it.nickname) : null,
        claimedAt: it ? num(it.claimed_at) : null,
        channel: it ? str(it.channel) : null,
      };
    }));
    setClaimsTotal(body ? num(body.claims_total) : null);
  };

  useEffect(() => {
    void load(claimsOffset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, claimsOffset]);

  const doInvalidate = async () => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameGiftCodeInvalidate", {
      method: "POST",
      params: { code },
      body: { idem_key: newIdemKey() },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "作废失败")); return; }
    const body = rec(r.json);
    setInvalidatedAt(body ? num(body.invalidated_at) : null);
    setInvalidateConfirm(false);
    setDetail((prev) => (prev ? { ...prev, status: "invalidated" } : prev));
    flash("礼包码已作废");
    onChanged();
  };

  const status = detail ? str(detail.status) : null;

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[15px] font-medium">{code}</p>
        {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
        {detail ? (
          <div className="mt-1">
            <p className="text-[13px] leading-5 text-muted">奖励：{fmtRewards(detail.rewards)}</p>
            <p className="text-[13px] leading-5 text-muted">已兑 {fmtNum(num(detail.used_count))}{num(detail.max_uses) != null ? ` / ${fmtNum(num(detail.max_uses))}` : " / 不限"} · 每人 {num(detail.per_user_limit) ?? "—"} 次</p>
            <p className="text-[13px] leading-5 text-muted">过期：{fmtExpiry(num(detail.expires_at))}</p>
            <p className="text-[13px] leading-5 text-muted">状态：{giftStatusLabel(status)}</p>
            {str(detail.note) && <p className="text-[13px] leading-5 text-muted">备注：{str(detail.note)}</p>}
            <p className="text-[13px] leading-5 text-muted">创建：{str(detail.created_by) ?? "—"} · {fmtTime(num(detail.created_at))}</p>
          </div>
        ) : (
          <p className="mt-1 text-[13px] leading-5 text-muted">{busy ? "加载中…" : "未能加载详情。"}</p>
        )}
        {status === "active" && !invalidateConfirm && (
          <div className="mt-3">
            <button type="button" className="h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setInvalidateConfirm(true)}>作废此码</button>
          </div>
        )}
        {invalidateConfirm && (
          <div className="mt-3">
            <p role="alert" className="text-[13px] leading-5 text-danger">作废后失效、不可恢复，已兑换的不追回。确定作废 {code} 吗？</p>
            <div className="mt-3 flex gap-2">
              <PrimaryButton type="button" disabled={busy} onClick={() => void doInvalidate()}>{busy ? "正在作废…" : "确认作废"}</PrimaryButton>
              <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setInvalidateConfirm(false)}>取消</button>
            </div>
          </div>
        )}
        {invalidatedAt != null && (
          <p className="mt-2 text-[13px] leading-5 text-muted">已作废：{fmtTime(invalidatedAt)}</p>
        )}
        <div className="mt-3">
          <button type="button" className="h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" onClick={onBack}>返回列表</button>
        </div>
      </Card>
      <Card>
        <p className="text-[13px] leading-5 text-muted">兑换记录{claimsTotal != null ? `（共 ${fmtNum(claimsTotal)} 条）` : ""}</p>
        <div className="mt-2 divide-y divide-line">
          {claims.length === 0 && !busy && <p className="py-2.5 text-[13px] text-muted">暂无兑换记录。</p>}
          {claims.map((c, i) => (
            <div key={`${c.userId ?? "?"}-${c.claimedAt ?? i}`} className="py-2.5">
              <p className="text-[15px]">{c.nickname ?? "—"}</p>
              <p className="text-[13px] leading-5 text-muted">用户 ID：{fmtNum(c.userId)} · {fmtTime(c.claimedAt)}{c.channel ? ` · ${c.channel}` : ""}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy || claimsOffset === 0} onClick={() => setClaimsOffset((o) => Math.max(0, o - GIFT_PAGE_LIMIT))}>上一页</button>
          <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy || claims.length < GIFT_PAGE_LIMIT} onClick={() => setClaimsOffset((o) => o + GIFT_PAGE_LIMIT)}>下一页</button>
        </div>
      </Card>
    </div>
  );
}

function GiftCodeTab() {
  const [selected, setSelected] = useState<string | null>(null);
  const [listKey, setListKey] = useState(0);
  if (selected) {
    return <GiftCodeDetail code={selected} onBack={() => setSelected(null)} onChanged={() => setListKey((k) => k + 1)} />;
  }
  return (
    <>
      <GiftCodeForm onCreated={() => setListKey((k) => k + 1)} />
      <GiftCodeList listKey={listKey} onSelect={setSelected} />
    </>
  );
}

const REWARD_SCOPES: { id: string; label: string }[] = [
  { id: "all", label: "全部 4 榜" },
  { id: "mall", label: "商场榜" },
  { id: "popularity", label: "人气榜" },
  { id: "income", label: "收益榜" },
  { id: "friends", label: "好友榜" },
];

type RewardTierEdit = {
  maxRank: string;
  cash: string;
  diamond: string;
  lottery_ticket: string;
  star_shard: string;
  war_coin: string;
  vb: string;
  title: string;
};

function tierToEdit(t: unknown): RewardTierEdit {
  const r = rec(t) ?? {};
  const s = (v: unknown) => {
    const n = num(v);
    return n == null ? "" : String(n);
  };
  return {
    maxRank: s(r.maxRank),
    cash: s(r.cash),
    diamond: s(r.diamond),
    lottery_ticket: s(r.lottery_ticket),
    star_shard: s(r.star_shard),
    war_coin: s(r.war_coin),
    vb: s(r.vb),
    title: str(r.title) ?? "",
  };
}

function editToTier(e: RewardTierEdit): Record<string, unknown> {
  const out: Record<string, unknown> = { maxRank: Number(e.maxRank) };
  const put = (k: string, v: string) => {
    const n = Number(v);
    if (v.trim() !== "" && Number.isInteger(n) && n > 0) out[k] = n;
  };
  put("cash", e.cash);
  put("diamond", e.diamond);
  put("lottery_ticket", e.lottery_ticket);
  put("star_shard", e.star_shard);
  put("war_coin", e.war_coin);
  put("vb", e.vb);
  if (e.title.trim() !== "") out.title = e.title.trim();
  return out;
}

function tierRange(list: RewardTierEdit[], i: number): string {
  const prev = i === 0 ? 0 : Number(list[i - 1].maxRank);
  const to = Number(list[i].maxRank);
  if (!Number.isInteger(prev) || !Number.isInteger(to) || to <= prev) return "—";
  return prev + 1 === to ? `第 ${to} 名` : `第 ${prev + 1}–${to} 名`;
}

function tierVbTotal(list: RewardTierEdit[]): number {
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    const vb = Number(list[i].vb);
    const to = Number(list[i].maxRank);
    const from = i === 0 ? 1 : Number(list[i - 1].maxRank) + 1;
    if (Number.isInteger(vb) && vb > 0 && Number.isInteger(to) && Number.isInteger(from) && to >= from) total += vb * (to - from + 1);
  }
  return total;
}

function validateTiers(list: RewardTierEdit[]): { err: string; overLimit: boolean } {
  if (list.length === 0) return { err: "档位不能为空", overLimit: false };
  let overLimit = false;
  let prev = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!/^\d+$/.test(e.maxRank.trim())) return { err: `第 ${i + 1} 档最大名次须为正整数`, overLimit: false };
    const m = Number(e.maxRank);
    if (m <= prev) return { err: "档位最大名次须按名次递增", overLimit: false };
    const amounts: [string, string][] = [
      ["钞票", e.cash],
      ["钻石", e.diamond],
      ["抽奖券", e.lottery_ticket],
      ["星光碎片", e.star_shard],
      ["商战币", e.war_coin],
      ["VB", e.vb],
    ];
    for (const [label, v] of amounts) {
      if (v.trim() !== "" && !/^\d+$/.test(v.trim())) return { err: `第 ${i + 1} 档${label}须为非负整数`, overLimit: false };
    }
    const vb = e.vb.trim() === "" ? 0 : Number(e.vb);
    if (vb > 0 && m > REWARDS_VB_MAX_RANK) return { err: `含 VB 的档最大名次须 ≤ ${REWARDS_VB_MAX_RANK}`, overLimit: false };
    if (vb > REWARDS_TIER_VB_LIMIT) overLimit = true;
    prev = m;
  }
  if (Number(list[list.length - 1].maxRank) !== 1000) return { err: "末档最大名次须为 1000", overLimit: false };
  return { err: "", overLimit };
}

function fmtUpdated(v: unknown): string {
  if (v == null) return "未改过";
  if (typeof v === "number") return fmtTime(v);
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? v : fmtTime(t);
  }
  return "—";
}

function TierTable(props: {
  title: string;
  list: RewardTierEdit[];
  onChange: (next: RewardTierEdit[]) => void;
}) {
  const { title, list, onChange } = props;
  const update = (i: number, key: keyof RewardTierEdit, value: string) => {
    onChange(list.map((t, j) => (j === i ? { ...t, [key]: value } : t)));
  };
  const removeTier = (i: number) => {
    if (list.length <= 1) return;
    const next = list.filter((_, j) => j !== i);
    if (i > 0) next[i - 1] = { ...next[i - 1], maxRank: list[i].maxRank };
    onChange(next);
  };
  const addTier = () => {
    let widest = 0;
    let widestWidth = 0;
    for (let i = 0; i < list.length; i++) {
      const from = i === 0 ? 1 : Number(list[i - 1].maxRank) + 1;
      const to = Number(list[i].maxRank);
      if (Number.isInteger(from) && Number.isInteger(to) && to - from + 1 > widestWidth) {
        widest = i;
        widestWidth = to - from + 1;
      }
    }
    if (widestWidth < 2) return;
    const from = widest === 0 ? 1 : Number(list[widest - 1].maxRank) + 1;
    const mid = from + Math.floor(widestWidth / 2) - 1;
    const split: RewardTierEdit = { ...list[widest], maxRank: String(mid), title: "" };
    const next = [...list];
    next.splice(widest, 0, split);
    onChange(next);
  };
  return (
    <Card>
      <p className="text-[15px] font-medium">{title}</p>
      <p className="mt-1 text-[13px] leading-5 text-muted">每轮 VB 合计：{fmtNum(tierVbTotal(list))}</p>
      <div className="mt-3 space-y-3">
        {list.map((t, i) => (
          <div key={i} className="rounded-xl border border-line p-3">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-medium">{tierRange(list, i)}</span>
              {list.length > 1 && (
                <button type="button" className="text-[13px] text-muted" onClick={() => removeTier(i)}>删档</button>
              )}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Field label="到第几名">
                <input className={inputClass} inputMode="numeric" value={t.maxRank} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "maxRank", e.target.value)} />
              </Field>
              <Field label="称号（可空）">
                <input className={inputClass} value={t.title} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "title", e.target.value)} />
              </Field>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Field label="钞票">
                <input className={inputClass} inputMode="numeric" value={t.cash} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "cash", e.target.value)} />
              </Field>
              <Field label="钻石">
                <input className={inputClass} inputMode="numeric" value={t.diamond} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "diamond", e.target.value)} />
              </Field>
              <Field label="抽奖券">
                <input className={inputClass} inputMode="numeric" value={t.lottery_ticket} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "lottery_ticket", e.target.value)} />
              </Field>
              <Field label="星光碎片">
                <input className={inputClass} inputMode="numeric" value={t.star_shard} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "star_shard", e.target.value)} />
              </Field>
              <Field label="商战币">
                <input className={inputClass} inputMode="numeric" value={t.war_coin} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "war_coin", e.target.value)} />
              </Field>
              <Field label="VB">
                <input className={inputClass} inputMode="numeric" value={t.vb} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "vb", e.target.value)} />
              </Field>
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="mt-3 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" onClick={addTier}>加一档（拆分最宽的一档）</button>
    </Card>
  );
}

function RewardsTab() {
  const flash = useAdmin((s) => s.flash);
  const [scope, setScope] = useState("all");
  const [pub, setPub] = useState<RewardTierEdit[]>(() => REWARDS_V6_PUBLIC.map(tierToEdit));
  const [fri, setFri] = useState<RewardTierEdit[]>(() => REWARDS_V6_FRIENDS.map(tierToEdit));
  const [beyondPub, setBeyondPub] = useState(String(REWARDS_V6_BEYOND_PUBLIC_CASH));
  const [beyondFri, setBeyondFri] = useState(String(REWARDS_V6_BEYOND_FRIENDS_CASH));
  const [defaults, setDefaults] = useState<{ pub: RewardTierEdit[]; fri: RewardTierEdit[]; beyondPub: string; beyondFri: string }>({
    pub: REWARDS_V6_PUBLIC.map(tierToEdit),
    fri: REWARDS_V6_FRIENDS.map(tierToEdit),
    beyondPub: String(REWARDS_V6_BEYOND_PUBLIC_CASH),
    beyondFri: String(REWARDS_V6_BEYOND_FRIENDS_CASH),
  });
  const [updatedAt, setUpdatedAt] = useState<unknown>(null);
  const [updatedBy, setUpdatedBy] = useState<string | null>(null);
  const [loadedFrom, setLoadedFrom] = useState<"server" | "contract" | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ overLimit: boolean } | null>(null);
  const [result, setResult] = useState<{ updatedAt: unknown; updatedBy: string | null } | null>(null);

  useEffect(() => {
    (async () => {
      const r = await apiRequest("adminGameLeaderboardRewardsGet", { timeoutMs: 15000 });
      if (!r.ok) {
        setErr(readErrorMessage(r.json, r.error || "读取奖励档位失败"));
        setLoadedFrom("contract");
        return;
      }
      const body = rec(r.json);
      const rewards = body ? rec(body.rewards) : null;
      const d = body ? rec(body.defaults) : null;
      const parseList = (v: unknown, fallback: unknown[]): RewardTierEdit[] =>
        Array.isArray(v) && v.length > 0 ? v.map(tierToEdit) : fallback.map(tierToEdit);
      const parseBeyond = (v: unknown, fallback: number): string => {
        const b = rec(v);
        const n = b ? num(b.cash) : null;
        return n == null ? String(fallback) : String(n);
      };
      const defPub = parseList(d?.public, REWARDS_V6_PUBLIC);
      const defFri = parseList(d?.friends, REWARDS_V6_FRIENDS);
      const defBeyond = rec(d?.beyond);
      setDefaults({
        pub: defPub,
        fri: defFri,
        beyondPub: parseBeyond(defBeyond?.public, REWARDS_V6_BEYOND_PUBLIC_CASH),
        beyondFri: parseBeyond(defBeyond?.friends, REWARDS_V6_BEYOND_FRIENDS_CASH),
      });
      setPub(parseList(rewards?.public, REWARDS_V6_PUBLIC));
      setFri(parseList(rewards?.friends, REWARDS_V6_FRIENDS));
      const b = rec(rewards?.beyond);
      setBeyondPub(parseBeyond(b?.public, REWARDS_V6_BEYOND_PUBLIC_CASH));
      setBeyondFri(parseBeyond(b?.friends, REWARDS_V6_BEYOND_FRIENDS_CASH));
      setUpdatedAt(body?.updated_at ?? null);
      setUpdatedBy(str(body?.updated_by));
      setLoadedFrom("server");
    })();
  }, []);

  const needPub = scope !== "friends";
  const needFri = scope !== "mall" && scope !== "popularity" && scope !== "income";
  const pubTotal = tierVbTotal(pub);
  const friTotal = tierVbTotal(fri);

  const submit = () => {
    const pubV = validateTiers(pub);
    const friV = validateTiers(fri);
    if (needPub && pubV.err) { setErr(pubV.err); return; }
    if (needFri && friV.err) { setErr(friV.err); return; }
    if (scope === "all" && (!/^\d*$/.test(beyondPub.trim()) || !/^\d*$/.test(beyondFri.trim()))) { setErr("1000 名外钞票须为非负整数"); return; }
    setErr("");
    setConfirm({ overLimit: (needPub && pubV.overLimit) || (needFri && friV.overLimit) });
  };

  const doSave = async () => {
    if (!confirm) return;
    setBusy(true);
    const body: Record<string, unknown> = { board: scope, idem_key: newIdemKey() };
    if (confirm.overLimit) body.confirm_over_limit = true;
    if (needPub) body.public = pub.map(editToTier);
    if (needFri) body.friends = fri.map(editToTier);
    if (scope === "all") {
      body.beyond = {
        public: { cash: Number(beyondPub) || 0 },
        friends: { cash: Number(beyondFri) || 0 },
      };
    }
    const r = await apiRequest("adminGameLeaderboardRewardsWrite", { method: "POST", body, timeoutMs: 15000 });
    setBusy(false);
    setConfirm(null);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "保存奖励档位失败")); return; }
    const b = rec(r.json);
    setResult({ updatedAt: b?.updated_at ?? null, updatedBy: b ? str(b.updated_by) : null });
    setUpdatedAt(b?.updated_at ?? null);
    setUpdatedBy(b ? str(b.updated_by) : null);
    flash("奖励档位已保存，下一轮生效");
  };

  const restoreDefaults = () => {
    setPub(defaults.pub.map((t) => ({ ...t })));
    setFri(defaults.fri.map((t) => ({ ...t })));
    setBeyondPub(defaults.beyondPub);
    setBeyondFri(defaults.beyondFri);
    setScope("all");
    setErr("");
    setResult(null);
    flash("已填入默认值，点保存后生效");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[15px] font-medium">排行榜奖励档位（#42 读、#43 写）</p>
        <p className="mt-1 text-[13px] leading-5 text-muted">改后下一轮生效；进行中的轮次按开轮时的快照结算。VB 只到 50 名；单档单人 VB ≤ 100，超了要二次确认。</p>
        {loadedFrom === "contract" && (
          <p className="mt-1 text-[13px] leading-5 text-muted">读口未通，当前显示契约 §A17 默认值（V6）；保存会报接口不存在，等后端落地自动能用。</p>
        )}
        <p className="mt-1 text-[13px] leading-5 text-muted">
          上次修改：{fmtUpdated(updatedAt)}{updatedBy ? `（${updatedBy}）` : ""}
        </p>
      </Card>
      <Card>
        <Seg value={scope} options={REWARD_SCOPES} onChange={(id) => { setScope(id); setConfirm(null); setResult(null); }} />
        {scope !== "all" && scope !== "friends" && (
          <p className="mt-2 text-[13px] leading-5 text-muted">商场/人气/收益三榜共用公共榜档位表，改一个 = 三榜同步改；单榜不改 1000 名外奖励。</p>
        )}
      </Card>
      {needPub && <TierTable title="公共榜（商场/人气/收益榜）" list={pub} onChange={setPub} />}
      {needFri && <TierTable title="好友榜" list={fri} onChange={setFri} />}
      {scope === "all" && (
        <Card>
          <p className="text-[15px] font-medium">1000 名外奖励（只含钞票）</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Field label="公共榜钞票">
              <input className={inputClass} inputMode="numeric" value={beyondPub} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                onChange={(e) => setBeyondPub(e.target.value)} />
            </Field>
            <Field label="好友榜钞票">
              <input className={inputClass} inputMode="numeric" value={beyondFri} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                onChange={(e) => setBeyondFri(e.target.value)} />
            </Field>
          </div>
        </Card>
      )}
      {err && <p role="alert" className="text-[13px] leading-5 text-danger">{err}</p>}
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对奖励档位</p>
          <p className="text-[13px] leading-5 text-muted">范围：{REWARD_SCOPES.find((s) => s.id === scope)?.label ?? scope}</p>
          {needPub && <p className="text-[13px] leading-5 text-muted">公共榜 {pub.length} 档，每轮 VB 合计 {fmtNum(pubTotal)}</p>}
          {needFri && <p className="text-[13px] leading-5 text-muted">好友榜 {fri.length} 档，每轮 VB 合计 {fmtNum(friTotal)}</p>}
          {scope === "all" && <p className="text-[13px] leading-5 text-muted">1000 名外：公共榜钞票 {fmtNum(Number(beyondPub) || 0)}、好友榜钞票 {fmtNum(Number(beyondFri) || 0)}</p>}
          {confirm.overLimit && <p className="mt-1 text-[13px] leading-5 text-danger">有档位单人 VB 超过 100，确认后将传 confirm_over_limit。</p>}
          <p className="mt-1 text-[13px] leading-5 text-muted">保存后下一轮生效，进行中的轮次不受影响。</p>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doSave()}>{busy ? "保存中…" : "确认保存"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      <div className="flex gap-2">
        <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" onClick={restoreDefaults}>恢复默认</button>
        <PrimaryButton type="button" disabled={busy} onClick={submit}>保存</PrimaryButton>
      </div>
      {result && (
        <Card>
          <p className="text-[15px] font-medium">奖励档位已保存</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">下一轮生效；上次修改：{fmtUpdated(result.updatedAt)}{result.updatedBy ? `（${result.updatedBy}）` : ""}</p>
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

type GameTab = "grant" | "round" | "rewards" | "series" | "gift" | "other";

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
          { id: "rewards", label: "奖励档位" },
          { id: "series", label: "系列活动" },
          { id: "gift", label: "礼包码" },
          { id: "other", label: "其他" },
        ]}
        onChange={(id) => setTab(id as GameTab)}
      />
      {tab === "grant" && <GrantForm />}
      {tab === "round" && <RoundForm />}
      {tab === "rewards" && <RewardsTab />}
      {tab === "series" && <SeriesForm />}
      {tab === "gift" && <GiftCodeTab />}
      {tab === "other" && <PendingList />}
    </Screen>
  );
}
