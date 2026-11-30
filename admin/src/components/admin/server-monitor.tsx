import { useEffect, useState, type ReactNode } from "react";
import { useAdmin } from "@/lib/admin/store";
import { formatBytes, formatUptime } from "@/lib/admin/backend";
import { remoteServerStatus } from "@/lib/admin/remote";
import { serviceStateLabel, type ServerStatus } from "@/lib/admin/server-status";
import { EmptyState, Pill, Screen } from "./ui";

const POLL_MS = 5000;

function fmtClock(at: number): string {
  if (!at) return "";
  try {
    return new Date(at).toLocaleTimeString("zh-CN", { hour12: false });
  } catch {
    return "";
  }
}

function fmtDateTime(iso: string): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  try {
    return new Date(t).toLocaleString("zh-CN", { hour12: false });
  } catch {
    return iso;
  }
}

function Bar({ pct }: { pct: number }) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className="mt-1 h-2 overflow-hidden rounded-full bg-line">
      <div className="h-full rounded-full bg-primary" style={{ width: `${v}%` }} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-4 mt-3 overflow-hidden rounded-card bg-surface px-4 py-3 shadow-card">
      <div className="font-semibold">{title}</div>
      {children}
    </div>
  );
}

function Row({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-b-0">
      <span>
        <span className="block text-[15px]">{label}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </span>
      <span className="shrink-0 font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function serviceTone(state: string): "ok" | "warn" | "muted" {
  if (state === "active") return "ok";
  if (state === "failed") return "warn";
  return "muted";
}

export function ServerMonitorScreen() {
  const back = useAdmin((s) => s.back);
  const [st, setSt] = useState<ServerStatus | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const r = await remoteServerStatus();
    if (r.ok) {
      setSt(r.data);
      setErr("");
    } else {
      setErr(r.error);
    }
    setLoading(false);
  };

  useEffect(() => {
    let alive = true;
    const tick = () => {
      if (alive) void load();
    };
    void load();
    const t = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mem = st?.memory;
  const cpu = st?.cpu;
  const disk = st?.disk;
  return (
    <Screen title="服务器状态" onBack={back}>
      <div className="flex items-center justify-between px-4 pt-2">
        <p className="text-[12px] text-muted">
          {st ? `更新于 ${fmtClock(st.at)} · 每 5 秒刷新` : "每 5 秒刷新"}
          {st?.version ? ` · 服务端 ${st.version}` : ""}
          {st && st.uptimeSec > 0 ? ` · 已运行 ${formatUptime(st.uptimeSec)}` : ""}
        </p>
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            void load();
          }}
          className="text-[13px] font-semibold text-primary disabled:opacity-50"
        >
          刷新
        </button>
      </div>
      {loading && !st && !err && <p className="px-4 py-10 text-center text-[15px] text-muted">正在读取…</p>}
      {err && !st && <EmptyState title="暂时打不开" hint={err} />}
      {st && (
        <>
          <Section title="资源">
            <div className="mt-1">
              <Row label="内存" value={`${formatBytes(mem?.used ?? 0)} / ${formatBytes(mem?.total ?? 0)}`} hint={`已用 ${mem?.usedPct ?? 0}% · 空闲 ${formatBytes(mem?.free ?? 0)}`} />
              <Bar pct={mem?.usedPct ?? 0} />
            </div>
            <div className="mt-2">
              <Row label="CPU 负载" value={`${cpu?.load1.toFixed(2) ?? "—"} / ${cpu?.load5.toFixed(2) ?? "—"} / ${cpu?.load15.toFixed(2) ?? "—"}`} hint={`${cpu?.cores ?? 0} 核 · 1 / 5 / 15 分钟`} />
            </div>
            <div className="mt-2">
              <Row label="磁盘" value={disk?.available ? `${formatBytes(disk.used)} / ${formatBytes(disk.total)}` : "不可用"} hint={disk?.available ? `已用 ${disk.usedPct}% · 空闲 ${formatBytes(disk.free)}` : disk?.reason || ""} />
              {disk?.available && <Bar pct={disk.usedPct} />}
            </div>
            <p className="mt-2 text-[12px] text-muted">Node {st.node || "—"}</p>
          </Section>

          <Section title={`防火墙 · 当前封禁 ${st.crowdsec.decisions.length} 个 IP`}>
            {!st.crowdsec.available ? (
              <p className="mt-1 text-sm text-muted">{st.crowdsec.error || "crowdsec 不可用"}</p>
            ) : st.crowdsec.decisions.length === 0 ? (
              <p className="mt-1 text-sm text-muted">当前没有封禁</p>
            ) : (
              <div className="mt-1 divide-y divide-line">
                {st.crowdsec.decisions.slice(0, 20).map((d) => (
                  <div key={`${d.id}-${d.ip}`} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[14px] font-semibold">{d.ip}</span>
                      <Pill tone="warn">{d.action}</Pill>
                    </div>
                    <p className="mt-0.5 text-[13px] text-muted">
                      {d.reason || "—"}
                      {d.country ? ` · ${d.country}` : ""}
                      {d.events ? ` · ${d.events} 次` : ""}
                      {d.expiration ? ` · 剩余 ${d.expiration}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {st.crowdsec.alerts.length > 0 && (
              <>
                <div className="mt-3 border-t border-line pt-2 text-[14px] font-medium">最近告警</div>
                <div className="divide-y divide-line">
                  {st.crowdsec.alerts.slice(0, 10).map((a) => (
                    <div key={`${a.id}-${a.ip}`} className="py-2">
                      <div className="font-mono text-[14px] font-semibold">{a.ip}</div>
                      <p className="mt-0.5 text-[13px] text-muted">
                        {a.reason || "—"}
                        {a.country ? ` · ${a.country}` : ""}
                        {a.decisions.length > 0 ? ` · ${a.decisions.join("、")}` : ""}
                        {a.createdAt ? ` · ${fmtDateTime(a.createdAt)}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Section>

          <Section title="服务">
            {st.services.length === 0 ? (
              <p className="mt-1 text-sm text-muted">没有服务信息</p>
            ) : (
              <div className="divide-y divide-line">
                {st.services.map((s) => (
                  <div key={s.name} className="flex items-center justify-between py-2">
                    <span className="font-mono text-[14px]">{s.name}</span>
                    <Pill tone={serviceTone(s.state)}>{serviceStateLabel(s.state)}</Pill>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="nova 日志 · 最近 30 行">
            {!st.logs.available ? (
              <p className="mt-1 text-sm text-muted">{st.logs.error || "日志不可用"}</p>
            ) : st.logs.lines.length === 0 ? (
              <p className="mt-1 text-sm text-muted">没有日志</p>
            ) : (
              <pre className="mt-1 max-h-72 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-5 text-muted">
                {st.logs.lines.join("\n")}
              </pre>
            )}
          </Section>
          <p className="px-4 py-3 text-[12px] text-muted">审计日志在「操作日志」里看，这里只显示服务器运行状态和 nova 服务日志。</p>
        </>
      )}
    </Screen>
  );
}
