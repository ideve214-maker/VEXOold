import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BOARD_NAME_MAX_LEN,
  orderBoardNameKeys,
  parseBoardNames,
  validateBoardName,
} from "./board-names.ts";

/** mock：后端现行默认值（game-config.mjs L1287）。 */
const CURRENT: Record<string, unknown> = {
  mall: "商场榜",
  popularity: "人气榜",
  income: "收益榜",
  friends: "好友榜",
};

/** mock：三号改完榜单后的样子（能力榜 + 魅力榜，去掉好友榜）。 */
const FIVE: Record<string, unknown> = {
  mall: "商场榜",
  popularity: "人气榜",
  income: "收益榜",
  ability: "能力榜",
  charm: "魅力榜",
};

describe("榜单名称解析", () => {
  it("读出现行 4 个榜的名字，字段一一对应", () => {
    assert.deepEqual(parseBoardNames(CURRENT), {
      mall: "商场榜",
      popularity: "人气榜",
      income: "收益榜",
      friends: "好友榜",
    });
  });

  it("三号改完的 5 个榜也能读（能力/魅力进来，好友出去）", () => {
    assert.deepEqual(parseBoardNames(FIVE), {
      mall: "商场榜",
      popularity: "人气榜",
      income: "收益榜",
      ability: "能力榜",
      charm: "魅力榜",
    });
  });

  it("空名字、非字符串值丢掉；一条有效名字都没有返回 null", () => {
    assert.deepEqual(parseBoardNames({ mall: "商场榜", income: "" }), { mall: "商场榜" });
    assert.deepEqual(parseBoardNames({ mall: 123 }), null);
    assert.deepEqual(parseBoardNames({}), null);
    assert.deepEqual(parseBoardNames(null), null);
    assert.deepEqual(parseBoardNames("商场榜"), null);
  });

  it("展示顺序：商场/人气/收益/能力/魅力/好友，未知键排后面", () => {
    assert.deepEqual(orderBoardNameKeys(parseBoardNames(FIVE)!), [
      "mall",
      "popularity",
      "income",
      "ability",
      "charm",
    ]);
    assert.deepEqual(orderBoardNameKeys(parseBoardNames(CURRENT)!), [
      "mall",
      "popularity",
      "income",
      "friends",
    ]);
    assert.deepEqual(orderBoardNameKeys({ zeta: "Z 榜", mall: "商场榜" }), ["mall", "zeta"]);
  });

  it("名字校验：空不行，超 10 个字不行", () => {
    assert.equal(validateBoardName(""), "榜单名不能为空");
    assert.equal(validateBoardName("   "), "榜单名不能为空");
    assert.equal(validateBoardName("商场榜"), null);
    assert.equal(validateBoardName("一二三四五六七八九十"), null);
    assert.equal(
      validateBoardName("一二三四五六七八九十壹"),
      `榜单名最多 ${BOARD_NAME_MAX_LEN} 个字`,
    );
  });
});
