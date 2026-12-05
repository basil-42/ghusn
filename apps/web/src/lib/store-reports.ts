import {
  CONFIRMED_STATUSES,
  LAPSED_DAYS,
  buyerStats,
  dec,
  isLapsed,
  isLateOrder,
  marginOf,
  median,
  shopDay,
  shopMonthRange,
  type PeriodSpan,
  type PurchaseEvent,
} from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { customerDirectory } from "./customers";
import { UNPAID_CANCEL_REASON } from "./orders";

/**
 * تقارير العملاء والمتجر (D-183): العملاء، المحل مقابل المتجر، الطلبات والتوصيل.
 * الشراء = فاتورة محل لها عميل (بوقت البيع) أو طلب متجر مسلّم (بتاريخ التسليم) — نفس الأرباح والخسائر.
 */

const s = (v: { toString(): string } | null | undefined) => v?.toString() ?? "0";
type Range = { start: Date; end: Date };

// ---------- العملاء ----------

/** كل مشتريات العملاء (فواتير لها عميل + طلبات مسلّمة) — لأول شراء ولمشتريات أي فترة. */
async function purchaseEvents(): Promise<(PurchaseEvent & { sdg: string; source: "shop" | "store" })[]> {
  const [sales, orders] = await Promise.all([
    prisma.sale.findMany({
      where: { customerId: { not: null } },
      select: { customerId: true, createdAt: true, totalSdg: true },
    }),
    prisma.order.findMany({
      where: { status: "DELIVERED", deliveredAt: { not: null } },
      select: { customerId: true, deliveredAt: true, totalSdg: true },
    }),
  ]);
  return [
    ...sales.map((x) => ({
      customerId: x.customerId as string,
      at: x.createdAt,
      sdg: s(x.totalSdg),
      source: "shop" as const,
    })),
    ...orders.map((x) => ({
      customerId: x.customerId,
      at: x.deliveredAt as Date,
      sdg: s(x.totalSdg),
      source: "store" as const,
    })),
  ];
}

const within = (at: Date, r: Range) => at >= r.start && at < r.end;

/** تقرير العملاء لفترة (ومقارنتها)، والجدد/العائدون لآخر 6 أشهر، وأعلى العملاء، والمنقطعون. */
export async function customersReport(period: PeriodSpan, compare: PeriodSpan | null, now = new Date()) {
  const [events, directory, refunds, anon] = await Promise.all([
    purchaseEvents(),
    customerDirectory(),
    prisma.saleReturn.findMany({
      where: { createdAt: { gte: period.start, lt: period.end }, sale: { customerId: { not: null } } },
      select: { refundSdg: true, sale: { select: { customerId: true } } },
    }),
    prisma.sale.groupBy({
      by: ["customerId"],
      where: { createdAt: { gte: period.start, lt: period.end } },
      _count: true,
    }),
  ]);
  const firstAt = new Map<string, Date>();
  for (const e of events) {
    const f = firstAt.get(e.customerId);
    if (!f || e.at < f) firstAt.set(e.customerId, e.at);
  }
  const statsFor = (r: Range) =>
    buyerStats(
      events.filter((e) => within(e.at, r)),
      firstAt,
      r.start,
    );
  const cur = statsFor(period);
  const prev = compare ? statsFor(compare) : null;

  // آخر 6 أشهر حتى شهر نهاية الفترة
  const endMonth = shopDay(new Date(period.end.getTime() - 1)).slice(0, 7);
  const months: string[] = [];
  for (let m = `${endMonth}-01`, i = 0; i < 6; i++, m = addMonthsDay(m, -1)) months.unshift(m.slice(0, 7));
  const monthly = months.map((month) => {
    const r = shopMonthRange(month);
    const st = statsFor(r);
    return { month, newCount: st.newCount, returning: st.returning };
  });

  // أعلى العملاء إنفاقاً في الفترة: الفواتير + الطلبات المسلّمة − مرتجعات الفترة
  const spend = new Map<string, { sdg: ReturnType<typeof dec>; n: number; last: Date }>();
  for (const e of events) {
    if (!within(e.at, period)) continue;
    const x = spend.get(e.customerId) ?? { sdg: dec(0), n: 0, last: e.at };
    x.sdg = x.sdg.plus(e.sdg);
    x.n += 1;
    if (e.at > x.last) x.last = e.at;
    spend.set(e.customerId, x);
  }
  for (const r of refunds) {
    const id = r.sale.customerId as string;
    const x = spend.get(id);
    if (x) x.sdg = x.sdg.minus(s(r.refundSdg));
  }
  const byId = new Map(directory.rows.map((r) => [r.id, r]));
  const top = [...spend.entries()]
    .sort((a, b) => b[1].sdg.cmp(a[1].sdg))
    .slice(0, 10)
    .map(([id, x]) => {
      const c = byId.get(id);
      return {
        id,
        name: c?.name ?? null,
        phone: c?.phone ?? "",
        segment: c?.segment ?? null,
        purchases: x.n,
        spendSdg: x.sdg.toFixed(0),
        lastAt: x.last,
      };
    });

  const lapsed = directory.rows
    .filter((r) => isLapsed(r.purchases, r.lastAt, now))
    .sort((a, b) => dec(b.spendSdg).cmp(a.spendSdg))
    .map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      purchases: r.purchases,
      spendSdg: r.spendSdg,
      lastAt: r.lastAt as Date,
    }));

  const totalSales = anon.reduce((a, g) => a + g._count, 0);
  const anonSales = anon.find((g) => g.customerId === null)?._count ?? 0;

  return {
    ...cur,
    repeatRate: cur.repeatRate?.toFixed(4) ?? null,
    prev: prev ? { ...prev, repeatRate: prev.repeatRate?.toFixed(4) ?? null } : null,
    monthly,
    top,
    lapsed,
    lapsedDays: LAPSED_DAYS,
    anonymousShare: totalSales ? dec(anonSales).div(totalSales).toFixed(4) : null,
    anonymousSales: anonSales,
  };
}

function addMonthsDay(day: string, n: number): string {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
}

export type CustomersReport = Awaited<ReturnType<typeof customersReport>>;

// ---------- المحل مقابل المتجر ----------

/**
 * القناتان: المحل = فواتير نقطة البيع ومرتجعاتها؛ المتجر = الطلبات المسلّمة. مجمل ربح القناتين = مجمل ربح
 * الأرباح والخسائر (الإيراد − المرتجع − (التكلفة − ما عاد للمخزون)).
 */
export async function channelsReport(range: Range) {
  const w = { gte: range.start, lt: range.end };
  const [sales, returns, orders, byFulfillment, byCity, byChannel] = await Promise.all([
    prisma.sale.aggregate({
      where: { createdAt: w },
      _count: true,
      _sum: { totalSdg: true, revenueUsd: true, cogsUsd: true },
    }),
    prisma.saleReturn.aggregate({
      where: { createdAt: w },
      _sum: { refundSdg: true, refundUsd: true, restockCostUsd: true },
    }),
    prisma.order.aggregate({
      where: { status: "DELIVERED", deliveredAt: w },
      _count: true,
      _sum: { totalSdg: true, revenueUsd: true, cogsUsd: true },
    }),
    prisma.order.groupBy({ by: ["fulfillment"], where: { status: "DELIVERED", deliveredAt: w }, _count: true }),
    prisma.order.groupBy({
      by: ["city"],
      where: { status: "DELIVERED", deliveredAt: w, fulfillment: "DELIVERY" },
      _count: true,
    }),
    prisma.order.groupBy({ by: ["channel"], where: { status: "DELIVERED", deliveredAt: w }, _count: true }),
  ]);
  const shopSdg = dec(s(sales._sum.totalSdg)).minus(s(returns._sum.refundSdg));
  const shopUsd = dec(s(sales._sum.revenueUsd)).minus(s(returns._sum.refundUsd));
  const shopProfit = shopUsd.minus(dec(s(sales._sum.cogsUsd)).minus(s(returns._sum.restockCostUsd)));
  const storeSdg = dec(s(orders._sum.totalSdg));
  const storeUsd = dec(s(orders._sum.revenueUsd));
  const storeProfit = storeUsd.minus(s(orders._sum.cogsUsd));
  const total = shopSdg.plus(storeSdg);
  const view = (count: number, sdg: typeof shopSdg, usd: typeof shopUsd, profit: typeof shopProfit, gross: string) => ({
    count,
    netSdg: sdg.toFixed(0),
    profitUsd: profit.toFixed(2),
    margin: marginOf(usd, profit)?.toFixed(4) ?? null,
    avgSdg: count ? dec(gross).div(count).toFixed(0) : null,
    share: total.gt(0) ? sdg.div(total).toFixed(4) : null,
  });
  return {
    shop: view(sales._count, shopSdg, shopUsd, shopProfit, s(sales._sum.totalSdg)),
    store: view(orders._count, storeSdg, storeUsd, storeProfit, s(orders._sum.totalSdg)),
    fulfillment: byFulfillment.map((g) => ({ key: g.fulfillment, count: g._count })),
    cities: byCity.map((g) => ({ key: g.city, count: g._count })).sort((a, b) => b.count - a.count),
    channels: byChannel.map((g) => ({ key: g.channel, count: g._count })).sort((a, b) => b.count - a.count),
  };
}

export type ChannelsReport = Awaited<ReturnType<typeof channelsReport>>;

// ---------- الطلبات والتوصيل ----------

/**
 * الطلبات التي أُنشئت في الفترة: المسار (أُنشئ ← تأكد ← سُلّم، والملغى)، وسيط الأوقات، أسباب الإلغاء،
 * وحجوزات بنكك المنتهية. «المتأخرة الآن» مستقلة عن الفترة: كل طلب مفتوح أقدم من 48 ساعة.
 */
export async function ordersReport(range: Range, now = new Date()) {
  const orders = await prisma.order.findMany({
    // المحاولات غير المكتملة ليست طلبات (D-187)
    where: { createdAt: { gte: range.start, lt: range.end }, status: { not: "HOLD" } },
    select: {
      id: true,
      status: true,
      paymentMethod: true,
      createdAt: true,
      preparedAt: true,
      deliveredAt: true,
      cancelReason: true,
      history: { select: { toStatus: true } },
    },
  });
  const confirmedSet = new Set<string>(CONFIRMED_STATUSES);
  const confirmed = orders.filter(
    (o) => confirmedSet.has(o.status) || o.history.some((h) => confirmedSet.has(h.toStatus)),
  );
  const delivered = orders.filter((o) => o.status === "DELIVERED");
  const cancelled = orders.filter((o) => o.status === "CANCELLED");
  const hours = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 3_600_000;
  const toPrepare = median(orders.filter((o) => o.preparedAt).map((o) => hours(o.createdAt, o.preparedAt as Date)));
  const toDeliver = median(
    delivered.filter((o) => o.deliveredAt).map((o) => hours(o.createdAt, o.deliveredAt as Date)),
  );

  const reasons = new Map<string, number>();
  for (const o of cancelled) {
    const k = o.cancelReason?.trim() || "بلا سبب مكتوب";
    reasons.set(k, (reasons.get(k) ?? 0) + 1);
  }
  const bankak = orders.filter((o) => o.paymentMethod === "BANKAK");
  const bankakExpired = bankak.filter(
    (o) => o.status === "CANCELLED" && o.cancelReason === UNPAID_CANCEL_REASON,
  ).length;

  const late = (
    await prisma.order.findMany({
      where: { status: { notIn: ["DELIVERED", "CANCELLED", "HOLD"] } },
      orderBy: { createdAt: "asc" },
      select: { id: true, number: true, status: true, customerName: true, createdAt: true, totalSdg: true },
    })
  )
    .filter((o) => isLateOrder(o.status, o.createdAt, now))
    .map((o) => ({ ...o, totalSdg: s(o.totalSdg), ageHours: hours(o.createdAt, now) }));

  const topReason = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    created: orders.length,
    confirmed: confirmed.length,
    delivered: delivered.length,
    cancelled: cancelled.length,
    open: orders.length - delivered.length - cancelled.length,
    cancelRate: orders.length ? dec(cancelled.length).div(orders.length).toFixed(4) : null,
    toPrepareHours: toPrepare,
    toDeliverHours: toDeliver,
    reasons: [...reasons.entries()]
      .map(([reason, count]) => ({ reason, count, share: dec(count).div(cancelled.length).toFixed(4) }))
      .sort((a, b) => b.count - a.count),
    // ملاحظة: سبب واحد أكثر من نصف الإلغاءات
    dominantReason:
      topReason && cancelled.length >= 3 && topReason[1] * 2 > cancelled.length
        ? { reason: topReason[0], count: topReason[1] }
        : null,
    bankak: { total: bankak.length, expired: bankakExpired },
    late,
  };
}

export type OrdersReport = Awaited<ReturnType<typeof ordersReport>>;
