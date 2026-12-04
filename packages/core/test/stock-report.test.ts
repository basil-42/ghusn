import { describe, expect, it } from "vitest";
import { ageBucket, ageDays, annualTurnover, coverDays, dec, expiresSoon, stockFlag } from "../src";

const now = new Date("2026-12-04T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

describe("stock aging (D-184)", () => {
  it("puts batches in 0–30 / 31–90 / 91–180 / 180+ buckets", () => {
    expect(ageDays(daysAgo(0), now)).toBe(0);
    expect(ageBucket(daysAgo(30), now)).toBe("0-30");
    expect(ageBucket(daysAgo(31), now)).toBe("31-90");
    expect(ageBucket(daysAgo(90), now)).toBe("31-90");
    expect(ageBucket(daysAgo(180), now)).toBe("91-180");
    expect(ageBucket(daysAgo(181), now)).toBe("180+");
  });
  it("flags expiry within 60 days, including already expired", () => {
    expect(expiresSoon(new Date("2027-01-20"), now)).toBe(true);
    expect(expiresSoon(new Date("2026-11-01"), now)).toBe(true);
    expect(expiresSoon(new Date("2027-03-01"), now)).toBe(false);
    expect(expiresSoon(null, now)).toBe(false);
  });
});

describe("turnover and cover", () => {
  it("annualises 90-day COGS against stock value", () => {
    // 1,000$ تكلفة مباع في 90 يوماً على مخزون 1,000$ ← 4.06 مرة في السنة، يكفي 90 يوماً
    expect(annualTurnover("1000", "1000")?.toFixed(2)).toBe("4.06");
    expect(coverDays("1000", "1000")?.toFixed(0)).toBe("90");
    expect(annualTurnover("100", "0")).toBeNull();
    expect(coverDays("500", "0")).toBeNull();
  });
  it("flags reorder below lead time, overstock above 180 days, and unsold", () => {
    expect(stockFlag(dec(20), "100", 30)).toBe("reorder");
    expect(stockFlag(dec(200), "100", 30)).toBe("overstock");
    expect(stockFlag(dec(90), "100", 30)).toBeNull();
    expect(stockFlag(null, "100", 30)).toBe("unsold");
    expect(stockFlag(null, "0", 30)).toBeNull();
  });
});
