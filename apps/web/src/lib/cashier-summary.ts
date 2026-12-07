import { dec } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { accessKey } from "./auth/roles";
import { discountLimitFor } from "./auth/limits";

/**
 * ملخص كل بائعة (D-195): فواتير المحل، والمقبوض نقداً وبنكك، والخصومات، والمرتجعات — حسب من سجّلها.
 * لليوم (إغلاق اليوم) أو لوردية واحدة (نافذة إغلاق الوردية). بلا تكلفة ولا ربح.
 * المرتجعات بمن سجّلها ووقتها، لا ببائعة الفاتورة الأصلية.
 */
export interface CashierRow {
  id: string;
  name: string;
  invoices: number;
  salesSdg: string;
  cashSdg: string;
  bankakSdg: string;
  creditSdg: string;
  discountSdg: string;
  /** الخصم ÷ المجموع قبل الخصم (0–1)، أو null بلا مبيعات */
  discountRatio: string | null;
  /** النسبة قريبة من حد دورها (80% منه فأكثر) */
  discountNearLimit: boolean;
  returns: number;
  returnsSdg: string;
}

export interface CashierSummary {
  rows: CashierRow[];
  total: Omit<CashierRow, "id" | "name" | "discountNearLimit">;
}

type Scope = { range: { start: Date; end: Date } } | { shiftId: string };

export async function cashierSummary(scope: Scope): Promise<CashierSummary> {
  const saleWhere =
    "shiftId" in scope ? { shiftId: scope.shiftId } : { createdAt: { gte: scope.range.start, lt: scope.range.end } };
  const [sales, payments, returns] = await Promise.all([
    prisma.sale.groupBy({
      by: ["cashierId"],
      where: saleWhere,
      _count: { _all: true },
      _sum: { totalSdg: true, subtotalSdg: true, lineDiscountSdg: true, invoiceDiscountSdg: true },
    }),
    prisma.salePayment.findMany({
      where: { sale: saleWhere },
      select: { method: true, amountSdg: true, sale: { select: { cashierId: true } } },
    }),
    prisma.saleReturn.groupBy({
      by: ["cashierId"],
      where: saleWhere,
      _count: { _all: true },
      _sum: { refundSdg: true },
    }),
  ]);

  const ids = [...new Set([...sales.map((s) => s.cashierId), ...returns.map((r) => r.cashierId)])];
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, role: true, staffRoleId: true },
  });
  const limits = new Map(
    await Promise.all(users.map(async (u) => [u.id, await discountLimitFor(accessKey(u))] as const)),
  );

  const zero = () => dec(0);
  const paid = new Map<
    string,
    { CASH: ReturnType<typeof dec>; BANKAK: ReturnType<typeof dec>; CREDIT: ReturnType<typeof dec> }
  >();
  for (const p of payments) {
    const m = paid.get(p.sale.cashierId) ?? { CASH: zero(), BANKAK: zero(), CREDIT: zero() };
    m[p.method] = m[p.method].plus(p.amountSdg.toString());
    paid.set(p.sale.cashierId, m);
  }

  const total = {
    invoices: 0,
    sales: zero(),
    subtotal: zero(),
    cash: zero(),
    bankak: zero(),
    credit: zero(),
    discount: zero(),
    returns: 0,
    returnsSdg: zero(),
  };
  const rows: CashierRow[] = users
    .map((u) => {
      const s = sales.find((x) => x.cashierId === u.id);
      const r = returns.find((x) => x.cashierId === u.id);
      const p = paid.get(u.id) ?? { CASH: zero(), BANKAK: zero(), CREDIT: zero() };
      const subtotal = dec(s?._sum.subtotalSdg?.toString() ?? "0");
      const discount = dec(s?._sum.lineDiscountSdg?.toString() ?? "0").plus(
        s?._sum.invoiceDiscountSdg?.toString() ?? "0",
      );
      const ratio = subtotal.gt(0) ? discount.div(subtotal) : null;
      const limit = limits.get(u.id) ?? 0;
      const salesSdg = dec(s?._sum.totalSdg?.toString() ?? "0");
      const returnsSdg = dec(r?._sum.refundSdg?.toString() ?? "0");
      total.invoices += s?._count._all ?? 0;
      total.sales = total.sales.plus(salesSdg);
      total.subtotal = total.subtotal.plus(subtotal);
      total.cash = total.cash.plus(p.CASH);
      total.bankak = total.bankak.plus(p.BANKAK);
      total.credit = total.credit.plus(p.CREDIT);
      total.discount = total.discount.plus(discount);
      total.returns += r?._count._all ?? 0;
      total.returnsSdg = total.returnsSdg.plus(returnsSdg);
      return {
        id: u.id,
        name: u.name,
        invoices: s?._count._all ?? 0,
        salesSdg: salesSdg.toFixed(0),
        cashSdg: p.CASH.toFixed(0),
        bankakSdg: p.BANKAK.toFixed(0),
        creditSdg: p.CREDIT.toFixed(0),
        discountSdg: discount.toFixed(0),
        discountRatio: ratio?.toFixed(4) ?? null,
        discountNearLimit: !!ratio && limit > 0 && ratio.mul(100).gte(dec(limit).mul("0.8")),
        returns: r?._count._all ?? 0,
        returnsSdg: returnsSdg.toFixed(0),
      };
    })
    .sort((a, b) => dec(b.salesSdg).cmp(a.salesSdg));

  return {
    rows,
    total: {
      invoices: total.invoices,
      salesSdg: total.sales.toFixed(0),
      cashSdg: total.cash.toFixed(0),
      bankakSdg: total.bankak.toFixed(0),
      creditSdg: total.credit.toFixed(0),
      discountSdg: total.discount.toFixed(0),
      discountRatio: total.subtotal.gt(0) ? total.discount.div(total.subtotal).toFixed(4) : null,
      returns: total.returns,
      returnsSdg: total.returnsSdg.toFixed(0),
    },
  };
}
