// 对话模型下拉框：免费标记、选项合并、手动输入兜底、端点登记。
import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_ENDPOINT_MAP } from "./backend.ts";
import { mergeModelOptions, modelOptionLabel, needsManualModelInput, type ModelOption } from "./provider-models.ts";

test("modelOptionLabel：免费的后面标“（免费）”，收费的不标", () => {
  assert.equal(modelOptionLabel({ id: "glm-4.7-flash", free: true }), "glm-4.7-flash（免费）");
  assert.equal(modelOptionLabel({ id: "glm-4-flash-250414", free: true }), "glm-4-flash-250414（免费）");
  assert.equal(modelOptionLabel({ id: "glm-5.3-flash", free: false }), "glm-5.3-flash");
  assert.equal(modelOptionLabel({ id: "glm-5.3-flashx", free: false }), "glm-5.3-flashx");
});

test("mergeModelOptions：拉到的列表优先；当前选中的不在列表里时补到最前面", () => {
  const fetched = [
    { id: "glm-4.7-flash", free: true },
    { id: "glm-5.3-flash", free: false },
  ];
  assert.deepEqual(mergeModelOptions(fetched, "glm-5.3-flash", []), fetched);
  assert.deepEqual(mergeModelOptions(fetched, "glm-4-flash-250414", []), [
    { id: "glm-4-flash-250414", free: false },
    { id: "glm-4.7-flash", free: true },
    { id: "glm-5.3-flash", free: false },
  ]);
  assert.deepEqual(mergeModelOptions(fetched, "", []), fetched);
  assert.deepEqual(mergeModelOptions(fetched, "  ", []), fetched);
});

test("mergeModelOptions：拉不到时用兜底清单；都没有时返回空数组（手动输入）", () => {
  const fallback: ModelOption[] = [
    { id: "glm-5.3-flash", free: false },
    { id: "glm-4.7-flash", free: true },
  ];
  assert.deepEqual(mergeModelOptions(null, "glm-5.3-flash", fallback), fallback);
  assert.deepEqual(mergeModelOptions([], "glm-5.3-flash", fallback), fallback);
  assert.deepEqual(mergeModelOptions(null, "", []), []);
  assert.equal(needsManualModelInput(mergeModelOptions(null, "", [])), true);
  assert.equal(needsManualModelInput(mergeModelOptions(null, "", fallback)), false);
  assert.equal(needsManualModelInput([{ id: "x", free: false }]), false);
});

test("端点登记：GET /api/admin/ai/providers/:id/models", () => {
  assert.equal(DEFAULT_ENDPOINT_MAP.adminAiProviderModels, "/api/admin/ai/providers/:id/models");
});
