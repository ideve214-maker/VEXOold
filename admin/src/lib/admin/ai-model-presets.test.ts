import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  allExhaustedMessage, effectiveSourceLabel, normalizeModelPresets,
} from "./ai-model-presets.ts";

describe("R2-5：服务端模型清单归一化", () => {
  it("字符串数组原样保留", () => {
    assert.deepEqual(normalizeModelPresets(["glm-5.3-flash", "glm-4.7-flash"]), [
      { id: "glm-5.3-flash", label: "glm-5.3-flash" },
      { id: "glm-4.7-flash", label: "glm-4.7-flash" },
    ]);
  });
  it("{id,label} 数组保留 label，去重", () => {
    assert.deepEqual(
      normalizeModelPresets([
        { id: "glm-5.3-flash", label: "GLM-5.3-Flash（推荐）" },
        { id: "glm-5.3-flash", label: "重复" },
        { id: "glm-4.7-flash" },
      ]),
      [
        { id: "glm-5.3-flash", label: "GLM-5.3-Flash（推荐）" },
        { id: "glm-4.7-flash", label: "glm-4.7-flash" },
      ],
    );
  });
  it("非数组 / 空值 / 坏项返回空数组", () => {
    assert.deepEqual(normalizeModelPresets(undefined), []);
    assert.deepEqual(normalizeModelPresets("glm-5.3-flash"), []);
    assert.deepEqual(normalizeModelPresets([null, 42, {}, { label: "没 id" }, "  "]), []);
  });
});

describe("R2-4：生效来源的人话", () => {
  it("已知来源有中文名，未知来源原样显示", () => {
    assert.equal(effectiveSourceLabel("provider"), "接口行设置");
    assert.equal(effectiveSourceLabel("env"), "服务器 .env");
    assert.equal(effectiveSourceLabel("something-new"), "something-new");
    assert.equal(effectiveSourceLabel(null), "");
  });
});

describe("R2-1：同用途额度用完的提示", () => {
  it("按用途名提示，不说切换到别模块", () => {
    assert.equal(
      allExhaustedMessage("review"),
      "负责「AI 审帖」的接口额度都用完了",
    );
    assert.equal(
      allExhaustedMessage("posting"),
      "负责「AI 发帖」的接口额度都用完了",
    );
  });
  it("没有用途时不编造模块名", () => {
    assert.equal(allExhaustedMessage(null), "这个模块的接口额度都用完了");
    assert.equal(allExhaustedMessage(""), "这个模块的接口额度都用完了");
  });
  it("已删除的 deity 没有中文名，原样显示", () => {
    assert.equal(allExhaustedMessage("deity"), "负责「deity」的接口额度都用完了");
  });
});
