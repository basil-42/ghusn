import { describe, expect, it } from "vitest";
import { priceRange, productStockState } from "../src";

describe("productStockState (D-201)", () => {
  it("zero or negative is out", () => {
    expect(productStockState("0", "3")).toBe("OUT");
    expect(productStockState("-1", "3")).toBe("OUT");
  });
  it("at or below the threshold is low", () => {
    expect(productStockState("3", "3")).toBe("LOW");
    expect(productStockState("0.5", "1")).toBe("LOW");
  });
  it("above the threshold is ok", () => {
    expect(productStockState("4", "3")).toBe("OK");
    expect(productStockState("1", "0")).toBe("OK");
  });
});

describe("priceRange (D-201)", () => {
  it("single price", () => {
    expect(priceRange(["18500.00"])).toEqual({ min: "18500", max: "18500", missing: false });
  });
  it("min and max across variants", () => {
    expect(priceRange(["42000", "35000", "38000"])).toEqual({ min: "35000", max: "42000", missing: false });
  });
  it("a variant without a price is flagged", () => {
    expect(priceRange(["22000", null])).toEqual({ min: "22000", max: "22000", missing: true });
    expect(priceRange([null])).toEqual({ min: null, max: null, missing: true });
  });
  it("no variants", () => {
    expect(priceRange([])).toEqual({ min: null, max: null, missing: false });
  });
});
