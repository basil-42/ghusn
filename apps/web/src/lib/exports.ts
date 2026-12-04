import { dec, shopDay, shopDayStart, variantLabel, type AdjustmentReason, type PeriodSpan } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { monthlyTrend, periodReport, type TrendRow } from "./reports";
import { walletFlows, type WalletFlow } from "./wallets";
import { cancellationReport, discountReport, returnReport } from "./discounts-report";
import { reasonLabel } from "./return-reasons";
import {
  SHIPMENT_PERIOD_LABELS,
  salesTimes,
  shipmentReport,
  type ShipmentPeriod,
  type ShipmentView,
  type SupplierView,
} from "./purchasing-report";
import { daysLabel } from "./format";
import { REASON_LABELS } from "./stock-adjustments";
import {
  breakdownInsights,
  itemSales,
  profitInsights,
  profitUsd,
  staffInsights,
  stockInsights,
  type ItemSales,
  type Range,
} from "./insights";
import { abcReport, type AbcRow } from "./product-report";
import { customersReport, type CustomersReport } from "./store-reports";
import { stockReport, type StockReport } from "./stock-report";
import { sheet, type Sheet } from "./xlsx";

/**
 * التصدير إلى Excel (D-117): التقرير الشهري، المبيعات، المصاريف، المخزون وقيمته.
 * كل الأرقام من نفس دوال الشاشات (لا حساب مكرر)، والمبالغ بعملتها وبالدولار.
 */

const MAX_DAYS = 366;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** فترة بأيام المحل [من، إلى] شاملة — الافتراضي الشهر الحالي حتى اليوم. */
export function parseDayRange(params: { from?: string | null; to?: string | null }) {
  const today = shopDay(new Date());
  const toDay = params.to && DAY.test(params.to) ? params.to : today;
  const fromDay = params.from && DAY.test(params.from) ? params.from : `${toDay.slice(0, 7)}-01`;
  const [a, b] = fromDay <= toDay ? [fromDay, toDay] : [toDay, fromDay];
  const start = shopDayStart(a);
  let end = new Date(shopDayStart(b).getTime() + 36 * 3_600_000);
  end = shopDayStart(shopDay(end));
  if ((end.getTime() - start.getTime()) / 86_400_000 > MAX_DAYS) {
    throw new RangeError("الفترة أطول من سنة — اختاري فترة أقصر.");
  }
  return { fromDay: a, toDay: b, start, end };
}

const fmtUsd = (v: string) => dec(v).toFixed(2);

// ---------- الأرباح والخسائر (أي فترة — D-182) ----------

export async function profitLossSheets(range: { start: Date; end: Date }, label: string): Promise<Sheet<never>[]> {
  const r = await periodReport(range);
  type Line = { label: string; usd: string | null; sdg?: string | null; strong?: boolean };
  const neg = (v: string) => dec(v).neg().toFixed(2);
  const lines: Line[] = [
    {
      label: `المبيعات (${r.salesCount} فاتورة + ${r.ordersCount} طلب متجر)`,
      usd: r.revenueUsd,
      sdg: dec(r.salesSdg).plus(r.ordersSdg).toFixed(0),
    },
    { label: `المرتجعات (${r.returnsCount})`, usd: neg(r.refundUsd), sdg: dec(r.refundSdg).neg().toFixed(0) },
    { label: "صافي المبيعات", usd: r.netRevenueUsd, sdg: r.netSalesSdg, strong: true },
    { label: "تكلفة البضاعة المباعة", usd: neg(r.netCogsUsd) },
    { label: "مجمل الربح", usd: r.grossProfitUsd, strong: true },
    { label: "المصاريف", usd: neg(r.expensesUsd) },
    { label: "خسائر المخزون (سالب = مكسب)", usd: neg(r.stockLossUsd) },
    { label: "فروقات الصندوق", usd: fmtUsd(r.cashDifferenceUsd), sdg: r.cashDifferenceSdg },
    { label: "صافي الربح", usd: r.netProfitUsd, strong: true },
  ];
  return [
    sheet<Line>({
      name: "الربح والخسارة",
      title: `الأرباح والخسائر — ${label}`,
      columns: [
        { header: "البند", value: (l) => l.label, width: 40 },
        { header: "بالدولار", kind: "usd", value: (l) => l.usd },
        { header: "بالجنيه (للمعلومة)", kind: "sdg", value: (l) => l.sdg ?? null },
      ],
      rows: lines,
      note: r.grossMargin ? `هامش مجمل الربح: ${dec(r.grossMargin).mul(100).toFixed(1)}%` : undefined,
    }),
    sheet<{ name: string; usd: string; original: string }>({
      name: "المصاريف حسب القسم",
      title: `المصاريف — ${label}`,
      columns: [
        { header: "القسم", value: (c) => c.name, width: 28 },
        { header: "بالدولار", kind: "usd", value: (c) => c.usd },
        { header: "المبالغ الأصلية", value: (c) => c.original, width: 36 },
      ],
      rows: r.expensesByCategory.map((c) => ({
        name: c.name,
        usd: c.usd,
        original: c.original.map((o) => `${o.amount} ${o.currencyCode}`).join(" + "),
      })),
      totals: true,
    }),
    sheet<{ label: string; count: number | null; usd: string }>({
      name: "خسائر المخزون",
      title: `خسائر المخزون — ${label} (موجب = خسارة)`,
      columns: [
        { header: "السبب", value: (a) => a.label, width: 32 },
        { header: "العدد", kind: "int", value: (a) => a.count },
        { header: "بالدولار", kind: "usd", value: (a) => a.usd },
      ],
      rows: [
        ...r.adjustmentsByReason.map((a) => ({
          label: REASON_LABELS[a.reason as AdjustmentReason] ?? a.reason,
          count: a.count,
          usd: a.usd,
        })),
        ...(dec(r.stockLossUsd).minus(r.adjustmentsUsd).isZero()
          ? []
          : [
              {
                label: "الشحنات والتكاليف المتأخرة",
                count: null,
                usd: dec(r.stockLossUsd).minus(r.adjustmentsUsd).toFixed(2),
              },
            ]),
      ],
      totals: true,
    }),
    sheet<(typeof r.cashDifferenceByCashier)[number]>({
      name: "فروقات الصندوق",
      title: `فروقات عدّ الورديات — ${label}`,
      columns: [
        { header: "الموظفة", value: (c) => c.name, width: 24 },
        { header: "الورديات", kind: "int", value: (c) => c.shifts },
        { header: "عجز ج.س", kind: "sdg", value: (c) => c.shortSdg },
        { header: "زيادة ج.س", kind: "sdg", value: (c) => c.overSdg },
        { header: "الصافي $", kind: "usd", value: (c) => c.usd },
      ],
      rows: r.cashDifferenceByCashier,
      totals: true,
    }),
  ];
}

// ---------- المبيعات ----------

const FULFILLMENT = { DELIVERY: "توصيل", PICKUP: "استلام من المحل" } as const;
const ORDER_PAYMENT = { COD: "عند الاستلام", IN_SHOP: "في المحل", BANKAK: "بنكك مسبقاً" } as const;
const SALE_PAYMENT = { CASH: "نقداً", BANKAK: "بنكك", CREDIT: "رصيد استبدال" } as const;

export async function salesSheets(range: { start: Date; end: Date; fromDay: string; toDay: string }) {
  const within = { gte: range.start, lt: range.end };
  const [sales, orders, items] = await Promise.all([
    prisma.sale.findMany({
      where: { createdAt: within },
      orderBy: { createdAt: "asc" },
      include: {
        cashier: { select: { name: true } },
        approvedBy: { select: { name: true } },
        customer: { select: { phone: true, name: true } },
        payments: { select: { method: true, amountSdg: true } },
        returns: { select: { refundSdg: true } },
      },
    }),
    prisma.order.findMany({
      where: { status: "DELIVERED", deliveredAt: within },
      orderBy: { deliveredAt: "asc" },
      include: {
        customer: { select: { phone: true } },
      },
    }),
    itemSales(range),
  ]);

  const title = `${range.fromDay} إلى ${range.toDay}`;
  type SaleRow = (typeof sales)[number];
  type OrderRow = (typeof orders)[number];
  return [
    sheet<SaleRow>({
      name: "فواتير المحل",
      title: `فواتير المحل — ${title}`,
      columns: [
        { header: "الفاتورة", value: (s) => s.number, width: 18 },
        { header: "الوقت", kind: "datetime", value: (s) => s.createdAt, width: 18 },
        { header: "البائعة", value: (s) => s.cashier.name, width: 16 },
        { header: "العميل", value: (s) => s.customerName ?? s.customer?.name ?? null, width: 20 },
        { header: "الهاتف", value: (s) => s.customer?.phone ?? null, width: 16 },
        { header: "قبل الخصم ج.س", kind: "sdg", value: (s) => s.subtotalSdg.toString() },
        {
          header: "الخصم ج.س",
          kind: "sdg",
          value: (s) => dec(s.lineDiscountSdg.toString()).plus(s.invoiceDiscountSdg.toString()).toFixed(2),
        },
        { header: "الإجمالي ج.س", kind: "sdg", value: (s) => s.totalSdg.toString() },
        {
          header: "الدفع",
          value: (s) =>
            s.payments.map((p) => `${SALE_PAYMENT[p.method]} ${dec(p.amountSdg.toString()).toFixed(0)}`).join(" + "),
          width: 26,
        },
        {
          header: "مرتجع ج.س",
          kind: "sdg",
          value: (s) => s.returns.reduce((a, r) => a.plus(r.refundSdg.toString()), dec(0)).toFixed(2),
        },
        { header: "سعر الجنيه", kind: "rate", value: (s) => s.sdgPerUsd.toString() },
        { header: "الإيراد $", kind: "usd", value: (s) => s.revenueUsd.toString() },
        { header: "التكلفة $", kind: "usd", value: (s) => s.cogsUsd.toString() },
        {
          header: "الربح $",
          kind: "usd",
          value: (s) => dec(s.revenueUsd.toString()).minus(s.cogsUsd.toString()).toFixed(2),
        },
        { header: "بموافقة", value: (s) => s.approvedBy?.name ?? null, width: 14 },
      ],
      rows: sales,
      totals: true,
    }),
    sheet<OrderRow>({
      name: "طلبات المتجر",
      title: `طلبات المتجر المسلّمة — ${title}`,
      columns: [
        { header: "الطلب", value: (o) => o.number, width: 18 },
        { header: "تاريخ الطلب", kind: "datetime", value: (o) => o.createdAt, width: 18 },
        { header: "التسليم", kind: "datetime", value: (o) => o.deliveredAt, width: 18 },
        { header: "العميل", value: (o) => o.customerName, width: 20 },
        { header: "الهاتف", value: (o) => o.customer.phone, width: 16 },
        { header: "الاستلام", value: (o) => FULFILLMENT[o.fulfillment] },
        { header: "الدفع", value: (o) => ORDER_PAYMENT[o.paymentMethod] },
        { header: "الإجمالي ج.س", kind: "sdg", value: (o) => o.totalSdg.toString() },
        { header: "سعر الجنيه", kind: "rate", value: (o) => o.sdgPerUsd?.toString() ?? null },
        { header: "الإيراد $", kind: "usd", value: (o) => o.revenueUsd?.toString() ?? null },
        { header: "التكلفة $", kind: "usd", value: (o) => o.cogsUsd?.toString() ?? null },
        {
          header: "الربح $",
          kind: "usd",
          value: (o) =>
            dec(o.revenueUsd?.toString() ?? "0")
              .minus(o.cogsUsd?.toString() ?? "0")
              .toFixed(2),
        },
      ],
      rows: orders,
      totals: true,
    }),
    sheet<ItemSales>({
      name: "الأصناف المباعة",
      title: `الأصناف المباعة — ${title}`,
      columns: [
        { header: "الصنف", value: (i) => i.label, width: 34 },
        { header: "SKU", value: (i) => i.sku, width: 14 },
        { header: "القسم", value: (i) => i.category, width: 16 },
        { header: "الكمية المباعة", kind: "qty", value: (i) => i.qty.toFixed() },
        { header: "الإيراد ج.س", kind: "sdg", value: (i) => i.sdg.toFixed(2) },
        { header: "الإيراد $", kind: "usd", value: (i) => i.usd.toFixed(2) },
        { header: "التكلفة $", kind: "usd", value: (i) => i.cost.toFixed(2) },
        { header: "كمية مرتجعة", kind: "qty", value: (i) => i.returnedQty.toFixed() },
        { header: "مرتجع ج.س", kind: "sdg", value: (i) => i.returnedSdg.toFixed(2) },
        { header: "مرتجع $", kind: "usd", value: (i) => i.returnedUsd.toFixed(2) },
        { header: "صافي الربح $", kind: "usd", value: (i) => profitUsd(i).toFixed(2) },
      ],
      rows: [...items].sort((a, b) => profitUsd(b).cmp(profitUsd(a))),
      totals: true,
      note: "صافي الربح = الإيراد − المرتجع − (التكلفة − تكلفة ما عاد سليماً للمخزون). المرتجع بتاريخه، والطلبات عند التسليم.",
    }),
  ];
}

// ---------- المصاريف ----------

export async function expenseSheets(range: { start: Date; end: Date; fromDay: string; toDay: string }) {
  const rows = await prisma.expense.findMany({
    where: { spentAt: { gte: range.start, lt: range.end } },
    orderBy: { spentAt: "asc" },
    include: {
      category: { select: { name: true } },
      wallet: { select: { name: true } },
      createdBy: { select: { name: true } },
      voidedBy: { select: { name: true } },
    },
  });
  type Row = (typeof rows)[number];
  return [
    sheet<Row>({
      name: "المصاريف",
      title: `المصاريف — ${range.fromDay} إلى ${range.toDay} (الإجمالي بلا الملغى)`,
      columns: [
        { header: "الرقم", value: (e) => e.number, width: 16 },
        { header: "التاريخ", kind: "datetime", value: (e) => e.spentAt, width: 18 },
        { header: "القسم", value: (e) => e.category.name, width: 20 },
        { header: "المبلغ", kind: "amount", value: (e) => e.amount.toString() },
        { header: "العملة", value: (e) => e.currencyCode, width: 8 },
        { header: "السعر (وحدة/دولار)", kind: "rate", value: (e) => e.rateUsed.toString() },
        { header: "بالدولار", kind: "usd", value: (e) => (e.voidedAt ? "0" : e.amountUsd.toString()) },
        { header: "المحفظة", value: (e) => e.wallet.name, width: 16 },
        { header: "من سجّل", value: (e) => e.createdBy?.name ?? null, width: 14 },
        { header: "من الوردية", value: (e) => (e.shiftId ? "نعم" : null), width: 10 },
        { header: "ملاحظة", value: (e) => e.note, width: 30 },
        {
          header: "ملغى",
          value: (e) => (e.voidedAt ? `ملغى — ${e.voidedBy?.name ?? ""}: ${e.voidReason ?? ""}` : null),
          width: 30,
        },
      ],
      rows,
      totals: true,
      note: "عمود «المبلغ» بعملات مختلفة — اجمعي «بالدولار» فقط. الملغى بقيمة 0 في عمود الدولار.",
    }),
  ];
}

// ---------- المخزون ----------

export async function stockSheets() {
  const variants = await prisma.productVariant.findMany({
    where: { deletedAt: null, product: { deletedAt: null } },
    orderBy: [{ product: { nameAr: "asc" } }, { sortOrder: "asc" }],
    include: {
      product: { select: { nameAr: true, type: true, category: { select: { nameAr: true } } } },
      stockLevel: true,
    },
  });
  const rows = variants.map((v) => {
    const qty = dec(v.stockLevel?.qty.toString() ?? "0");
    const avg = dec(v.stockLevel?.avgCostUsd.toString() ?? "0");
    const price = v.priceSdg ? dec(v.priceSdg.toString()) : null;
    return {
      label: [v.product.nameAr, variantLabel(v)].filter(Boolean).join(" · "),
      sku: v.sku,
      barcode: v.barcode,
      category: v.product.category.nameAr,
      type: v.product.type === "MATERIAL" ? "مادة تغليف" : "بضاعة",
      qty,
      avg,
      valueUsd: qty.gt(0) ? qty.mul(avg).toDecimalPlaces(2) : dec(0),
      priceSdg: price,
      saleValueSdg: price && qty.gt(0) ? qty.mul(price) : null,
    };
  });
  type Row = (typeof rows)[number];
  return [
    sheet<Row>({
      name: "المخزون",
      title: `المخزون وقيمته — ${shopDay(new Date())}`,
      columns: [
        { header: "الصنف", value: (r) => r.label, width: 36 },
        { header: "SKU", value: (r) => r.sku, width: 14 },
        { header: "الباركود", value: (r) => r.barcode, width: 16 },
        { header: "القسم", value: (r) => r.category, width: 16 },
        { header: "النوع", value: (r) => r.type, width: 12 },
        { header: "الرصيد", kind: "qty", value: (r) => r.qty.toFixed() },
        { header: "متوسط التكلفة $", kind: "unitUsd", value: (r) => r.avg.toFixed() },
        { header: "القيمة $", kind: "usd", value: (r) => r.valueUsd.toFixed(2) },
        { header: "سعر البيع ج.س", kind: "sdg", value: (r) => r.priceSdg?.toFixed() ?? null },
        { header: "قيمة البيع المتوقعة ج.س", kind: "sdg", value: (r) => r.saleValueSdg?.toFixed() ?? null },
      ],
      rows,
      totals: true,
      note: "القيمة بالمتوسط المرجّح للتكلفة؛ الرصيد السالب لا يُحسب في القيمة.",
    }),
  ];
}

// ---------- التحليلات (D-118) ----------

export const INSIGHT_TABS = ["profit", "dead", "reorder", "staff", "breakdown"] as const;
export type InsightTab = (typeof INSIGHT_TABS)[number];

export async function insightSheets(tab: InsightTab, range: Range): Promise<Sheet<never>[]> {
  const title = `${range.fromDay} إلى ${range.toDay}`;
  if (tab === "profit") {
    const r = await profitInsights(range);
    type Row = (typeof r.byProfit)[number];
    return [
      sheet<Row>({
        name: "الأكثر ربحاً",
        title: `الأكثر ربحاً — ${title} (بعد المرتجع)`,
        columns: [
          { header: "الصنف", value: (i) => i.label, width: 34 },
          { header: "القسم", value: (i) => i.category, width: 16 },
          { header: "الكمية", kind: "qty", value: (i) => i.qty },
          { header: "الإيراد ج.س", kind: "sdg", value: (i) => i.revenueSdg },
          { header: "الإيراد $", kind: "usd", value: (i) => i.revenueUsd },
          { header: "الربح $", kind: "usd", value: (i) => i.profitUsd },
          { header: "الهامش", kind: "percent", value: (i) => i.margin },
          { header: "الحد الأدنى", kind: "percent", value: (i) => i.minMargin },
          { header: "تحت الحد", value: (i) => (i.belowMin ? "نعم" : null), width: 10 },
        ],
        rows: r.byProfit,
        totals: true,
      }),
    ];
  }
  if (tab === "staff") {
    const rows = await staffInsights(range);
    type Row = (typeof rows)[number];
    return [
      sheet<Row>({
        name: "مبيعات الموظفات",
        title: `مبيعات كل موظفة — ${title} (فواتير المحل)`,
        columns: [
          { header: "الموظفة", value: (r) => r.name, width: 20 },
          { header: "الفواتير", kind: "int", value: (r) => r.count },
          { header: "الإجمالي ج.س", kind: "sdg", value: (r) => r.totalSdg },
          { header: "متوسط الفاتورة ج.س", kind: "sdg", value: (r) => r.avgSdg },
          { header: "الخصومات ج.س", kind: "sdg", value: (r) => r.discountSdg },
          { header: "نسبة الخصم", kind: "percent", value: (r) => r.discountRate },
          { header: "الربح $", kind: "usd", value: (r) => r.profitUsd },
          { header: "بموافقة", kind: "int", value: (r) => r.approvals },
        ],
        rows,
        totals: true,
      }),
    ];
  }
  if (tab === "breakdown") {
    const { categories, occasions } = await breakdownInsights(range);
    type Row = (typeof occasions)[number];
    const columns = (first: string) => [
      { header: first, value: (r: Row) => r.label, width: 22 },
      { header: "الإيراد ج.س", kind: "sdg" as const, value: (r: Row) => r.revenueSdg },
      { header: "الإيراد $", kind: "usd" as const, value: (r: Row) => r.revenueUsd },
      { header: "الربح $", kind: "usd" as const, value: (r: Row) => r.profitUsd },
      { header: "الهامش", kind: "percent" as const, value: (r: Row) => r.margin },
      { header: "القطع", kind: "qty" as const, value: (r: Row) => r.qty },
    ];
    return [
      sheet<Row>({
        name: "حسب القسم",
        title: `حسب القسم — ${title}`,
        columns: columns("القسم"),
        rows: categories,
        totals: true,
      }),
      sheet<Row>({
        name: "حسب المناسبة",
        title: `حسب المناسبة — ${title}`,
        columns: columns("المناسبة"),
        rows: occasions,
        note: "الصنف الذي له أكثر من مناسبة يُحسب في كل مناسباته، لذلك قد يزيد المجموع عن إجمالي المبيعات.",
      }),
    ];
  }
  const s = await stockInsights();
  if (tab === "dead") {
    type Row = (typeof s.dead)[number];
    return [
      sheet<Row>({
        name: "المخزون الراكد",
        title: `المخزون الراكد — لا بيع منذ ${daysLabel(s.settings.deadStockDays)}`,
        columns: [
          { header: "الصنف", value: (d) => d.label, width: 34 },
          { header: "SKU", value: (d) => d.sku, width: 14 },
          { header: "القسم", value: (d) => d.category, width: 16 },
          { header: "الرصيد", kind: "qty", value: (d) => d.qty },
          { header: "القيمة $", kind: "usd", value: (d) => d.valueUsd },
          { header: "آخر بيع", kind: "date", value: (d) => d.lastSaleAt ?? "لم يُبع" },
          { header: "أول استلام", kind: "date", value: (d) => d.since },
        ],
        rows: s.dead,
        totals: true,
      }),
    ];
  }
  type Row = (typeof s.reorder)[number];
  return [
    sheet<Row>({
      name: "إعادة الطلب",
      title: `اقتراحات إعادة الطلب — نافذة ${daysLabel(s.settings.salesWindowDays)}، وصول ${daysLabel(s.settings.leadTimeDays)}، تغطية ${daysLabel(s.settings.coverDays)}`,
      columns: [
        { header: "الصنف", value: (r) => r.label, width: 34 },
        { header: "SKU", value: (r) => r.sku, width: 14 },
        { header: "القسم", value: (r) => r.category, width: 16 },
        { header: "بيع/يوم", kind: "rate", value: (r) => r.perDay },
        { header: "الرصيد", kind: "qty", value: (r) => r.qty },
        { header: "في الطريق", kind: "qty", value: (r) => r.inboundQty },
        { header: "يكفي (يوم)", kind: "rate", value: (r) => r.daysLeft },
        { header: "الكمية المقترحة", kind: "qty", value: (r) => r.suggestQty },
        { header: "التكلفة التقريبية $", kind: "usd", value: (r) => r.costUsd },
        { header: "عاجل", value: (r) => (r.urgent ? "نعم" : null), width: 8 },
      ],
      rows: s.reorder,
      totals: true,
    }),
  ];
}

/** الاتجاه (D-127): آخر 12 شهراً حتى end بنفس أرقام الشاشة. */
export async function trendSheets(end: string): Promise<Sheet<never>[]> {
  const rows = await monthlyTrend(end, 12);
  return [
    sheet<TrendRow>({
      name: "الاتجاه",
      title: `آخر 12 شهراً حتى ${end} — بالدولار (عملة الأساس)`,
      columns: [
        { header: "الشهر", value: (r) => (r.complete ? r.month : `${r.month} (جزئي)`), width: 16 },
        { header: "صافي المبيعات (ج.س)", kind: "sdg", value: (r) => r.netSalesSdg },
        { header: "المبيعات $", kind: "usd", value: (r) => r.revenueUsd },
        { header: "مجمل الربح $", kind: "usd", value: (r) => r.grossProfitUsd },
        { header: "الهامش", kind: "percent", value: (r) => r.margin },
        { header: "المصاريف $", kind: "usd", value: (r) => r.expensesUsd },
        { header: "صافي الربح $", kind: "usd", value: (r) => r.netProfitUsd },
      ],
      rows: [...rows].reverse(),
      totals: true,
    }),
  ];
}

/** التدفق النقدي (D-127): سطر لكل نوع حركة في كل محفظة بعملتها، والرصيد أول الشهر وآخره. */
export async function cashFlowSheets(range: { start: Date; end: Date }, label: string): Promise<Sheet<never>[]> {
  const flows = await walletFlows(range);
  type Line = { wallet: string; currency: string; label: string; amount: string };
  const lines = flows.flatMap((w: WalletFlow): Line[] => [
    { wallet: w.name, currency: w.currencyCode, label: "رصيد أول الفترة", amount: w.opening },
    ...w.lines.map((l) => ({ wallet: w.name, currency: w.currencyCode, label: l.label, amount: l.amount })),
    { wallet: w.name, currency: w.currencyCode, label: "رصيد آخر الفترة", amount: w.closing },
  ]);
  return [
    sheet<Line>({
      name: "التدفق النقدي",
      title: `التدفق النقدي — ${label} (بعملة كل محفظة)`,
      columns: [
        { header: "المحفظة", value: (l) => l.wallet, width: 24 },
        { header: "العملة", value: (l) => l.currency, width: 8 },
        { header: "البند", value: (l) => l.label, width: 28 },
        { header: "المبلغ", kind: "amount", value: (l) => l.amount },
      ],
      rows: lines,
      note: "التحويلات بين المحافظ تظهر في كل محفظة لكنها ليست دخلاً ولا خرجاً للمحل.",
    }),
    sheet<WalletFlow>({
      name: "الملخص",
      title: `الدخل والخرج — ${label}`,
      columns: [
        { header: "المحفظة", value: (w) => w.name, width: 24 },
        { header: "العملة", value: (w) => w.currencyCode, width: 8 },
        { header: "دخل", kind: "amount", value: (w) => w.inflow },
        { header: "خرج", kind: "amount", value: (w) => w.outflow },
        { header: "دخل ≈ $", kind: "usd", value: (w) => w.inflowUsd },
        { header: "خرج ≈ $", kind: "usd", value: (w) => w.outflowUsd },
      ],
      rows: flows,
      totals: true,
      note: "الدولار تقريبي بسعر يوم التصدير، بلا التحويلات بين المحافظ.",
    }),
  ];
}

/** ربحية الشحنات والموردين (D-128) — تقديرية، نفس أرقام الشاشة. */
export async function shipmentSheets(period: ShipmentPeriod): Promise<Sheet<never>[]> {
  const r = await shipmentReport(period);
  const note =
    "تقديري: المباع = المستلم − المتبقي − التالف المسجّل؛ الربح = المباع × متوسط سعر البيع منذ الوصول − تكلفة الوصول.";
  type Line = ShipmentView["lines"][number] & { number: string; supplier: string };
  return [
    sheet<ShipmentView>({
      name: "الشحنات",
      title: `ربحية الشحنات — ${SHIPMENT_PERIOD_LABELS[period]}`,
      columns: [
        { header: "الشحنة", value: (s) => s.number, width: 16 },
        { header: "المورد", value: (s) => s.supplierName, width: 22 },
        { header: "الاستلام", kind: "date", value: (s) => s.receivedAt },
        { header: "مدة الوصول (يوم)", kind: "int", value: (s) => s.leadDays },
        { header: "قيمة الشراء $", kind: "usd", value: (s) => s.purchaseUsd },
        { header: "تكاليف إضافية $", kind: "usd", value: (s) => s.extraUsd },
        { header: "التكلفة واصلة $", kind: "usd", value: (s) => s.totals.costUsd },
        { header: "بيع منها", kind: "percent", value: (s) => s.totals.sellThrough },
        { header: "إيراد تقديري $", kind: "usd", value: (s) => s.totals.revenueUsd },
        { header: "ربح تقديري $", kind: "usd", value: (s) => s.totals.profitUsd },
        { header: "الهامش", kind: "percent", value: (s) => s.totals.margin },
        { header: "تالف $", kind: "usd", value: (s) => s.totals.lostUsd },
        { header: "المتبقي $", kind: "usd", value: (s) => s.totals.remainingUsd },
      ],
      rows: r.shipments,
      totals: true,
      note,
    }),
    sheet<SupplierView>({
      name: "الموردون",
      title: `ربحية الموردين — ${SHIPMENT_PERIOD_LABELS[period]}`,
      columns: [
        { header: "المورد", value: (s) => s.name, width: 22 },
        { header: "العملة", value: (s) => s.currencyCode, width: 8 },
        { header: "الشحنات", kind: "int", value: (s) => s.shipments },
        { header: "قيمة الشراء $", kind: "usd", value: (s) => s.purchaseUsd },
        { header: "تكاليف إضافية", kind: "percent", value: (s) => s.extraRatio },
        { header: "متوسط مدة الوصول (يوم)", kind: "int", value: (s) => s.leadDays },
        { header: "بيع منها", kind: "percent", value: (s) => s.totals.sellThrough },
        { header: "ربح تقديري $", kind: "usd", value: (s) => s.totals.profitUsd },
        { header: "الهامش", kind: "percent", value: (s) => s.totals.margin },
        { header: "المتبقي $", kind: "usd", value: (s) => s.totals.remainingUsd },
        { header: "نُدين له (بعملته)", kind: "amount", value: (s) => s.balance },
      ],
      rows: r.suppliers,
      note,
    }),
    sheet<Line>({
      name: "بنود الشحنات",
      title: "كل صنف في كل شحنة",
      columns: [
        { header: "الشحنة", value: (l) => l.number, width: 16 },
        { header: "المورد", value: (l) => l.supplier, width: 20 },
        { header: "الصنف", value: (l) => l.label, width: 32 },
        { header: "SKU", value: (l) => l.sku, width: 14 },
        { header: "المستلم", kind: "qty", value: (l) => l.receivedQty },
        { header: "المباع", kind: "qty", value: (l) => l.soldQty },
        { header: "تالف", kind: "qty", value: (l) => l.lostQty },
        { header: "المتبقي", kind: "qty", value: (l) => l.remainingQty },
        { header: "تكلفة القطعة $", kind: "unitUsd", value: (l) => l.landedUnitUsd },
        { header: "متوسط البيع $", kind: "unitUsd", value: (l) => l.avgPriceUsd },
        { header: "ربح تقديري $", kind: "usd", value: (l) => l.profitUsd },
        { header: "الهامش", kind: "percent", value: (l) => l.margin },
      ],
      rows: r.shipments.flatMap((s) => s.lines.map((l) => ({ ...l, number: s.number, supplier: s.supplierName }))),
      note,
    }),
  ];
}

const WEEK_DAYS = ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];

/** أوقات البيع (D-128): صف لكل يوم وساعة وقناة. */
export async function timesSheets(weeks: number): Promise<Sheet<never>[]> {
  const t = await salesTimes(weeks);
  type Row = { channel: string; day: number; hour: number; count: number; amount: string };
  const rows: Row[] = [
    ...t.shop.map((c) => ({ ...c, channel: "المحل", amount: c.amount.toString() })),
    ...t.web.map((c) => ({ ...c, channel: "المتجر", amount: c.amount.toString() })),
  ].sort((a, b) => a.day - b.day || a.hour - b.hour || a.channel.localeCompare(b.channel));
  return [
    sheet<Row>({
      name: "أوقات البيع",
      title: `أوقات البيع — آخر ${weeks} أسابيع (بتوقيت الخرطوم)`,
      columns: [
        { header: "اليوم", value: (r) => WEEK_DAYS[r.day] ?? "", width: 12 },
        { header: "الساعة", value: (r) => `${String(r.hour).padStart(2, "0")}:00`, width: 10 },
        { header: "القناة", value: (r) => r.channel, width: 10 },
        { header: "الفواتير/الطلبات", kind: "int", value: (r) => r.count },
        { header: "المبيعات", kind: "sdg", value: (r) => r.amount },
      ],
      rows,
      totals: true,
      note: "المتجر بوقت إنشاء الطلب (بلا الملغاة).",
    }),
  ];
}

/** الخصومات والمرتجعات وإلغاءات المتجر (D-129) — بالجنيه، بلا تكاليف. */
export async function discountSheets(range: Range): Promise<Sheet<never>[]> {
  const [d, r, c] = await Promise.all([discountReport(range), returnReport(range), cancellationReport(range)]);
  const period = `${range.fromDay} ← ${range.toDay}`;
  return [
    sheet<(typeof d.staff)[number]>({
      name: "الخصومات حسب الموظفة",
      title: `الخصومات — ${period}`,
      columns: [
        { header: "الموظفة", value: (s) => s.name, width: 22 },
        { header: "الفواتير", kind: "int", value: (s) => s.invoices },
        { header: "بخصم", kind: "int", value: (s) => s.discountedInvoices },
        { header: "بموافقة", kind: "int", value: (s) => s.approvedInvoices },
        { header: "قبل الخصم", kind: "sdg", value: (s) => s.grossSdg },
        { header: "الخصم", kind: "sdg", value: (s) => s.discountSdg },
        { header: "النسبة", kind: "percent", value: (s) => s.rate },
      ],
      rows: d.staff,
      totals: true,
    }),
    sheet<(typeof d.largest)[number]>({
      name: "أكبر الفواتير خصماً",
      title: `أكبر الفواتير خصماً — ${period}`,
      columns: [
        { header: "الفاتورة", value: (i) => i.number, width: 18 },
        { header: "التاريخ", kind: "datetime", value: (i) => i.createdAt },
        { header: "الموظفة", value: (i) => i.cashier, width: 18 },
        { header: "وافقت", value: (i) => i.approvedBy, width: 18 },
        { header: "قبل الخصم", kind: "sdg", value: (i) => i.grossSdg },
        { header: "الخصم", kind: "sdg", value: (i) => i.discountSdg },
        { header: "النسبة", kind: "percent", value: (i) => i.rate },
      ],
      rows: d.largest,
    }),
    sheet<(typeof r.recent)[number]>({
      name: "المرتجعات",
      title: `المرتجعات — ${period} (آخر 15)`,
      columns: [
        { header: "المرتجع", value: (x) => x.number, width: 18 },
        { header: "الفاتورة", value: (x) => x.saleNumber, width: 18 },
        { header: "التاريخ", kind: "datetime", value: (x) => x.createdAt },
        { header: "السبب", value: (x) => reasonLabel(x.reasonCode), width: 18 },
        { header: "ملاحظة", value: (x) => x.reason, width: 28 },
        { header: "الموظفة", value: (x) => x.cashier, width: 18 },
        { header: "بعد البيع (يوم)", kind: "int", value: (x) => x.daysAfterSale },
        { header: "المسترد", kind: "sdg", value: (x) => x.refundSdg },
        { header: "استبدال", value: (x) => (x.isExchange ? "نعم" : ""), width: 8 },
      ],
      rows: r.recent,
    }),
    sheet<(typeof r.reasons)[number]>({
      name: "أسباب المرتجع",
      title: `أسباب المرتجع — ${period}`,
      columns: [
        { header: "السبب", value: (x) => reasonLabel(x.code), width: 22 },
        { header: "العدد", kind: "int", value: (x) => x.count },
        { header: "المسترد", kind: "sdg", value: (x) => x.refundSdg },
      ],
      rows: r.reasons,
      totals: true,
    }),
    sheet<(typeof r.products)[number]>({
      name: "الأصناف المرتجعة",
      title: `أكثر الأصناف إرجاعاً — ${period}`,
      columns: [
        { header: "الصنف", value: (p) => p.label, width: 32 },
        { header: "أُرجع", kind: "qty", value: (p) => p.returnedQty },
        { header: "تالف", kind: "qty", value: (p) => p.damagedQty },
        { header: "بيع في الفترة", kind: "qty", value: (p) => p.soldQty },
        { header: "المسترد", kind: "sdg", value: (p) => p.refundSdg },
      ],
      rows: r.products,
    }),
    sheet<(typeof c.reasons)[number]>({
      name: "إلغاءات المتجر",
      title: `إلغاءات المتجر — ${period}: ${c.count} طلب، منها ${c.afterPayment} بعد الدفع`,
      columns: [
        { header: "السبب", value: (x) => x.reason, width: 40 },
        { header: "العدد", kind: "int", value: (x) => x.count },
      ],
      rows: c.reasons,
      totals: true,
    }),
  ];
}

// ---------- تحليل ABC (D-182) ----------

export async function abcSheets(range: { start: Date; end: Date }, label: string): Promise<Sheet<never>[]> {
  const r = await abcReport(range);
  return [
    sheet<AbcRow>({
      name: "ABC",
      title: `تحليل ABC حسب مجمل الربح — ${label}`,
      columns: [
        { header: "الصنف", value: (x) => x.cls, width: 8 },
        { header: "الترتيب", kind: "int", value: (x) => x.rank },
        { header: "المنتج", value: (x) => x.name, width: 32 },
        { header: "القسم", value: (x) => x.category, width: 18 },
        { header: "المباع", kind: "qty", value: (x) => x.qty },
        { header: "الإيراد ج.س", kind: "sdg", value: (x) => x.revenueSdg },
        { header: "الإيراد $", kind: "usd", value: (x) => x.revenueUsd },
        { header: "مجمل الربح $", kind: "usd", value: (x) => x.profitUsd },
        { header: "الهامش", kind: "percent", value: (x) => x.margin },
        { header: "التراكمي", kind: "percent", value: (x) => x.cumulative },
      ],
      rows: r.rows,
      note: "A حتى 80% من مجمل الربح، B حتى 95%، والباقي C. المنتج الخاسر C دائماً.",
    }),
  ];
}

// ---------- العملاء (D-183) ----------

export async function customersSheets(period: PeriodSpan, label: string): Promise<Sheet<never>[]> {
  const r = await customersReport(period, null);
  type Top = CustomersReport["top"][number];
  type Lapsed = CustomersReport["lapsed"][number];
  return [
    sheet<Top>({
      name: "أعلى العملاء",
      title: `أعلى العملاء إنفاقاً — ${label}`,
      columns: [
        { header: "العميل", value: (c) => c.name ?? "", width: 24 },
        { header: "الهاتف", value: (c) => c.phone, width: 16 },
        { header: "المشتريات", kind: "int", value: (c) => c.purchases },
        { header: "الإنفاق ج.س", kind: "sdg", value: (c) => c.spendSdg },
        { header: "آخر شراء", kind: "date", value: (c) => c.lastAt },
      ],
      rows: r.top,
    }),
    sheet<Lapsed>({
      name: "المنقطعون",
      title: `المنقطعون — لم يشتروا منذ ${r.lapsedDays} يوماً`,
      columns: [
        { header: "العميل", value: (c) => c.name ?? "", width: 24 },
        { header: "الهاتف", value: (c) => c.phone, width: 16 },
        { header: "المشتريات", kind: "int", value: (c) => c.purchases },
        { header: "الإنفاق ج.س", kind: "sdg", value: (c) => c.spendSdg },
        { header: "آخر شراء", kind: "date", value: (c) => c.lastAt },
      ],
      rows: r.lapsed,
    }),
  ];
}

// ---------- تقرير المخزون (D-184) ----------

export async function stockReportSheets(): Promise<Sheet<never>[]> {
  const r = await stockReport();
  type Cat = StockReport["value"]["byCategory"][number];
  type Sup = StockReport["value"]["bySupplier"][number];
  type Bucket = StockReport["aging"]["buckets"][number];
  type Exp = StockReport["aging"]["expiring"][number];
  type Turn = StockReport["turnover"]["rows"][number];
  const FLAG: Record<string, string> = { reorder: "اطلبي", overstock: "تخمة", unsold: "لم يُبع" };
  return [
    sheet<Cat>({
      name: "القيمة حسب القسم",
      title: "قيمة المخزون حسب القسم — الآن",
      columns: [
        { header: "القسم", value: (c) => c.label, width: 24 },
        { header: "قطع", kind: "qty", value: (c) => c.qty },
        { header: "بالتكلفة $", kind: "usd", value: (c) => c.costUsd },
        { header: "بسعر البيع ج.س", kind: "sdg", value: (c) => c.saleSdg },
        { header: "بسعر البيع $", kind: "usd", value: (c) => c.saleUsd },
        { header: "الربح الكامن $", kind: "usd", value: (c) => c.latentUsd },
      ],
      rows: r.value.byCategory,
      totals: true,
    }),
    sheet<Sup>({
      name: "حسب المورد",
      title: "المخزون حسب المورد — من دفعات الشحنات المتبقية",
      columns: [
        { header: "المورد", value: (s) => s.label, width: 28 },
        { header: "قطع", kind: "qty", value: (s) => s.qty },
        { header: "بالتكلفة $", kind: "usd", value: (s) => s.costUsd },
      ],
      rows: r.value.bySupplier,
      totals: true,
    }),
    sheet<Bucket>({
      name: "العمر",
      title: "عمر المخزون بالتكلفة",
      columns: [
        { header: "الشريحة", value: (b) => b.label, width: 22 },
        { header: "بالتكلفة $", kind: "usd", value: (b) => b.costUsd },
        { header: "الحصة", kind: "percent", value: (b) => b.share },
      ],
      rows: r.aging.buckets,
      totals: true,
    }),
    sheet<Exp>({
      name: "الصلاحية",
      title: `تنتهي صلاحيتها خلال ${r.aging.expiryDays} يوماً`,
      columns: [
        { header: "الصنف", value: (e) => e.label, width: 32 },
        { header: "الكمية", kind: "qty", value: (e) => e.qty },
        { header: "بالتكلفة $", kind: "usd", value: (e) => e.costUsd },
        { header: "تنتهي", kind: "date", value: (e) => e.expiresAt },
      ],
      rows: r.aging.expiring,
    }),
    sheet<Turn>({
      name: "الدوران",
      title: `الدوران وأيام التغطية — بتكلفة مباع آخر ${r.turnover.windowDays} يوماً`,
      columns: [
        { header: "القسم", value: (x) => x.label, width: 24 },
        { header: "المخزون $", kind: "usd", value: (x) => x.stockUsd },
        { header: "تكلفة المباع $", kind: "usd", value: (x) => x.cogsUsd },
        { header: "يدور/سنة", value: (x) => x.turnover },
        { header: "يكفي (يوم)", value: (x) => x.cover },
        { header: "تنبيه", value: (x) => (x.flag ? FLAG[x.flag] : "") },
      ],
      rows: r.turnover.rows,
    }),
  ];
}
