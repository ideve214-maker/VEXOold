import { useEffect, useRef, useState } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { hapticLight } from "@/lib/admin/native";
import {
  applyCheckedUpdateAndRestart,
  checkLiveUpdate,
  getBuiltinAppVersion,
  startAutoUpdateCheck,
  type LiveUpdateFeedback,
} from "@/lib/admin/live-update";
import { PrimaryButton, RowLink, Sheet } from "./ui";

function titleFor(checking: boolean, result: LiveUpdateFeedback | null, applied: boolean): string {
  if (checking) return "正在检查…";
  if (applied) return "更新已下载";
  if (result?.status === "up_to_date") return "已是最新版本";
  if (result?.status === "available") return "发现新版本";
  if (result?.status === "error") return "检查更新";
  return "检查更新";
}

/** 手动检查与自动提醒共用的更新弹窗。 */
function UpdatePromptSheet({
  open,
  checking,
  result,
  applied,
  busy,
  onClose,
  onApply,
}: {
  open: boolean;
  checking: boolean;
  result: LiveUpdateFeedback | null;
  applied: boolean;
  busy: boolean;
  onClose: () => void;
  onApply: () => void;
}) {
  return (
    <Sheet open={open} title={titleFor(checking, result, applied)} onClose={onClose}>
      {checking && (
        <div className="flex flex-col items-center gap-3 py-6">
          <RefreshCw className="size-6 animate-spin text-primary" aria-hidden />
          <p className="text-[15px] text-muted">正在检查…</p>
        </div>
      )}
      {!checking && result?.status === "up_to_date" && (
        <>
          <p className="mb-3 text-[15px] leading-6">{result.message}</p>
          <PrimaryButton onClick={onClose}>知道了</PrimaryButton>
        </>
      )}
      {!checking && result?.status === "available" && !applied && (
        <>
          <p className="mb-3 text-[15px] leading-6">
            {result.message}
            {result.currentVersion ? `（当前 ${result.currentVersion}）` : ""}。更新后自动重启。
          </p>
          <div className="flex gap-2 pb-2">
            <button
              type="button"
              className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold"
              onClick={onClose}
              disabled={busy}
            >
              稍后
            </button>
            <button
              type="button"
              disabled={busy}
              className="h-11 flex-1 rounded-full bg-primary text-[15px] font-semibold text-on-primary disabled:opacity-50"
              onClick={onApply}
            >
              {busy ? "正在更新…" : "更新"}
            </button>
          </div>
        </>
      )}
      {!checking && applied && (
        <>
          <p className="mb-3 text-[15px] leading-6">新版本已下载，下次打开 App 后生效。</p>
          <PrimaryButton onClick={onClose}>知道了</PrimaryButton>
        </>
      )}
      {!checking && result?.status === "error" && (
        <>
          <p className="mb-3 text-[15px] leading-6 text-muted">{result.message}</p>
          <PrimaryButton onClick={onClose}>知道了</PrimaryButton>
        </>
      )}
    </Sheet>
  );
}

export function UpdateCheckRow() {
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(false);
  const [result, setResult] = useState<LiveUpdateFeedback | null>(null);
  const version = getBuiltinAppVersion();

  async function startCheck() {
    void hapticLight();
    setOpen(true);
    setChecking(true);
    setApplied(false);
    setResult(null);
    try {
      setResult(await checkLiveUpdate(CapacitorUpdater));
    } finally {
      setChecking(false);
    }
  }

  async function apply() {
    if (!result || result.status !== "available") return;
    setBusy(true);
    const done = await applyCheckedUpdateAndRestart(CapacitorUpdater, result.options);
    if (done.ok) {
      // 原生环境已重载（这行之后的代码不执行）；网页端没有重载，显示旧文案。
      if (!done.reloaded) setApplied(true);
    } else {
      setResult({ status: "error", message: done.message });
    }
    setBusy(false);
  }

  return (
    <>
      <RowLink
        icon={<RefreshCw className="size-4" />}
        title="检查更新"
        desc={version ? `当前版本 ${version}` : "查看是否有新的管理端版本"}
        onClick={() => void startCheck()}
        extra={<ChevronRight className="size-4 text-muted" />}
      />
      <UpdatePromptSheet
        open={open}
        checking={checking}
        result={result}
        applied={applied}
        busy={busy}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        onApply={() => void apply()}
      />
    </>
  );
}

const DISMISSED_KEY = "nova-update-dismissed-version";

function readDismissed(): string {
  try {
    return typeof localStorage === "undefined" ? "" : localStorage.getItem(DISMISSED_KEY) || "";
  } catch {
    return "";
  }
}

function saveDismissed(version: string) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(DISMISSED_KEY, version);
  } catch {
    /* 记不住就下次再提醒 */
  }
}

/**
 * 后台自动检查更新：挂在应用根部常驻。启动后不久查一次，之后每 30 分钟
 * 查一次；有新版本就弹窗提醒（同一版本点过“稍后”后不再重复弹），点
 * “更新”后下载并自动重启。网页端没有更新插件，不执行。
 */
export function AutoUpdateWatcher() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(false);
  const [result, setResult] = useState<LiveUpdateFeedback | null>(null);
  const dismissedRef = useRef<string>(readDismissed());

  useEffect(() => {
    const stop = startAutoUpdateCheck(CapacitorUpdater, {
      onAvailable: (fb) => {
        if (fb.version && fb.version === dismissedRef.current) return;
        setResult(fb);
        setApplied(false);
        setOpen(true);
      },
    });
    return stop;
  }, []);

  async function apply() {
    if (!result || result.status !== "available") return;
    setBusy(true);
    const done = await applyCheckedUpdateAndRestart(CapacitorUpdater, result.options);
    if (done.ok) {
      if (!done.reloaded) setApplied(true);
    } else {
      setResult({ status: "error", message: done.message });
    }
    setBusy(false);
  }

  function dismiss() {
    if (result?.status === "available" && result.version) {
      dismissedRef.current = result.version;
      saveDismissed(result.version);
    }
    setOpen(false);
  }

  return (
    <UpdatePromptSheet
      open={open}
      checking={false}
      result={result}
      applied={applied}
      busy={busy}
      onClose={() => {
        if (!busy) dismiss();
      }}
      onApply={() => void apply()}
    />
  );
}
