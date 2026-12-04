import {
  AGE_BUCKETS,
  EXPIRY_SOON_DAYS,
  OVERSTOCK_DAYS,
  TURNOVER_WINDOW_DAYS,
  ageBucket,
  annualTurnover,
  coverDays,
  dec,
  expiresSoon,
  stockFlag,
  variantLabel,
  type AgeBucket,
  type Decimal,
} from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { SELLING_CURRENCY, getRateAt } from "./exchange-rates";
import { itemSales } from "./insights";
import { listPriceReview } from "./pricing";
import { getInsightsSettings } from "./settings";

/**
 * تقرير المخزون (D-184) — للمالك والمديرة (فيه التكلفة). كله «الآن» (لا فترة):
 * القيمة بالتكلفة (الرصيد × متوسط التكلفة) وبسعر البيع، العمر من دفعات الشحنات المتبقية، الدوران بتكلفة
 * مباع آخر 90 يوماً، وأثر سعر الصرف من نفس حساب «مراجعة الأسعار».
 */

const DAY_MS = 86_400_000;
const str = (v: { toString(): string } | null | undefined) => v?.toString() ?? "0";

type Group = { key: string; label: string; qty: Decimal; costUsd: Decimal; saleSdg: Decimal; unpricedCost: Decimal };
const group = (key: string, label: string): Group => ({
  key,
  label,
  qty: dec(0),
  costUsd: dec(0),
  saleSdg: dec(0),
  unpricedCost: dec(0),
});

export async function stockReport(now = new Date()) {
  const [levels, batches, settings, rate, rate30, review] = await Promise.all([
    prisma.stockLevel.findMany({
      where: { qty: { gt: 0 }, variant: { deletedAt: null, product: { deletedAt: null } } },
      select: {
        qty: true,
        avgCostUsd: true,
        variant: {
          select: {
            id: true,
            priceSdg: true,
            product: { select: { category: { select: { id: true, nameAr: true } } } },
          },
        },
      },
    }),
    prisma.stockBatch.findMany({
      where: { qtyRemaining: { gt: 0 }, variant: { deletedAt: null, product: { deletedAt: null } } },
      select: {
        id: true,
        qtyRemaining: true,
        landedUnitUsd: true,
        receivedAt: true,
        expiresAt: true,
        variant: {
          select: {
            id: true,
            size: true,
            color: true,
            volume: true,
            product: { select: { nameAr: true } },
          },
        },
        shipmentLine: { select: { shipment: { select: { supplier: { select: { id: true, name: true } } } } } },
      },
    }),
    getInsightsSettings(),
    getRateAt(SELLING_CURRENCY, now),
    getRateAt(SELLING_CURRENCY, new Date(now.getTime() - 30 * DAY_MS)),
    listPriceReview({ all: true }),
  ]);

  // ---------- 1. القيمة ----------
  const total = group("all", "الكل");
  const byCat = new Map<string, Group>();
  let unpricedCount = 0;
  for (const l of levels) {
    const qty = dec(str(l.qty));
    const cost = qty.mul(str(l.avgCostUsd));
    const cat = l.variant.product.category;
    const g = byCat.get(cat.id) ?? group(cat.id, cat.nameAr);
    for (const x of [g, total]) {
      x.qty = x.qty.plus(qty);
      x.costUsd = x.costUsd.plus(cost);
      if (l.variant.priceSdg) x.saleSdg = x.saleSdg.plus(qty.mul(str(l.variant.priceSdg)));
      else x.unpricedCost = x.unpricedCost.plus(cost);
    }
    if (!l.variant.priceSdg) unpricedCount += 1;
    byCat.set(cat.id, g);
  }
  const toUsd = (sdg: Decimal) => (rate ? sdg.div(rate) : null);
  const view = (g: Group) => {
    const saleUsd = toUsd(g.saleSdg);
    const pricedCost = g.costUsd.minus(g.unpricedCost);
    const latent = saleUsd ? saleUsd.minus(pricedCost) : null;
    return {
      key: g.key,
      label: g.label,
      qty: g.qty.toFixed(),
      costUsd: g.costUsd.toFixed(2),
      saleSdg: g.saleSdg.toFixed(0),
      saleUsd: saleUsd?.toFixed(2) ?? null,
      latentUsd: latent?.toFixed(2) ?? null,
      latentMargin: latent && saleUsd?.gt(0) ? latent.div(saleUsd).toFixed(4) : null,
      share: total.costUsd.gt(0) ? g.costUsd.div(total.costUsd).toFixed(4) : null,
    };
  };

  // حسب المورد: من الدفعات المتبقية (تكلفة وصولها)
  const bySupplier = new Map<string, { label: string; qty: Decimal; costUsd: Decimal }>();
  for (const b of batches) {
    const s = b.shipmentLine?.shipment.supplier;
    const key = s?.id ?? "none";
    const x = bySupplier.get(key) ?? { label: s?.name ?? "رصيد افتتاحي / تسوية", qty: dec(0), costUsd: dec(0) };
    const q = dec(str(b.qtyRemaining));
    x.qty = x.qty.plus(q);
    x.costUsd = x.costUsd.plus(q.mul(str(b.landedUnitUsd)));
    bySupplier.set(key, x);
  }
  const batchTotal = [...bySupplier.values()].reduce((a, x) => a.plus(x.costUsd), dec(0));

  // ---------- 2. العمر والصلاحية ----------
  const buckets = new Map<AgeBucket, Decimal>(AGE_BUCKETS.map((b) => [b.key, dec(0)]));
  const oldest = new Map<
    string,
    { label: string; qty: Decimal; costUsd: Decimal; receivedAt: Date; variantId: string }
  >();
  const expiring: { id: string; label: string; variantId: string; qty: string; costUsd: string; expiresAt: Date }[] =
    [];
  for (const b of batches) {
    const q = dec(str(b.qtyRemaining));
    const cost = q.mul(str(b.landedUnitUsd));
    const k = ageBucket(b.receivedAt, now);
    buckets.set(k, (buckets.get(k) ?? dec(0)).plus(cost));
    const label = [b.variant.product.nameAr, variantLabel(b.variant)].filter(Boolean).join(" · ");
    if (k === "180+") {
      const o = oldest.get(b.variant.id) ?? {
        label,
        qty: dec(0),
        costUsd: dec(0),
        receivedAt: b.receivedAt,
        variantId: b.variant.id,
      };
      o.qty = o.qty.plus(q);
      o.costUsd = o.costUsd.plus(cost);
      if (b.receivedAt < o.receivedAt) o.receivedAt = b.receivedAt;
      oldest.set(b.variant.id, o);
    }
    if (expiresSoon(b.expiresAt, now)) {
      expiring.push({
        id: b.id,
        label,
        variantId: b.variant.id,
        qty: q.toFixed(),
        costUsd: cost.toFixed(2),
        expiresAt: b.expiresAt as Date,
      });
    }
  }

  // ---------- 3. الدوران ----------
  const window = { start: new Date(now.getTime() - TURNOVER_WINDOW_DAYS * DAY_MS), end: now };
  const sold = await itemSales(window);
  const cogsByCat = new Map<string, Decimal>();
  for (const i of sold) {
    cogsByCat.set(i.categoryId, (cogsByCat.get(i.categoryId) ?? dec(0)).plus(i.cost.minus(i.returnedCost)));
  }
  const totalCogs = [...cogsByCat.values()].reduce((a, x) => a.plus(x), dec(0));
  const turnRow = (key: string, label: string, stockUsd: Decimal, cogs: Decimal) => {
    const cover = coverDays(stockUsd, cogs);
    return {
      key,
      label,
      stockUsd: stockUsd.toFixed(2),
      cogsUsd: cogs.toFixed(2),
      turnover: annualTurnover(cogs, stockUsd)?.toFixed(1) ?? null,
      cover: cover?.toFixed(0) ?? null,
      flag: stockFlag(cover, stockUsd, settings.leadTimeDays),
    };
  };
  const catIds = new Set([...byCat.keys(), ...cogsByCat.keys()]);
  const catNames = new Map([...byCat.values()].map((g) => [g.key, g.label]));
  const missing = [...catIds].filter((id) => !catNames.has(id));
  if (missing.length) {
    for (const c of await prisma.category.findMany({
      where: { id: { in: missing } },
      select: { id: true, nameAr: true },
    })) {
      catNames.set(c.id, c.nameAr);
    }
  }
  const turnoverRows = [...catIds]
    .map((id) => turnRow(id, catNames.get(id) ?? "—", byCat.get(id)?.costUsd ?? dec(0), cogsByCat.get(id) ?? dec(0)))
    .sort((a, b) => dec(b.turnover ?? -1).cmp(a.turnover ?? -1));

  // ---------- 4. أثر سعر الصرف ----------
  let lowCount = 0;
  let lowStockCost = dec(0);
  let recoverUsd = dec(0);
  if (review.rate) {
    for (const r of review.rows) {
      const qty = dec(r.qty);
      if (r.kind !== "LOW") continue;
      lowCount += 1;
      if (qty.lte(0)) continue;
      lowStockCost = lowStockCost.plus(qty.mul(r.avgCostUsd));
      if (r.suggestedSdg && r.priceSdg) {
        recoverUsd = recoverUsd.plus(qty.mul(dec(r.suggestedSdg).minus(r.priceSdg)).div(review.rate));
      }
    }
  }
  const totalView = view(total);

  return {
    rate,
    value: {
      total: totalView,
      unpricedCount,
      unpricedCostUsd: total.unpricedCost.toFixed(2),
      byCategory: [...byCat.values()].map(view).sort((a, b) => dec(b.costUsd).cmp(a.costUsd)),
      bySupplier: [...bySupplier.entries()]
        .map(([key, x]) => ({
          key,
          label: x.label,
          qty: x.qty.toFixed(),
          costUsd: x.costUsd.toFixed(2),
          share: batchTotal.gt(0) ? x.costUsd.div(batchTotal).toFixed(4) : null,
        }))
        .sort((a, b) => dec(b.costUsd).cmp(a.costUsd)),
    },
    aging: {
      buckets: AGE_BUCKETS.map((b) => {
        const v = buckets.get(b.key) ?? dec(0);
        return {
          key: b.key,
          label: b.label,
          costUsd: v.toFixed(2),
          share: batchTotal.gt(0) ? v.div(batchTotal).toFixed(4) : null,
        };
      }),
      oldest: [...oldest.values()]
        .sort((a, b) => b.costUsd.cmp(a.costUsd))
        .slice(0, 15)
        .map((o) => ({ ...o, qty: o.qty.toFixed(), costUsd: o.costUsd.toFixed(2) })),
      expiring: expiring.sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime()),
      expiringCostUsd: expiring.reduce((a, e) => a.plus(e.costUsd), dec(0)).toFixed(2),
      expiryDays: EXPIRY_SOON_DAYS,
    },
    turnover: {
      total: turnRow("all", "الكل", total.costUsd, totalCogs),
      rows: turnoverRows,
      windowDays: TURNOVER_WINDOW_DAYS,
      leadDays: settings.leadTimeDays,
      overstockDays: OVERSTOCK_DAYS,
    },
    fx: {
      rate,
      rate30,
      change: rate && rate30 && dec(rate30).gt(0) ? dec(rate).minus(rate30).div(rate30).toFixed(4) : null,
      lowCount,
      lowStockCostUsd: lowStockCost.toFixed(2),
      latentUsd: totalView.latentUsd,
      recoverUsd: recoverUsd.toFixed(2),
    },
  };
}

export type StockReport = Awaited<ReturnType<typeof stockReport>>;
