import { describe, expect, it } from "vitest";
import { groupVisitsByDay, noteTitleTag, rankVisitPages } from "./visitDays";

const noonBeijing = new Date("2026-12-05T04:00:00Z");

describe("groupVisitsByDay", () => {
  it("puts the newest Beijing day first and walks that day from morning to night", () => {
    const days = groupVisitsByDay(
      [
        { id: "later", occurredAt: "2026-12-04T16:50:00Z" },
        { id: "share", occurredAt: "2026-12-04T16:48:00Z" },
        { id: "previous", occurredAt: "2026-12-04T13:14:00Z" },
      ],
      noonBeijing,
    );

    expect(days.map((day) => day.label)).toEqual(["12 月 5 日", "12 月 4 日"]);
    expect(days[0]?.sub).toBe("周六 · 今天");
    expect(days[0]?.meta).toBe("周六 · 今天 · 2 次");
    expect(days[0]?.visits.map((visit) => visit.id)).toEqual(["share", "later"]);
    expect(days[1]?.sub).toBe("周五 · 昨天");
    expect(days[1]?.meta).toBe("周五 · 昨天 · 1 次");
  });

  it("keeps an older day as a weekday and count", () => {
    const days = groupVisitsByDay([{ id: "old", occurredAt: "2026-12-02T13:14:00Z" }], noonBeijing);
    expect(days[0]?.sub).toBe("周三");
    expect(days[0]?.meta).toBe("周三 · 1 次");
  });

  it("orders two visits in the same minute by id", () => {
    const days = groupVisitsByDay(
      [
        { id: "b", occurredAt: "2026-12-04T16:48:00Z" },
        { id: "a", occurredAt: "2026-12-04T16:48:00Z" },
      ],
      noonBeijing,
    );
    expect(days[0]?.visits.map((visit) => visit.id)).toEqual(["a", "b"]);
  });
});

describe("rankVisitPages", () => {
  it("counts visits per page and scales bars against the top page", () => {
    const labels: Record<string, string> = {
      home: "首页",
      works: "作品",
      about: "关于",
    };
    const ranked = rankVisitPages(
      [{ page: "works" }, { page: "home" }, { page: "home" }, { page: "home" }, { page: "about" }],
      (page) => labels[page] ?? page,
    );
    expect(ranked).toEqual([
      { page: "home", label: "首页", count: 3, percent: 100 },
      { page: "about", label: "关于", count: 1, percent: 33 },
      { page: "works", label: "作品", count: 1, percent: 33 },
    ]);
  });
});

describe("noteTitleTag", () => {
  it("extracts the first non-empty line and trims long notes", () => {
    expect(noteTitleTag("  \n 小苦蒿 \n 下周拍孕照")).toBe("小苦蒿");
    expect(noteTitleTag("一二三四五六七八九十一二三四五六七八九十甲乙", 20)).toBe(
      "一二三四五六七八九十一二三四五六七八九十…",
    );
    expect(noteTitleTag("   \n  ")).toBe("");
    expect(noteTitleTag(null)).toBe("");
  });
});
