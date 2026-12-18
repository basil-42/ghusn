import { describe, expect, it } from "vitest";
import {
  applyPromotion,
  freeWrapDiscount,
  freeWrapRemaining,
  promoMargin,
  promoUnitPrice,
  promotionCovers,
  promotionStatus,
} from "../src/promotion";

describe("promoUnitPrice", () => {
  it("rounds up with the price steps", () => {
    expect(promoUnitPrice(81_000, 15).toFixed()).toBe("69000"); // 68,850 → 69,000
    expect(promoUnitPrice(110_000, 15).toFixed()).toBe("94000"); // 93,500 → 94,000
    expect(promoUnitPrice(25_000, 10).toFixed()).toBe("22500");
    expect(promoUnitPrice(300_000, 10).toFixed()).toBe("270000");
  });
  it("never exceeds the list price", () => {
    expect(promoUnitPrice(1_000, 1).toFixed()).toBe("1000");
  });
  it("rejects out-of-range percents", () => {
    expect(() => promoUnitPrice(10_000, 0)).toThrow();
    expect(() => promoUnitPrice(10_000, 95)).toThrow();
  });
});

describe("applyPromotion", () => {
  const base = { listPriceSdg: 81_000, avgCostUsd: "20", sdgPerUsd: "2500" }; // cost = 50,000 SDG
  it("picks the biggest percent only (no stacking)", () => {
    const r = applyPromotion({
      ...base,
      candidates: [
        { id: "a", percent: 10 },
        { id: "b", percent: 15 },
      ],
    });
    expect(r?.id).toBe("b");
    expect(r?.unitPriceSdg.toFixed()).toBe("69000");
  });
  it("is excluded when the price falls below cost", () => {
    expect(applyPromotion({ ...base, candidates: [{ id: "a", percent: 40 }] })).toBeNull(); // 48,600 < 50,000
  });
  it("applies when cost is unknown", () => {
    expect(applyPromotion({ ...base, avgCostUsd: 0, candidates: [{ id: "a", percent: 40 }] })?.id).toBe("a");
  });
  it("returns null with no candidates or no price", () => {
    expect(applyPromotion({ ...base, candidates: [] })).toBeNull();
    expect(applyPromotion({ ...base, listPriceSdg: 0, candidates: [{ id: "a", percent: 10 }] })).toBeNull();
  });
});

describe("promoMargin", () => {
  it("is the margin on the promo price", () => {
    expect(promoMargin({ promoPriceSdg: 100_000, avgCostUsd: 30, sdgPerUsd: 2_000 })?.toFixed(2)).toBe("0.40");
    expect(promoMargin({ promoPriceSdg: 100_000, avgCostUsd: 0, sdgPerUsd: 2_000 })).toBeNull();
  });
});

describe("promotionStatus / promotionCovers", () => {
  const w = { startsAt: new Date("2027-03-15T00:00:00+02:00"), endsAt: new Date("2027-03-22T00:00:00+02:00") };
  it("follows the window and the stop", () => {
    expect(promotionStatus({ ...w, stoppedAt: null }, new Date("2027-03-14T12:00:00Z"))).toBe("scheduled");
    expect(promotionStatus({ ...w, stoppedAt: null }, new Date("2027-03-21T21:59:00Z"))).toBe("active");
    expect(promotionStatus({ ...w, stoppedAt: null }, new Date("2027-03-21T22:00:00Z"))).toBe("ended");
    expect(
      promotionStatus({ ...w, stoppedAt: new Date("2027-03-16T00:00:00Z") }, new Date("2027-03-17T00:00:00Z")),
    ).toBe("stopped");
  });
  it("matches by scope", () => {
    const item = { productId: "p1", categoryId: "c1" };
    expect(promotionCovers({ scope: "ALL", categoryIds: [], productIds: [] }, item)).toBe(true);
    expect(promotionCovers({ scope: "CATEGORY", categoryIds: ["c1"], productIds: [] }, item)).toBe(true);
    expect(promotionCovers({ scope: "PRODUCTS", categoryIds: ["c1"], productIds: ["p2"] }, item)).toBe(false);
  });
});

describe("freeWrapDiscount (D-212)", () => {
  const rule = { id: "w", minTotalSdg: 100_000, maxWrapSize: "MEDIUM" as const };
  const lines = [
    { size: "SMALL" as const, lineTotalSdg: 5_000 },
    { size: "MEDIUM" as const, lineTotalSdg: 9_000 },
    { size: "LARGE" as const, lineTotalSdg: 15_000 },
  ];
  it("waives regular-tier pieces up to the max size above the threshold", () => {
    expect(freeWrapDiscount({ rule, tier: "REGULAR", subtotalSdg: 100_000, lines }).toFixed()).toBe("14000");
  });
  it("does nothing below the threshold, for premium, or without a rule", () => {
    expect(freeWrapDiscount({ rule, tier: "REGULAR", subtotalSdg: 99_999, lines }).toFixed()).toBe("0");
    expect(freeWrapDiscount({ rule, tier: "PREMIUM", subtotalSdg: 200_000, lines }).toFixed()).toBe("0");
    expect(freeWrapDiscount({ rule: null, tier: "REGULAR", subtotalSdg: 200_000, lines }).toFixed()).toBe("0");
  });
  it("tells how much is left", () => {
    expect(freeWrapRemaining(rule, 84_000).toFixed()).toBe("16000");
    expect(freeWrapRemaining(rule, 120_000).toFixed()).toBe("0");
  });
});
