import { useCallback, useEffect, useState } from "react";
import { Cpu } from "lucide-react";
import { useAdmin } from "@/lib/admin/store";
import { aiModelGet, aiModelSave, DEFAULT_ZHIPU_MODEL, EFFECTIVE_SOURCE_LABEL, isValidModelCode, normalizeModelPresets, zhipuModelLabel, ZHIPU_MODELS, type AiModelPreset, type AiModelSetting, type AiProviderPurpose, type EffectiveModels } from "@/lib/admin/ai-api";
import { describeEffectiveModels } from "@/lib/admin/quota-groups";
import { sanitizeText } from "@/lib/admin/sanitize";
import { Card } from "./marketing";
import { Field, inputClass, PrimaryButton } from "./ui";

const CUSTOM = "__custom__";

/** 管理端 2.0.8：智谱 AI 模型选择。全局模型 = 服务器默认接口的模型；没有专属接口的模块用它，
 *  有专属接口的模块用自己的模型（服务端 2.1.0 fix10，effective 由「AI 接口与额度」页传入）。
 *  R2-5：下拉选项用服务端 GET /api/admin/ai/model 返回的 presets（全站唯一清单），
 *  拉不到或服务端没给时才用本地硬编码 ZHIPU_MODELS 作离线 fallback。 */
export function modelOptions(m: AiModelSetting | null): AiModelPreset[] {
  const presets = normalizeModelPresets(m?.presets);
  return presets.length ? presets : ZHIPU_MODELS.map((x) => ({ id: x.id, label: x.label }));
}

/** R2-4：实际生效的模型——优先用服务端返回的 effectiveModel，没有时用 model。 */
export function effectiveModelOf(m: AiModelSetting | null): string | null {
  if (!m) return null;
  return m.effectiveModel || m.model || null;
}

export function AiModelCard({ effective, purposes }: { effective?: EffectiveModels | null; purposes?: AiProviderPurpose[] }) {
  const flash = useAdmin((s) => s.flash);
  const [cur, setCur] = useState<AiModelSetting | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState(DEFAULT_ZHIPU_MODEL);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);

  const apply = (m: AiModelSetting) => {
    setCur(m);
    const model = m.model || DEFAULT_ZHIPU_MODEL;
    if (modelOptions(m).some((x) => x.id === model)) { setPick(model); setCustom(""); } else { setPick(CUSTOM); setCustom(model); }
  };
  const load = useCallback(async () => {
    const r = await aiModelGet();
    if (!r.ok) {
      if (r.status === 404) { setUnsupported(true); setErr(""); return; }
      setErr(r.error); return;
    }
    setUnsupported(false); setErr(""); apply(r.data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const target = pick === CUSTOM ? custom.trim() : pick;
  const valid = isValidModelCode(target);
  const changed = !!cur && target !== (cur.model || DEFAULT_ZHIPU_MODEL);
  const summary = effective && purposes ? describeEffectiveModels(effective, purposes) : null;
  const save = async () => {
    if (!valid) return;
    setBusy(true);
    const r = await aiModelSave("zhipu", target);
    setBusy(false);
    if (!r.ok) { flash(r.error); return; }
    apply(r.data);
    // R2-4：保存成功也要核对生效值——只按 HTTP 200 报“已保存”是假保存。
    const eff = effectiveModelOf(r.data);
    if (eff && eff !== target) flash(`已保存但未生效：实际用的是 ${zhipuModelLabel(eff, modelOptions(r.data))}`);
    else flash("已切换到 " + zhipuModelLabel(r.data.model, modelOptions(r.data)));
  };

  const options = cur ? modelOptions(cur) : [];
  const eff = effectiveModelOf(cur);
  return (
    <Card>
      <div className="flex items-center gap-2">
        <Cpu className="size-4 text-primary" />
        <span className="text-[15px] font-semibold">AI 模型（智谱）</span>
        {cur && eff && <span className="ml-auto truncate text-[12px] text-muted">实际生效：{sanitizeText(zhipuModelLabel(eff, options))}{cur.effectiveSource ? `（来自${EFFECTIVE_SOURCE_LABEL[cur.effectiveSource] || cur.effectiveSource}）` : cur.source === "env" ? "（服务器 .env）" : cur.source === "default" ? "（服务器默认）" : ""}</span>}
      </div>
      {unsupported ? (
        <p className="mt-1 text-[13px] leading-5 text-muted">服务器还不支持选择模型。</p>
      ) : err ? (
        <p className="mt-1 text-[13px] text-danger">{err}</p>
      ) : cur ? (
        <>
          {summary ? (
            <div className="mt-1 space-y-0.5 text-[12px] leading-4 text-muted">
              {summary.covered.length > 0 && <p>这个选择实际用在：{summary.covered.join("、")}（没有专属接口的模块）。</p>}
              {summary.byProvider.map((d) => <p key={d.label}>{d.label}用自己的接口模型：{sanitizeText(d.model)}（接口“{sanitizeText(d.providerName)}”）。</p>)}
              {summary.byActive.map((d) => <p key={d.label}>{d.label}用「当前使用」的接口模型：{sanitizeText(d.model)}。</p>)}
              {summary.unused.length > 0 && <p>{summary.unused.join("、")}目前没有模块调用。</p>}
              <p>用资源包的模型先扣资源包，用完才扣现金。</p>
            </div>
          ) : (
            <p className="mt-1 text-[12px] leading-4 text-muted">审帖（包括外部帖）、AI 发帖和 AI 助手都用这个模型。用资源包的模型先扣资源包，用完才扣现金。</p>
          )}
          <div className="mt-2">
            <Field label="模型">
              <select className={inputClass} value={pick} onChange={(e) => setPick(e.target.value)} data-testid="ai-model-select">
                {options.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.id}</option>)}
                <option value={CUSTOM}>自定义模型编码…</option>
              </select>
            </Field>
            {pick === CUSTOM && (
              <Field label="模型编码（照智谱文档填写，例如 glm-5.3-flash）">
                <input className={inputClass} value={custom} maxLength={80} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="glm-…" onChange={(e) => setCustom(e.target.value)} data-testid="ai-model-custom" />
              </Field>
            )}
            {pick === CUSTOM && custom.trim() && !valid && <p className="mb-2 text-[12px] text-danger">模型编码只能包含字母、数字和 . _ : -</p>}
            <PrimaryButton disabled={busy || !valid || !changed} onClick={() => void save()}>{busy ? "正在保存…" : changed ? "保存并切换" : "已在使用"}</PrimaryButton>
          </div>
        </>
      ) : null}
    </Card>
  );
}
