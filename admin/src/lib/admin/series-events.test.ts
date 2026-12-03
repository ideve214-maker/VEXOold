import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  mapSeriesEventRow,
  parseSeriesEventsResponse,
  sortSeriesEvents,
  type SeriesEventRow,
} from "./series-events.ts";

/** mock：库里真实的那行（商务精英，2026-12-03 13:29 存的）+ 另一行。 */
const SHANGWU: Record<string, unknown> = {
  series_id: "shangwujingying",
  status: "upcoming",
  starts_at: 1796260140000,
  ends_at: 1796864940000,
  daily_cap: 10,
  created_at: 1796254140000,
  updated_at: 1796254140000,
};
const GUOFENG: Record<string, unknown> = {
  series_id: "guofeng",
  status: "active",
  starts_at: 1796173740000,
  ends_at: 1796778540000,
  daily_cap: 3,
  created_at: 1796166540000,
  updated_at: 1796166540000,
};

describe("系列活动列表解析", () => {
  it("读出 {events} 里的行，字段一一对应", () => {
    const rows = parseSeriesEventsResponse({ events: [SHANGWU] });
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], {
      seriesId: "shangwujingying",
      status: "upcoming",
      startsAt: 1796260140000,
      endsAt: 1796864940000,
      dailyCap: 10,
      createdAt: 1796254140000,
      updatedAt: 1796254140000,
    });
  });

  it("按创建时间倒序（新存的在前面）", () => {
    const rows = parseSeriesEventsResponse({ events: [GUOFENG, SHANGWU] });
    assert.deepEqual(
      rows.map((r) => r.seriesId),
      ["shangwujingying", "guofeng"],
    );
  });

  it("裸数组也能读", () => {
    assert.deepEqual(
      parseSeriesEventsResponse([SHANGWU]).map((r) => r.seriesId),
      ["shangwujingying"],
    );
  });

  it("缺 series_id 的行丢掉，其他形状返回空数组", () => {
    assert.deepEqual(parseSeriesEventsResponse({ events: [{ status: "active" }] }), []);
    assert.deepEqual(parseSeriesEventsResponse(null), []);
    assert.deepEqual(parseSeriesEventsResponse({}), []);
    assert.deepEqual(parseSeriesEventsResponse("nope"), []);
  });

  it("创建时间缺失时按更新时间倒序，都没有时按系列 id 排", () => {
    const a: SeriesEventRow = {
      seriesId: "guofeng",
      status: "active",
      startsAt: null,
      endsAt: null,
      dailyCap: 3,
      createdAt: null,
      updatedAt: 2000,
    };
    const b: SeriesEventRow = {
      seriesId: "zhiyeliren",
      status: "upcoming",
      startsAt: null,
      endsAt: null,
      dailyCap: 3,
      createdAt: null,
      updatedAt: 1000,
    };
    const c: SeriesEventRow = {
      seriesId: "kusayese",
      status: "ended",
      startsAt: null,
      endsAt: null,
      dailyCap: 3,
      createdAt: null,
      updatedAt: null,
    };
    assert.deepEqual(
      sortSeriesEvents([b, c, a]).map((r) => r.seriesId),
      ["guofeng", "zhiyeliren", "kusayese"],
    );
  });

  it("单行映射：缺字段补 null，不丢行", () => {
    assert.deepEqual(mapSeriesEventRow({ series_id: "guofeng" }), {
      seriesId: "guofeng",
      status: null,
      startsAt: null,
      endsAt: null,
      dailyCap: null,
      createdAt: null,
      updatedAt: null,
    });
    assert.equal(mapSeriesEventRow({ status: "active" }), null);
    assert.equal(mapSeriesEventRow(null), null);
  });
});
