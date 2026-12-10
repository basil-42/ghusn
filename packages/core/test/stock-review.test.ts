import { describe, expect, it } from "vitest";
import { stockReviewFlags, type StockReviewInput } from "../src";

const base: StockReviewInput = {
  qty: "10",
  avgCostUsd: "10",
  priceSdg: "40000",
  sdgPerUsd: "2500",
  minMargin: "0.25",
  maxSiblingPriceSdg: "40000",
};

describe("stockReviewFlags (D-203)", () => {
  it("healthy item has no flags", () => {
    // 40,000 / 2,500 = 16 $ ; margin (16-10)/16 = 37.5%
    expect(stockReviewFlags(base)).toEqual([]);
  });
  it("price below cost is a loss", () => {
    expect(stockReviewFlags({ ...base, priceSdg: "20000", maxSiblingPriceSdg: "20000" })).toEqual(["LOSS"]);
  });
  it("profitable but under the minimum margin", () => {
    // 30,000 / 2,500 = 12 $ ; margin 16.7%
    expect(stockReviewFlags({ ...base, priceSdg: "30000", maxSiblingPriceSdg: "30000" })).toEqual(["LOW_MARGIN"]);
  });
  it("stock with zero cost, and no loss check without cost", () => {
    expect(stockReviewFlags({ ...base, avgCostUsd: "0" })).toEqual(["NO_COST"]);
  });
  it("zero stock with zero cost is fine", () => {
    expect(stockReviewFlags({ ...base, qty: "0", avgCostUsd: "0" })).toEqual([]);
  });
  it("negative stock", () => {
    expect(stockReviewFlags({ ...base, qty: "-2" })).toEqual(["NEGATIVE"]);
  });
  it("price under a tenth of the highest sibling is odd (the 400 ml lotion case)", () => {
    expect(
      stockReviewFlags({ ...base, qty: "1", avgCostUsd: "0", priceSdg: "500", maxSiblingPriceSdg: "120000" }),
    ).toEqual(["NO_COST", "ODD_PRICE"]);
  });
  it("no exchange rate skips loss and margin", () => {
    expect(stockReviewFlags({ ...base, priceSdg: "1000", sdgPerUsd: null, maxSiblingPriceSdg: "1000" })).toEqual([]);
  });
  it("no price skips price checks", () => {
    expect(stockReviewFlags({ ...base, priceSdg: null })).toEqual([]);
  });
});
