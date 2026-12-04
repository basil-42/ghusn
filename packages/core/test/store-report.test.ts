import { describe, expect, it } from "vitest";
import { buyerStats, durationParts, isLapsed, isLateOrder, median } from "../src";

const d = (s: string) => new Date(`${s}T10:00:00Z`);

describe("buyerStats (D-183)", () => {
  it("splits new and returning, and counts repeat buyers", () => {
    const start = d("2026-11-01");
    const firstAt = new Map([
      ["old", d("2026-08-01")],
      ["new1", d("2026-11-05")],
      ["new2", d("2026-11-10")],
    ]);
    const s = buyerStats(
      [
        { customerId: "old", at: d("2026-11-03") },
        { customerId: "new1", at: d("2026-11-05") },
        { customerId: "new2", at: d("2026-11-10") },
        { customerId: "new2", at: d("2026-11-20") },
      ],
      firstAt,
      start,
    );
    expect(s).toMatchObject({ buyers: 3, newCount: 2, returning: 1, repeat: 2 });
    expect(s.repeatRate?.toFixed(4)).toBe("0.6667");
    expect(buyerStats([], firstAt, start).repeatRate).toBeNull();
  });
});

describe("isLapsed", () => {
  const now = d("2026-12-04");
  it("needs two purchases and 90 quiet days", () => {
    expect(isLapsed(2, d("2026-08-01"), now)).toBe(true);
    expect(isLapsed(1, d("2026-01-01"), now)).toBe(false);
    expect(isLapsed(5, d("2026-10-01"), now)).toBe(false);
    expect(isLapsed(3, null, now)).toBe(false);
  });
});

describe("median and durations", () => {
  it("ignores one extreme order", () => {
    expect(median([1, 2, 300])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it("formats hours as minutes, hours or days", () => {
    expect(durationParts(0.5)).toEqual({ value: "30", unit: "minute" });
    expect(durationParts(3)).toEqual({ value: "3", unit: "hour" });
    expect(durationParts(33.6)).toEqual({ value: "1.4", unit: "day" });
  });
  it("flags open orders older than 48 hours", () => {
    const now = d("2026-12-04");
    expect(isLateOrder("PREPARING", d("2026-12-01"), now)).toBe(true);
    expect(isLateOrder("NEW", d("2026-12-03"), now)).toBe(false);
    expect(isLateOrder("DELIVERED", d("2026-11-01"), now)).toBe(false);
  });
});
