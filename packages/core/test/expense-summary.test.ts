import { describe, expect, it } from "vitest";
import { expenseChange, expenseSummary, type ExpenseSummaryItem } from "../src";

const item = (o: Partial<ExpenseSummaryItem>): ExpenseSummaryItem => ({
  categoryId: "rent",
  categoryName: "إيجار",
  walletId: "cash",
  walletName: "الخزنة",
  currencyCode: "SDG",
  amount: "0",
  amountUsd: "0",
  sdgPerUsd: "2400",
  voided: false,
  ...o,
});

describe("expenseSummary (D-207)", () => {
  const s = expenseSummary([
    item({ amount: "2400000", amountUsd: "1000" }),
    item({ categoryId: "ship", categoryName: "ترحيل", amount: "24000", amountUsd: "10" }),
    item({ categoryId: "ship", categoryName: "ترحيل", amount: "48000", amountUsd: "20" }),
    item({
      walletId: "qar",
      walletName: "الريال",
      currencyCode: "QAR",
      categoryId: "ship",
      categoryName: "ترحيل",
      amount: "36.4",
      amountUsd: "10",
      sdgPerUsd: "2500",
    }),
    item({ amount: "999999", amountUsd: "400", voided: true }),
  ]);

  it("totals skip voided; SDG keeps SDG amounts and converts others at their day rate", () => {
    expect(s.count).toBe(4);
    expect(s.totalUsd.toString()).toBe("1040");
    expect(s.totalSdg.toString()).toBe(String(2400000 + 24000 + 48000 + 25000));
  });

  it("categories sorted by size with share of the USD total", () => {
    expect(s.byCategory.map((c) => [c.name, c.count, c.usd.toString()])).toEqual([
      ["إيجار", 1, "1000"],
      ["ترحيل", 3, "40"],
    ]);
    expect(s.byCategory[1]?.share.toFixed(4)).toBe("0.0385");
  });

  it("wallets keep their own currency", () => {
    expect(s.byWallet.map((w) => [w.name, w.amount.toString(), w.currencyCode])).toEqual([
      ["الخزنة", "2472000", "SDG"],
      ["الريال", "36.4", "QAR"],
    ]);
  });

  it("empty period", () => {
    const e = expenseSummary([]);
    expect([e.count, e.totalUsd.toString(), e.byCategory.length]).toEqual([0, "0", 0]);
  });
});

describe("expenseChange", () => {
  it("relative change, null when the previous period is zero", () => {
    expect(expenseChange("112", "100")?.toString()).toBe("0.12");
    expect(expenseChange("50", "0")).toBeNull();
  });
});
