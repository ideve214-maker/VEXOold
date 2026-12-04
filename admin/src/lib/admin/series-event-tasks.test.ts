import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseSeriesEventTasks,
  taskKind,
  validateSeriesEventTaskTarget,
} from "./series-event-tasks.ts";

/** mock：后端读口的样子（game.mjs series_event_tasks 段，title 取 CFG 里的中文标题）。 */
const LIVE: Record<string, unknown> = {
  se_daily_tasks_3: { title: "每日任务达人", target: 3, enabled: true },
  se_daily_press_30: { title: "工厂开工", target: 30, enabled: true },
  se_series_shops_3: { title: "三店掌柜", target: 3, enabled: false },
  se_series_income_100w: { title: "百万身家", target: 1000000, enabled: true },
};

/** mock：后端 title 补丁没部署时的样子（只有 target/enabled，没有 title）。 */
const NO_TITLE: Record<string, unknown> = {
  se_daily_tasks_3: { target: 3, enabled: true },
  se_series_shops_3: { target: 3, enabled: false },
};

describe("系列活动任务解析", () => {
  it("读出 4 项任务，title 单独记进 titles，tasks 里只剩 target/enabled", () => {
    assert.deepEqual(parseSeriesEventTasks(LIVE), {
      tasks: {
        se_daily_tasks_3: { target: 3, enabled: true },
        se_daily_press_30: { target: 30, enabled: true },
        se_series_shops_3: { target: 3, enabled: false },
        se_series_income_100w: { target: 1000000, enabled: true },
      },
      titles: {
        se_daily_tasks_3: "每日任务达人",
        se_daily_press_30: "工厂开工",
        se_series_shops_3: "三店掌柜",
        se_series_income_100w: "百万身家",
      },
    });
  });

  it("没有 title 也能读（行标签退回 task_key），不影响任务本身", () => {
    assert.deepEqual(parseSeriesEventTasks(NO_TITLE), {
      tasks: {
        se_daily_tasks_3: { target: 3, enabled: true },
        se_series_shops_3: { target: 3, enabled: false },
      },
      titles: {},
    });
  });

  it("target 不是 ≥1 整数、enabled 不是布尔值的行丢掉；一条有效任务都没有返回 null", () => {
    assert.deepEqual(
      parseSeriesEventTasks({
        se_daily_tasks_3: { title: "每日任务达人", target: 3, enabled: true },
        se_daily_press_30: { title: "工厂开工", target: 0, enabled: true },
        se_daily_film_1: { title: "开机拍戏", target: 1.5, enabled: true },
        se_daily_train_1: { title: "培训一次", target: 1, enabled: "yes" },
      }),
      {
        tasks: { se_daily_tasks_3: { target: 3, enabled: true } },
        titles: { se_daily_tasks_3: "每日任务达人" },
      },
    );
    assert.deepEqual(parseSeriesEventTasks({ se_daily_tasks_3: { target: 0, enabled: true } }), null);
    assert.deepEqual(parseSeriesEventTasks({}), null);
    assert.deepEqual(parseSeriesEventTasks(null), null);
    assert.deepEqual(parseSeriesEventTasks("任务"), null);
  });

  it("任务类别：se_daily_* 是每日，se_series_* 是系列，其他前缀不打标签", () => {
    assert.equal(taskKind("se_daily_tasks_3"), "每日");
    assert.equal(taskKind("se_series_shops_3"), "系列");
    assert.equal(taskKind("something_else"), null);
  });

  it("目标数字校验：≥1 的整数才行", () => {
    assert.equal(validateSeriesEventTaskTarget(1), null);
    assert.equal(validateSeriesEventTaskTarget(1000000), null);
    assert.equal(validateSeriesEventTaskTarget(0), "目标须为 ≥1 的整数");
    assert.equal(validateSeriesEventTaskTarget(-3), "目标须为 ≥1 的整数");
    assert.equal(validateSeriesEventTaskTarget(1.5), "目标须为 ≥1 的整数");
    assert.equal(validateSeriesEventTaskTarget("3"), "目标须为 ≥1 的整数");
    assert.equal(validateSeriesEventTaskTarget(null), "目标须为 ≥1 的整数");
  });
});
