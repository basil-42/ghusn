import { describe, expect, it } from "vitest";
import { allocateSupplierPayments, supplierStatement } from "../src";

const d = (day: string) => new Date(`${day}T10:00:00Z`);
const e = (id: string, day: string, amount: string, voided = false) => ({ id, occurredAt: d(day), amount, voided });

const ledger = [
  e("p2", "2026-11-30", "7000000"),
  e("p3", "2026-11-30", "15000000"),
  e("pay1", "2026-12-01", "-10000000"),
  e("p4", "2026-12-03", "3000000"),
  e("p5", "2026-12-03", "3000000"),
  e("bad", "2026-12-03", "-999", true),
  e("pay2", "2026-12-04", "-12000000"),
  e("p6", "2026-12-05", "7000000"),
  e("p7", "2026-12-05", "50"),
  e("pay3", "2026-12-08", "-6000000"),
];

describe("supplierStatement (D-204)", () => {
  it("opening, running balance, totals and closing for a period", () => {
    const s = supplierStatement(ledger, { start: d("2026-12-01"), end: null });
    expect(s.opening.toString()).toBe("22000000");
    expect(s.lines.map((l) => l.balance?.toString())).toEqual([
      "12000000",
      "15000000",
      "18000000",
      "6000000",
      "13000000",
      "13000050",
      "7000050",
    ]);
    expect(s.debitTotal.toString()).toBe("13000050");
    expect(s.creditTotal.toString()).toBe("28000000");
    expect([s.debitCount, s.creditCount]).toEqual([4, 3]);
    expect(s.closing.toString()).toBe("7000050");
  });

  it("voided entries are hidden by default and shown without balance on request", () => {
    expect(supplierStatement(ledger, { start: null, end: null }).lines.some((l) => l.entry.id === "bad")).toBe(false);
    const all = supplierStatement(ledger, { start: null, end: null }, true);
    const bad = all.lines.find((l) => l.entry.id === "bad");
    expect(bad?.balance).toBeNull();
    expect(bad?.credit?.toString()).toBe("999");
    expect(all.closing.toString()).toBe("7000050");
  });

  it("end is exclusive and later entries are ignored", () => {
    const s = supplierStatement(ledger, { start: d("2026-12-01"), end: new Date("2026-12-04T00:00:00Z") });
    expect(s.lines.map((l) => l.entry.id)).toEqual(["pay1", "p4", "p5"]);
    expect(s.closing.toString()).toBe("18000000");
  });

  it("an empty period keeps the opening as closing", () => {
    const s = supplierStatement(ledger, { start: d("2027-01-01"), end: null });
    expect(s.lines).toHaveLength(0);
    expect(s.opening.toString()).toBe("7000050");
    expect(s.closing.toString()).toBe("7000050");
  });
});

describe("allocateSupplierPayments (D-204)", () => {
  const active = ledger.filter((x) => !x.voided);

  it("pays the oldest debts first", () => {
    const { debts, unappliedCredit } = allocateSupplierPayments(active);
    const open = debts.filter((x) => x.remaining.gt(0)).map((x) => [x.entry.id, x.remaining.toString()]);
    expect(open).toEqual([
      ["p6", "7000000"],
      ["p7", "50"],
    ]);
    expect(unappliedCredit.toString()).toBe("0");
  });

  it("splits a debt that is partly paid", () => {
    const { debts } = allocateSupplierPayments([
      e("a", "2026-12-01", "100"),
      e("b", "2026-12-02", "100"),
      e("x", "2026-12-03", "-150"),
    ]);
    expect(debts.map((x) => [x.paid.toString(), x.remaining.toString()])).toEqual([
      ["100", "0"],
      ["50", "50"],
    ]);
  });

  it("a payment made before the purchase still covers it, and overpayment stays as credit", () => {
    const { debts, unappliedCredit } = allocateSupplierPayments([
      e("x", "2026-12-01", "-300"),
      e("a", "2026-12-02", "100"),
    ]);
    expect(debts[0]?.remaining.toString()).toBe("0");
    expect(unappliedCredit.toString()).toBe("200");
  });
});
