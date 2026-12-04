import { dec, sum, type PeriodSpan } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { itemSales, netQty, netSdg } from "./insights";
import { periodReport } from "./reports";
import { shiftSummary } from "./shifts";

/**
 * إغلاق اليوم (D-182): كيف كان اليوم، وهل المال كله في مكانه. نفس تعريفات «الأرباح والخسائر»:
 * فواتير المحل بوقت البيع، وطلبات المتجر بتاريخ التسليم، والمرتجعات بتاريخها — بتوقيت الخرطوم.
 * المقبوض = ما دُفع فعلاً ذلك اليوم بكل طريقة (فواتير المحل + دفعات طلبات المتجر).
 */

export const PAY_LABELS = {
  CASH: "نقد",
  BANKAK: "بنكك",
  CREDIT: "رصيد استبدال",
  COD: "الدفع عند الاستلام (مع التوصيل)",
} as const;
export type PayKey = keyof typeof PAY_LABELS;

const s = (v: { toString(): string } | null | undefined) => v?.toString() ?? "0";

async function payments(range: { start: Date; end: Date }) {
  const within = { gte: range.start, lt: range.end };
  const [sale, order, refunds] = await Promise.all([
    prisma.salePayment.groupBy({
      by: ["method"],
      where: { sale: { createdAt: within } },
      _sum: { amountSdg: true },
    }),
    prisma.orderPayment.groupBy({
      by: ["method", "channel"],
      where: { receivedAt: within },
      _sum: { amountSdg: true },
    }),
    prisma.returnRefund.groupBy({
      by: ["method"],
      where: { createdAt: within },
      _sum: { amountSdg: true },
    }),
  ]);
  const by = new Map<PayKey, ReturnType<typeof dec>>();
  const add = (k: PayKey, v: string) => by.set(k, (by.get(k) ?? dec(0)).plus(v));
  for (const p of sale) add(p.method, s(p._sum.amountSdg));
  for (const p of order) {
    // في المحل: بقناة الدفع؛ بنكك مسبقاً؛ عند الاستلام: يحصّله المندوب
    const key: PayKey = p.method === "COD" ? "COD" : p.method === "BANKAK" ? "BANKAK" : (p.channel ?? "CASH");
    add(key, s(p._sum.amountSdg));
  }
  const total = sum([...by.values()]);
  const rows = (Object.keys(PAY_LABELS) as PayKey[])
    .filter((k) => by.has(k) && !by.get(k)!.isZero())
    .map((k) => ({
      key: k,
      label: PAY_LABELS[k],
      amountSdg: by.get(k)!.toFixed(0),
      share: total.gt(0) ? by.get(k)!.div(total).toFixed(4) : null,
    }));
  return {
    rows,
    totalSdg: total.toFixed(0),
    refunds: refunds
      .filter((r) => !dec(s(r._sum.amountSdg)).isZero())
      .map((r) => ({
        key: r.method as PayKey,
        label: PAY_LABELS[r.method],
        amountSdg: dec(s(r._sum.amountSdg)).toFixed(0),
      })),
  };
}

/** الورديات التي فُتحت أو أُغلقت في اليوم، والمفتوحة الآن إن كان اليوم هو اليوم الجاري. */
async function dayShifts(range: { start: Date; end: Date }, includeOpen: boolean) {
  const within = { gte: range.start, lt: range.end };
  const shifts = await prisma.shift.findMany({
    where: {
      OR: [{ openedAt: within }, { closedAt: within }, ...(includeOpen ? [{ closedAt: null }] : [])],
    },
    orderBy: { openedAt: "asc" },
    select: { id: true },
  });
  const all = await Promise.all(shifts.map((x) => shiftSummary(x.id)));
  return all
    .filter((x): x is NonNullable<typeof x> => !!x)
    .map((x) => ({
      id: x.id,
      userName: x.userName,
      openedAt: x.openedAt,
      closedAt: x.closedAt,
      closedByName: x.closedByName,
      salesCount: x.salesCount,
      totalSdg: x.totalSdg,
      expectedCashSdg: x.expectedCashSdg,
      countedCashSdg: x.countedCashSdg,
      differenceSdg: x.differenceSdg,
    }));
}

async function dayExpenses(range: { start: Date; end: Date }) {
  const rows = await prisma.expense.findMany({
    where: { spentAt: { gte: range.start, lt: range.end }, voidedAt: null },
    orderBy: { spentAt: "asc" },
    select: {
      id: true,
      amount: true,
      currencyCode: true,
      note: true,
      category: { select: { name: true } },
      createdBy: { select: { name: true } },
    },
  });
  return rows.map((e) => ({
    id: e.id,
    category: e.category.name,
    amount: e.amount.toString(),
    currencyCode: e.currencyCode,
    note: e.note,
    by: e.createdBy?.name ?? null,
  }));
}

/**
 * أرقام إغلاق اليوم. `withProfit` للمالك والمديرة فقط — بدونه لا تُحسب التكلفة ولا الربح ولا تُرسل للمتصفح.
 */
export async function dayClose(span: PeriodSpan, opts: { withProfit: boolean; compare: PeriodSpan | null }) {
  const [r, prev, pay, shifts, expenses, items] = await Promise.all([
    periodReport(span),
    opts.compare ? periodReport(opts.compare) : Promise.resolve(null),
    payments(span),
    dayShifts(span, span.partial),
    dayExpenses(span),
    itemSales(span),
  ]);
  const invoices = r.salesCount + r.ordersCount;
  const grossSdg = dec(r.salesSdg).plus(r.ordersSdg);
  const prevInvoices = prev ? prev.salesCount + prev.ordersCount : 0;
  const top = items
    .map((i) => ({ label: i.label, qty: netQty(i), sdg: netSdg(i) }))
    .filter((i) => i.qty.gt(0))
    .sort((a, b) => b.qty.cmp(a.qty) || b.sdg.cmp(a.sdg))
    .slice(0, 5)
    .map((i) => ({ label: i.label, qty: i.qty.toFixed(), sdg: i.sdg.toFixed(0) }));
  const expensesSdg = sum(expenses.filter((e) => e.currencyCode === "SDG").map((e) => e.amount)).toFixed(0);

  return {
    salesCount: r.salesCount,
    salesSdg: dec(r.salesSdg).toFixed(0),
    ordersCount: r.ordersCount,
    ordersSdg: dec(r.ordersSdg).toFixed(0),
    returnsCount: r.returnsCount,
    refundSdg: dec(r.refundSdg).toFixed(0),
    discountsSdg: dec(r.discountsSdg).toFixed(0),
    netSalesSdg: r.netSalesSdg,
    invoices,
    avgInvoiceSdg: invoices ? grossSdg.div(invoices).toFixed(0) : null,
    payments: pay,
    shifts,
    expenses,
    expensesSdg,
    top,
    prev: prev
      ? {
          netSalesSdg: prev.netSalesSdg,
          invoices: prevInvoices,
          avgInvoiceSdg: prevInvoices ? dec(prev.salesSdg).plus(prev.ordersSdg).div(prevInvoices).toFixed(0) : null,
          refundSdg: dec(prev.refundSdg).toFixed(0),
          grossProfitUsd: opts.withProfit ? prev.grossProfitUsd : null,
        }
      : null,
    profit: opts.withProfit
      ? {
          grossProfitUsd: r.grossProfitUsd,
          grossMargin: r.grossMargin,
          expensesUsd: r.expensesUsd,
          netProfitUsd: r.netProfitUsd,
        }
      : null,
  };
}

export type DayClose = Awaited<ReturnType<typeof dayClose>>;
