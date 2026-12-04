import { describe, expect, it } from "vitest";
import {
  abcAnalysis,
  addMonths,
  compareChange,
  daysOfCover,
  parseReportPeriod,
  periodDays,
  reportPeriodParams,
  shopDay,
  shopDayStart,
} from "../src";

// الخميس 18 ديسمبر 2026، 14:00 بتوقيت الخرطوم
const NOW = new Date("2026-12-18T12:00:00Z");

describe("addMonths", () => {
  it("clamps to the month's last day and crosses years", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-12-01", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-01", -1)).toBe("2025-12-01");
    expect(addMonths("2026-03-15", -12)).toBe("2025-03-15");
  });
});

describe("parseReportPeriod (D-182)", () => {
  it("defaults to the current month, compared with the same days of last month", () => {
    const p = parseReportPeriod({}, NOW);
    expect(p.unit).toBe("month");
    expect([p.fromDay, p.toDay]).toEqual(["2026-12-01", "2026-12-31"]);
    expect(p.partial).toBe(true);
    expect(p.end).toEqual(NOW);
    expect(p.compare?.fromDay).toBe("2026-11-01");
    // 1 ديسمبر 00:00 ← الآن == 1 نوفمبر 00:00 ← نفس المدة
    const cmp = p.compare;
    if (!cmp) throw new Error("no compare");
    expect(cmp.end.getTime() - cmp.start.getTime()).toBe(p.end.getTime() - p.start.getTime());
    expect(shopDay(cmp.end)).toBe("2026-11-18");
    expect(p.nextAnchor).toBeNull();
    expect(p.prevAnchor).toBe("2026-11-01");
  });

  it("compares a finished month with the whole previous month", () => {
    const p = parseReportPeriod({ p: "month", d: "2026-03-10" }, NOW);
    expect(p.partial).toBe(false);
    expect(p.end).toEqual(shopDayStart("2026-04-01"));
    expect([p.compare?.fromDay, p.compare?.toDay]).toEqual(["2026-02-01", "2026-02-28"]);
    expect(p.compare?.partial).toBe(false);
    expect(p.nextAnchor).toBe("2026-04-01");
  });

  it("compares a day with the same weekday last week, and yoy 52 weeks back", () => {
    const p = parseReportPeriod({ p: "day", d: "2026-12-17" }, NOW);
    expect([p.fromDay, p.toDay]).toEqual(["2026-12-17", "2026-12-17"]);
    expect(p.compare?.fromDay).toBe("2026-12-10");
    const y = parseReportPeriod({ p: "day", d: "2026-12-17", cmp: "yoy" }, NOW);
    expect(y.compare?.fromDay).toBe("2025-12-18");
    expect(new Date(`${y.compare?.fromDay ?? ""}T12:00:00Z`).getUTCDay()).toBe(
      new Date("2026-12-17T12:00:00Z").getUTCDay(),
    );
  });

  it("builds weeks from the configured first day and quarters/years", () => {
    const w = parseReportPeriod({ p: "week", d: "2026-12-17" }, NOW, 6);
    expect([w.fromDay, w.toDay]).toEqual(["2026-12-12", "2026-12-18"]);
    expect(w.compare?.fromDay).toBe("2026-12-05");
    const q = parseReportPeriod({ p: "quarter", d: "2026-08-20" }, NOW);
    expect([q.fromDay, q.toDay]).toEqual(["2026-07-01", "2026-09-30"]);
    expect(q.compare?.fromDay).toBe("2026-04-01");
    const yr = parseReportPeriod({ p: "year", d: "2025-05-05", cmp: "yoy" }, NOW);
    expect([yr.fromDay, yr.toDay, yr.compare?.fromDay]).toEqual(["2025-01-01", "2025-12-31", "2024-01-01"]);
  });

  it("handles custom ranges: swapped, clamped to today, compared with the span before", () => {
    const p = parseReportPeriod({ p: "custom", from: "2026-12-30", to: "2026-12-01" }, NOW);
    expect([p.fromDay, p.toDay]).toEqual(["2026-12-01", "2026-12-18"]);
    expect([p.compare?.fromDay, p.compare?.toDay]).toEqual(["2026-11-13", "2026-11-30"]);
    expect(p.prevAnchor).toBeNull();
    expect(periodDays(p)).toBe(18);
  });

  it("accepts legacy links (month=, p=30) and never goes into the future", () => {
    expect(parseReportPeriod({ month: "2026-10" }, NOW).fromDay).toBe("2026-10-01");
    const last30 = parseReportPeriod({ p: "30" }, NOW);
    expect([last30.unit, last30.fromDay, last30.toDay]).toEqual(["custom", "2026-11-19", "2026-12-18"]);
    expect(parseReportPeriod({ p: "day", d: "2027-05-01" }, NOW).fromDay).toBe("2026-12-18");
    expect(parseReportPeriod({ p: "day", d: "2026-02-30" }, NOW).fromDay).toBe("2026-12-18");
    expect(parseReportPeriod({ p: "custom" }, NOW).unit).toBe("month");
    expect(parseReportPeriod({ cmp: "none" }, NOW).compare).toBeNull();
  });

  it("round-trips through its link params", () => {
    for (const params of [
      { p: "week", d: "2026-11-03" },
      { p: "custom", from: "2026-10-01", to: "2026-10-31", cmp: "yoy" },
    ]) {
      const p = parseReportPeriod(params, NOW);
      const again = parseReportPeriod(reportPeriodParams(p), NOW);
      expect([again.unit, again.fromDay, again.toDay, again.compareMode]).toEqual([
        p.unit,
        p.fromDay,
        p.toDay,
        p.compareMode,
      ]);
    }
  });
});

describe("compareChange", () => {
  it("colours rises good, or bad for costs, and has no ratio from zero", () => {
    expect(compareChange("120", "100")).toMatchObject({ tone: "good" });
    expect(compareChange("120", "100")?.ratio.toString()).toBe("0.2");
    expect(compareChange("120", "100", true)?.tone).toBe("bad");
    expect(compareChange("80", "100", true)?.tone).toBe("good");
    expect(compareChange("100.2", "100")?.tone).toBe("flat");
    expect(compareChange("5", "0")).toBeNull();
    expect(compareChange("5", null)).toBeNull();
  });
});

describe("abcAnalysis", () => {
  it("classes by the share where each item starts, losses always C", () => {
    const rows = abcAnalysis(
      [
        { k: "x", v: "10" },
        { k: "a", v: "50" },
        { k: "b", v: "35" },
        { k: "c", v: "5" },
        { k: "loss", v: "-3" },
        { k: "zero", v: "0" },
      ],
      (i) => i.v,
    );
    expect(rows.map((r) => `${r.item.k}:${r.cls}`)).toEqual(["a:A", "b:A", "x:B", "c:C", "zero:C", "loss:C"]);
    expect(rows[1]?.cumulative.toString()).toBe("0.85");
    expect(rows[3]?.cumulative.toString()).toBe("1");
  });
  it("is all C with no profit", () => {
    expect(abcAnalysis([{ v: "0" }], (i) => i.v)[0]?.cls).toBe("C");
    expect(abcAnalysis([], (i: { v: string }) => i.v)).toEqual([]);
  });
});

describe("daysOfCover", () => {
  it("divides stock by the daily sales rate", () => {
    expect(daysOfCover("9", "38", 90)?.toFixed(1)).toBe("21.3");
    expect(daysOfCover("0", "5", 30)?.toString()).toBe("0");
    expect(daysOfCover("10", "0", 30)).toBeNull();
  });
});
