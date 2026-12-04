import {
  abcAnalysis,
  dec,
  daysOfCover,
  marginOf,
  periodDays,
  variantLabel,
  type AbcClass,
  type Decimal,
  type PeriodSpan,
} from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { itemSales, netQty, netSdg, netUsd, profitUsd, type ItemSales } from "./insights";
import { MOVEMENT_LABELS } from "./stock";

/**
 * تقرير المنتج وتحليل ABC (D-182) — للمالك والمديرة (فيه التكلفة). نفس أرقام التحليلات: فواتير المحل
 * بتاريخها + طلبات المتجر المسلّمة، والمرتجع يُطرح بتاريخه. ABC حسب **مجمل الربح** في الفترة.
 */

interface Totals {
  qty: Decimal;
  returnedQty: Decimal;
  sdg: Decimal;
  usd: Decimal;
  profit: Decimal;
}

const zero = (): Totals => ({ qty: dec(0), returnedQty: dec(0), sdg: dec(0), usd: dec(0), profit: dec(0) });
function add(t: Totals, i: ItemSales): Totals {
  return {
    qty: t.qty.plus(netQty(i)),
    returnedQty: t.returnedQty.plus(i.returnedQty),
    sdg: t.sdg.plus(netSdg(i)),
    usd: t.usd.plus(netUsd(i)),
    profit: t.profit.plus(profitUsd(i)),
  };
}
const view = (t: Totals) => ({
  qty: t.qty.toFixed(),
  returnedQty: t.returnedQty.toFixed(),
  revenueSdg: t.sdg.toFixed(0),
  revenueUsd: t.usd.toFixed(2),
  profitUsd: t.profit.toFixed(2),
  margin: marginOf(t.usd, t.profit)?.toFixed(4) ?? null,
});

/** مبيعات كل منتج في الفترة (مجموع أصنافه). */
function byProduct(items: ItemSales[]) {
  const m = new Map<string, { productId: string; categoryId: string; category: string; t: Totals }>();
  for (const i of items) {
    const r = m.get(i.productId) ?? {
      productId: i.productId,
      categoryId: i.categoryId,
      category: i.category,
      t: zero(),
    };
    r.t = add(r.t, i);
    m.set(i.productId, r);
  }
  return [...m.values()];
}

/** ABC لكل المنتجات التي بيعت في الفترة، مرتبة حسب مجمل الربح. */
export async function abcReport(range: { start: Date; end: Date }, categoryId?: string) {
  const rows = byProduct(await itemSales(range));
  const names = new Map(
    (
      await prisma.product.findMany({
        where: { id: { in: rows.map((r) => r.productId) } },
        select: { id: true, nameAr: true },
      })
    ).map((p) => [p.id, p.nameAr]),
  );
  // التصنيف على كل المنتجات، ثم الفلترة بالقسم للعرض (حتى يبقى «A» معناه من ربح المحل كله)
  const ranked = abcAnalysis(rows, (r) => r.t.profit).map((a, i) => ({
    rank: i + 1,
    productId: a.item.productId,
    name: names.get(a.item.productId) ?? "—",
    categoryId: a.item.categoryId,
    category: a.item.category,
    cls: a.cls,
    share: a.share.toFixed(4),
    cumulative: a.cumulative.toFixed(4),
    ...view(a.item.t),
  }));
  const summary = (["A", "B", "C"] as const).map((cls) => {
    const of = ranked.filter((r) => r.cls === cls);
    return {
      cls,
      count: of.length,
      profitUsd: of.reduce((a, r) => (dec(r.profitUsd).gt(0) ? a.plus(r.profitUsd) : a), dec(0)).toFixed(2),
    };
  });
  const totalProfit = summary.reduce((a, s) => a.plus(s.profitUsd), dec(0));
  const categories = [...new Map(ranked.map((r) => [r.categoryId, r.category])).entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  return {
    rows: categoryId ? ranked.filter((r) => r.categoryId === categoryId) : ranked,
    total: ranked.length,
    summary: summary.map((s) => ({
      ...s,
      share: totalProfit.gt(0) ? dec(s.profitUsd).div(totalProfit).toFixed(4) : null,
    })),
    categories,
  };
}

export type AbcRow = Awaited<ReturnType<typeof abcReport>>["rows"][number];

/** تقرير منتج واحد في فترة (مع المقارنة)، وأصنافه ومخزونها وأيام التغطية، وآخر الحركات. */
export async function productReport(productId: string, period: PeriodSpan, compare: PeriodSpan | null) {
  const product = await prisma.product.findFirst({
    where: { id: productId },
    select: {
      id: true,
      nameAr: true,
      unit: true,
      deletedAt: true,
      category: { select: { nameAr: true } },
      variants: {
        where: { deletedAt: null },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          sku: true,
          size: true,
          color: true,
          volume: true,
          isActive: true,
          stockLevel: { select: { qty: true } },
        },
      },
    },
  });
  if (!product) return null;
  const variantIds = product.variants.map((v) => v.id);
  const [items, prevItems, abc, movements] = await Promise.all([
    itemSales(period),
    compare ? itemSales(compare) : Promise.resolve(null),
    abcReport(period),
    prisma.stockMovement.findMany({
      where: { variantId: { in: variantIds } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 8,
      select: {
        id: true,
        kind: true,
        qty: true,
        createdAt: true,
        variantId: true,
        sale: { select: { id: true, number: true } },
        order: { select: { id: true, number: true } },
        shipment: { select: { id: true, number: true } },
        saleReturn: { select: { number: true } },
        adjustment: { select: { number: true } },
      },
    }),
  ]);
  const mine = items.filter((i) => i.productId === productId);
  const total = mine.reduce(add, zero());
  const prevTotal = prevItems ? prevItems.filter((i) => i.productId === productId).reduce(add, zero()) : null;
  const days = periodDays(period);
  const byVariant = new Map(mine.map((i) => [i.variantId, i]));
  const rank = abc.rows.find((r) => r.productId === productId) ?? null;
  const labels = new Map(product.variants.map((v) => [v.id, variantLabel(v) || "—"]));

  return {
    id: product.id,
    name: product.nameAr,
    unit: product.unit,
    category: product.category.nameAr,
    archived: !!product.deletedAt,
    days,
    totals: view(total),
    prev: prevTotal ? view(prevTotal) : null,
    returnRate: total.qty.plus(total.returnedQty).gt(0)
      ? total.returnedQty.div(total.qty.plus(total.returnedQty)).toFixed(4)
      : null,
    perDay: total.qty.div(days).toFixed(2),
    abc: rank ? { cls: rank.cls as AbcClass, rank: rank.rank, of: abc.total } : null,
    variants: product.variants.map((v) => {
      const it = byVariant.get(v.id);
      const t = it ? add(zero(), it) : zero();
      const stock = v.stockLevel?.qty.toString() ?? "0";
      return {
        id: v.id,
        label: labels.get(v.id) ?? "—",
        sku: v.sku,
        isActive: v.isActive,
        stock,
        cover: daysOfCover(stock, t.qty, days)?.toFixed(0) ?? null,
        ...view(t),
      };
    }),
    movements: movements.map((m) => ({
      id: m.id,
      at: m.createdAt,
      kind: MOVEMENT_LABELS[m.kind] ?? m.kind,
      variant: labels.get(m.variantId) ?? "",
      variantId: m.variantId,
      qty: m.qty.toString(),
      ref: m.sale
        ? { label: m.sale.number, href: `/pos/receipt/${m.sale.id}` }
        : m.order
          ? { label: m.order.number, href: `/admin/orders/${m.order.id}` }
          : m.shipment
            ? { label: m.shipment.number, href: `/admin/shipments/${m.shipment.id}` }
            : m.saleReturn
              ? { label: m.saleReturn.number, href: null }
              : m.adjustment
                ? { label: m.adjustment.number, href: null }
                : null,
    })),
  };
}
