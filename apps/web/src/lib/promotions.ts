import {
  PROMO_MAX_PERCENT,
  PROMO_MIN_PERCENT,
  PROMO_WARN_MARGIN,
  applyPromotion,
  dec,
  promoMargin,
  promoUnitPrice,
  promotionCovers,
  promotionStatus,
  shopDay,
  shopDayStart,
  variantLabel,
  type AppliedPromotion,
  type Decimal,
  type FreeWrapRule,
  type PromotionStatus,
} from "@ghusn/core";
import { prisma, type OrderStatus, type Prisma } from "@ghusn/db";
import { formatAmount } from "./format";
import { z } from "zod";
import { recordAudit } from "./audit";
import { currentSellingRate } from "./pricing";

/**
 * العروض والتخفيضات (D-212). العرض نسبة على صنف أو قسم أو كل المتجر لفترة بأيام المحل،
 * ويُطبَّق تلقائياً: أكبر نسبة فقط، ويُستثنى الصنف الذي يصير تحت تكلفته. الخادم يحسب سعر العرض
 * دائماً (لا يُوثق بالجهاز).
 */

export class PromotionError extends Error {}

export const PROMOTION_STATUS_LABELS: Record<PromotionStatus, string> = {
  active: "جارٍ",
  scheduled: "قادم",
  ended: "منتهٍ",
  stopped: "أُوقف",
};

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "التاريخ غير صحيح");

const percentMsg = `النسبة من ${PROMO_MIN_PERCENT}% إلى ${PROMO_MAX_PERCENT}%`;

export const promotionInput = z
  .object({
    nameAr: z.string().trim().min(2, "اكتبي اسم العرض").max(80),
    nameEn: z.string().trim().max(80).optional().default(""),
    // PERCENT: تخفيض بنسبة · FREE_WRAP: تغليف مجاني فوق مبلغ (المتجر فقط)
    kind: z.enum(["PERCENT", "FREE_WRAP"]).default("PERCENT"),
    percent: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number().optional()),
    minTotalSdg: z.preprocess(
      (v) => (v === "" || v === null ? undefined : typeof v === "string" ? v.replace(/[,\s]/g, "") : v),
      z.coerce.number().int("المبلغ بالجنيه بلا كسور").optional(),
    ),
    maxWrapSize: z.enum(["SMALL", "MEDIUM", "LARGE"]).default("MEDIUM"),
    scope: z.enum(["ALL", "CATEGORY", "PRODUCTS"]),
    categoryIds: z.array(z.string().max(40)).max(50).default([]),
    productIds: z.array(z.string().max(40)).max(500).default([]),
    from: day,
    to: day,
    inStore: z.boolean(),
    online: z.boolean(),
    occasion: z.string().trim().max(60).optional().default(""),
  })
  .refine(
    (v) =>
      v.kind !== "PERCENT" ||
      (v.percent !== undefined && v.percent >= PROMO_MIN_PERCENT && v.percent <= PROMO_MAX_PERCENT),
    {
      message: percentMsg,
      path: ["percent"],
    },
  )
  .refine((v) => v.kind !== "FREE_WRAP" || (v.minTotalSdg !== undefined && v.minTotalSdg >= 1_000), {
    message: "اكتبي أقل مبلغ للفاتورة (1,000 ج.س فأكثر)",
    path: ["minTotalSdg"],
  })
  .refine((v) => v.kind === "FREE_WRAP" || v.inStore || v.online, {
    message: "اختاري المحل أو المتجر أو كليهما",
    path: ["inStore"],
  })
  .refine((v) => v.to >= v.from, { message: "تاريخ النهاية قبل البداية", path: ["to"] })
  .refine((v) => v.kind === "FREE_WRAP" || v.scope !== "CATEGORY" || v.categoryIds.length > 0, {
    message: "اختاري قسماً واحداً على الأقل",
    path: ["categoryIds"],
  })
  .refine((v) => v.kind === "FREE_WRAP" || v.scope !== "PRODUCTS" || v.productIds.length > 0, {
    message: "اختاري صنفاً واحداً على الأقل",
    path: ["productIds"],
  });
export type PromotionInput = z.infer<typeof promotionInput>;

const nextDay = (d: string) => shopDay(new Date(shopDayStart(d).getTime() + 36 * 3600_000));
const prevDay = (d: string) => shopDay(new Date(shopDayStart(d).getTime() - 12 * 3600_000));

function toData(v: PromotionInput) {
  const wrap = v.kind === "FREE_WRAP";
  return {
    nameAr: v.nameAr,
    nameEn: v.nameEn || null,
    kind: v.kind,
    percent: wrap ? null : dec(v.percent ?? 0).toFixed(2),
    // التغليف المجاني: على الفاتورة كلها، وفي المتجر فقط (لا تغليف في نقطة البيع)
    scope: wrap ? ("ALL" as const) : v.scope,
    categoryIds: !wrap && v.scope === "CATEGORY" ? [...new Set(v.categoryIds)] : [],
    productIds: !wrap && v.scope === "PRODUCTS" ? [...new Set(v.productIds)] : [],
    minTotalSdg: wrap ? dec(v.minTotalSdg ?? 0).toFixed(2) : null,
    maxWrapSize: wrap ? v.maxWrapSize : null,
    inStore: wrap ? false : v.inStore,
    online: wrap ? true : v.online,
    occasion: v.occasion || null,
    startsAt: shopDayStart(v.from),
    // «إلى» شامل: النهاية بداية اليوم التالي
    endsAt: shopDayStart(nextDay(v.to)),
  };
}

function scopeText(p: { scope: string; categoryIds: string[]; productIds: string[] }, cats: Map<string, string>) {
  if (p.scope === "ALL") return "كل الأصناف";
  if (p.scope === "CATEGORY") return p.categoryIds.map((id) => cats.get(id) ?? "قسم محذوف").join("، ");
  return `${p.productIds.length} ${p.productIds.length === 1 ? "منتج" : "منتجات"}`;
}

export const WRAP_SIZE_SHORT: Record<"SMALL" | "MEDIUM" | "LARGE", string> = {
  SMALL: "الصغير",
  MEDIUM: "الوسط فما دون",
  LARGE: "كل الأحجام",
};

const STATUS_ORDER: Record<PromotionStatus, number> = { active: 0, scheduled: 1, ended: 2, stopped: 2 };

/** قائمة العروض: الجارية ثم القادمة ثم المنتهية، مع القطع المباعة بالعرض. */
export async function listPromotions(now: Date = new Date()) {
  const live = { order: { status: { notIn: ["CANCELLED", "HOLD"] as OrderStatus[] } } };
  const [rows, cats, sold, web, wraps] = await Promise.all([
    prisma.promotion.findMany({ where: { deletedAt: null }, orderBy: { startsAt: "desc" } }),
    prisma.category.findMany({ select: { id: true, nameAr: true } }),
    prisma.saleLine.groupBy({ by: ["promotionId"], where: { promotionId: { not: null } }, _sum: { qty: true } }),
    prisma.orderLine.groupBy({
      by: ["promotionId"],
      where: { promotionId: { not: null }, ...live },
      _sum: { qty: true },
    }),
    prisma.order.groupBy({
      by: ["wrapPromotionId"],
      where: { wrapPromotionId: { not: null }, status: { notIn: ["CANCELLED", "HOLD"] } },
      _count: true,
    }),
  ]);
  const catNames = new Map(cats.map((c) => [c.id, c.nameAr]));
  // القطع بالعرض: المحل + طلبات المتجر القائمة
  const units = new Map<string | null, string>();
  for (const s of [...sold, ...web]) {
    units.set(
      s.promotionId,
      dec(units.get(s.promotionId) ?? 0)
        .plus(s._sum.qty?.toString() ?? "0")
        .toFixed(),
    );
  }
  const wrapCount = new Map(wraps.map((w) => [w.wrapPromotionId, w._count]));
  return rows
    .map((p) => {
      const status = promotionStatus(p, now);
      return {
        id: p.id,
        nameAr: p.nameAr,
        kind: p.kind,
        percent: p.percent ? dec(p.percent.toString()).toFixed() : null,
        scope:
          p.kind === "FREE_WRAP"
            ? `تغليف «عادي» مجاني فوق ${formatAmount(p.minTotalSdg?.toString() ?? "0", 0)} ج.س · ${WRAP_SIZE_SHORT[(p.maxWrapSize ?? "MEDIUM") as "SMALL"]}`
            : scopeText(p, catNames),
        channels: [p.inStore ? "المحل" : null, p.online ? "المتجر" : null].filter(Boolean).join(" و"),
        occasion: p.occasion,
        status,
        from: shopDay(p.startsAt),
        to: prevDay(shopDay(p.endsAt)),
        stoppedAt: p.stoppedAt,
        used: p.kind === "FREE_WRAP" ? `${wrapCount.get(p.id) ?? 0} طلب` : `${units.get(p.id) ?? "0"} قطعة`,
      };
    })
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
}

/** عرض للتعديل (القادم فقط). */
export async function getPromotionForEdit(id: string) {
  const p = await prisma.promotion.findFirst({ where: { id, deletedAt: null } });
  if (!p) return null;
  return {
    id: p.id,
    status: promotionStatus(p),
    input: {
      nameAr: p.nameAr,
      nameEn: p.nameEn ?? "",
      kind: p.kind,
      percent: p.percent ? dec(p.percent.toString()).toFixed() : "",
      minTotalSdg: p.minTotalSdg ? dec(p.minTotalSdg.toString()).toFixed(0) : "",
      maxWrapSize: (p.maxWrapSize ?? "MEDIUM") as "SMALL" | "MEDIUM" | "LARGE",
      scope: p.scope,
      categoryIds: p.categoryIds,
      productIds: p.productIds,
      from: shopDay(p.startsAt),
      to: prevDay(shopDay(p.endsAt)),
      inStore: p.inStore,
      online: p.online,
      occasion: p.occasion ?? "",
    },
  };
}

export async function createPromotion(v: PromotionInput, actorId: string): Promise<string> {
  if (v.to < shopDay(new Date())) throw new PromotionError("تاريخ النهاية مضى.");
  const p = await prisma.promotion.create({ data: { ...toData(v), createdById: actorId } });
  await recordAudit({
    type: "PROMOTION_CREATED",
    actorId,
    title: `عرض جديد «${v.nameAr}» ${v.kind === "FREE_WRAP" ? `تغليف مجاني فوق ${v.minTotalSdg}` : `${v.percent}%`}`,
    detail: `${v.from} → ${v.to}`,
    href: "/admin/promotions",
  });
  return p.id;
}

/** تعديل عرض لم يبدأ بعد — الجاري يُوقف ويُنشأ غيره، حتى لا يتغير سعر بِيع به. */
export async function updatePromotion(id: string, v: PromotionInput, actorId: string): Promise<void> {
  const p = await prisma.promotion.findFirst({ where: { id, deletedAt: null } });
  if (!p) throw new PromotionError("العرض غير موجود.");
  if (promotionStatus(p) !== "scheduled")
    throw new PromotionError("يُعدَّل العرض قبل بدايته فقط — أوقفيه وأنشئي غيره.");
  if (v.from < shopDay(new Date())) throw new PromotionError("تاريخ البداية مضى.");
  await prisma.promotion.update({ where: { id }, data: toData(v) });
  await recordAudit({
    type: "PROMOTION_UPDATED",
    actorId,
    title: `تعديل عرض «${v.nameAr}»`,
    href: "/admin/promotions",
  });
}

export async function stopPromotion(id: string, actorId: string): Promise<void> {
  const p = await prisma.promotion.findFirst({ where: { id, deletedAt: null } });
  if (!p) throw new PromotionError("العرض غير موجود.");
  if (promotionStatus(p) !== "active") throw new PromotionError("العرض ليس جارياً.");
  await prisma.promotion.update({ where: { id }, data: { stoppedAt: new Date(), stoppedById: actorId } });
  await recordAudit({
    type: "PROMOTION_STOPPED",
    actorId,
    title: `إيقاف عرض «${p.nameAr}»`,
    href: "/admin/promotions",
  });
}

/** حذف عرض لم يبدأ (حذف منطقي). الجاري يُوقف، والمنتهي يبقى للتقارير. */
export async function deletePromotion(id: string, actorId: string): Promise<void> {
  const p = await prisma.promotion.findFirst({ where: { id, deletedAt: null } });
  if (!p) throw new PromotionError("العرض غير موجود.");
  if (promotionStatus(p) !== "scheduled") throw new PromotionError("يُحذف العرض قبل بدايته فقط.");
  await prisma.promotion.update({ where: { id }, data: { deletedAt: new Date() } });
  await recordAudit({ type: "PROMOTION_DELETED", actorId, title: `حذف عرض «${p.nameAr}»`, href: "/admin/promotions" });
}

type Channel = "inStore" | "online";

/** العروض السارية لحظة `at` في قناة البيع. */
export async function activePromotions(at: Date, channel: Channel, db: Prisma.TransactionClient = prisma) {
  return db.promotion.findMany({
    where: {
      deletedAt: null,
      kind: "PERCENT",
      [channel]: true,
      startsAt: { lte: at },
      endsAt: { gt: at },
      OR: [{ stoppedAt: null }, { stoppedAt: { gt: at } }],
    },
    select: {
      id: true,
      nameAr: true,
      nameEn: true,
      percent: true,
      scope: true,
      categoryIds: true,
      productIds: true,
      endsAt: true,
    },
  });
}

export type PromoItem = {
  variantId: string;
  productId: string;
  categoryId: string;
  priceSdg: string | null;
  avgCostUsd: string;
};

export type PricedPromotion = AppliedPromotion & { name: string; nameEn: string | null; endsAt: Date };

/** سعر العرض لكل صنف (إن وُجد) بالسعر والتكلفة وسعر الجنيه الحاليين. */
export function pricePromotions(
  items: readonly PromoItem[],
  promotions: Awaited<ReturnType<typeof activePromotions>>,
  sdgPerUsd: string | null,
): Map<string, PricedPromotion> {
  const out = new Map<string, PricedPromotion>();
  if (!promotions.length || !sdgPerUsd) return out;
  for (const item of items) {
    if (!item.priceSdg) continue;
    const covering = promotions.filter((p) => p.percent && promotionCovers(p, item));
    const applied = applyPromotion({
      listPriceSdg: item.priceSdg,
      candidates: covering.map((p) => ({ id: p.id, percent: p.percent?.toString() ?? "0" })),
      avgCostUsd: item.avgCostUsd,
      sdgPerUsd,
    });
    if (!applied) continue;
    const p = covering.find((x) => x.id === applied.id);
    if (p) out.set(item.variantId, { ...applied, name: p.nameAr, nameEn: p.nameEn, endsAt: p.endsAt });
  }
  return out;
}

export interface PreviewRow {
  label: string;
  priceSdg: string;
  promoSdg: string;
  /** نسبة 0..1 كنص — لمن يرى التكاليف فقط */
  margin: string | null;
  state: "ok" | "low" | "excluded";
}

/** فحص الهامش قبل الحفظ: كل صنف بسعر في النطاق، بتكلفته الحالية وسعر الجنيه اليوم. */
export async function previewPromotion(
  target: { scope: "ALL" | "CATEGORY" | "PRODUCTS"; categoryIds: string[]; productIds: string[]; percent: number },
  sdgPerUsd: string | null,
  /** أقصى عدد أسطر يُرجع (النموذج 60؛ صفحة التقرير أكثر) */
  limit = 60,
) {
  if (!(target.percent >= PROMO_MIN_PERCENT && target.percent <= PROMO_MAX_PERCENT)) return null;
  const variants = await prisma.productVariant.findMany({
    where: {
      deletedAt: null,
      isActive: true,
      priceSdg: { not: null },
      product: {
        deletedAt: null,
        isActive: true,
        type: "STOCK",
        ...(target.scope === "CATEGORY" ? { categoryId: { in: target.categoryIds } } : {}),
        ...(target.scope === "PRODUCTS" ? { id: { in: target.productIds } } : {}),
      },
    },
    include: { product: { select: { nameAr: true } }, stockLevel: { select: { avgCostUsd: true } } },
    orderBy: [{ product: { nameAr: "asc" } }, { sortOrder: "asc" }],
    take: 1000,
  });
  const rows: PreviewRow[] = variants.map((v) => {
    const price = dec(v.priceSdg?.toString() ?? "0");
    const promo = promoUnitPrice(price, target.percent);
    const m = sdgPerUsd
      ? promoMargin({ promoPriceSdg: promo, avgCostUsd: v.stockLevel?.avgCostUsd.toString() ?? "0", sdgPerUsd })
      : null;
    return {
      label: [v.product.nameAr, variantLabel(v)].filter(Boolean).join(" · "),
      priceSdg: price.toFixed(0),
      promoSdg: promo.toFixed(0),
      margin: m ? m.toFixed(4) : null,
      state: m === null ? "ok" : m.lt(0) ? "excluded" : m.lt(PROMO_WARN_MARGIN) ? "low" : "ok",
    };
  });
  const order = { excluded: 0, low: 1, ok: 2 } as const;
  return {
    total: rows.length,
    ok: rows.filter((r) => r.state === "ok").length,
    low: rows.filter((r) => r.state === "low").length,
    excluded: rows.filter((r) => r.state === "excluded").length,
    rows: rows.sort((a, b) => order[a.state] - order[b.state]).slice(0, limit),
  };
}

/** خيارات نموذج العرض: المنتجات (اسم وقسم فقط — بلا تكلفة) ومناسبات العروض السابقة. */
export async function promotionFormOptions() {
  const [products, occasions] = await Promise.all([
    prisma.product.findMany({
      where: { deletedAt: null, isActive: true, type: "STOCK" },
      select: { id: true, nameAr: true, category: { select: { nameAr: true } } },
      orderBy: { nameAr: "asc" },
    }),
    prisma.promotion.findMany({
      where: { deletedAt: null, occasion: { not: null } },
      distinct: ["occasion"],
      select: { occasion: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);
  return {
    products: products.map((p) => ({ id: p.id, nameAr: p.nameAr, category: p.category.nameAr })),
    occasions: occasions.flatMap((o) => (o.occasion ? [o.occasion] : [])),
  };
}

/** التغليف المجاني الجاري في المتجر (D-212): أقل حد إن تعدّد. */
export async function activeFreeWrap(
  at: Date = new Date(),
): Promise<(FreeWrapRule & { name: string; nameEn: string | null }) | null> {
  const rows = await prisma.promotion.findMany({
    where: {
      deletedAt: null,
      kind: "FREE_WRAP",
      online: true,
      startsAt: { lte: at },
      endsAt: { gt: at },
      OR: [{ stoppedAt: null }, { stoppedAt: { gt: at } }],
    },
    orderBy: { minTotalSdg: "asc" },
    take: 1,
  });
  const p = rows[0];
  if (!p?.minTotalSdg || !p.maxWrapSize || p.maxWrapSize === "NONE") return null;
  return {
    id: p.id,
    name: p.nameAr,
    nameEn: p.nameEn,
    minTotalSdg: dec(p.minTotalSdg.toString()).toFixed(0),
    maxWrapSize: p.maxWrapSize,
  };
}

/** أسعار عروض المتجر الإلكتروني الآن لهذه الأصناف (D-212). */
export async function onlinePromoPrices(items: readonly PromoItem[], at: Date = new Date()) {
  if (items.length === 0) return new Map<string, PricedPromotion>();
  const [promos, rate] = await Promise.all([activePromotions(at, "online"), currentSellingRate()]);
  return pricePromotions(items, promos, rate);
}

/** ملخص عروض المتجر الجارية لصفحة «العروض» (D-212): الأسماء ونسبها وآخر يوم، والتغليف المجاني. */
export async function onlineOffersSummary(locale: "ar" | "en", at: Date = new Date()) {
  const [promos, wrap] = await Promise.all([activePromotions(at, "online"), activeFreeWrap(at)]);
  const name = (ar: string, en: string | null) => (locale === "en" && en) || ar;
  return {
    promos: promos.map((p) => ({
      name: name(p.nameAr, p.nameEn),
      percent: dec(p.percent?.toString() ?? "0").toFixed(),
      endsDay: prevDay(shopDay(p.endsAt)),
    })),
    freeWrap: wrap ? { name: name(wrap.name, wrap.nameEn), minTotalSdg: dec(wrap.minTotalSdg).toFixed(0) } : null,
  };
}

/**
 * تقرير العرض (D-212): ما بِيع به في المحل والمتجر، وكلفة الخصم، والربح بعده (المحل — بتكلفة لحظة البيع)،
 * ومقارنة القطع بنفس المدة قبل العرض لنفس النطاق. التغليف المجاني: عدد الطلبات والمبلغ المُعفى.
 */
export async function promotionReport(id: string, now: Date = new Date()) {
  const p = await prisma.promotion.findFirst({ where: { id, deletedAt: null } });
  if (!p) return null;
  const status = promotionStatus(p, now);
  const end = [p.endsAt, p.stoppedAt ?? p.endsAt, now].reduce((a, b) => (b < a ? b : a));
  const days = Math.max(1, Math.ceil((end.getTime() - p.startsAt.getTime()) / 86_400_000));
  const base = {
    id: p.id,
    name: p.nameAr,
    kind: p.kind,
    percent: p.percent ? dec(p.percent.toString()).toFixed() : null,
    status,
    from: shopDay(p.startsAt),
    to: prevDay(shopDay(p.endsAt)),
    days,
  };
  const live: OrderStatus[] = ["CANCELLED", "HOLD"];
  if (p.kind === "FREE_WRAP") {
    const orders = await prisma.order.aggregate({
      where: { wrapPromotionId: p.id, status: { notIn: live } },
      _count: true,
      _sum: { wrapFreeSdg: true },
    });
    return {
      ...base,
      covered: null,
      scopeText: "الفاتورة كلها",
      channels: "المتجر",
      wrap: { orders: orders._count, waivedSdg: orders._sum.wrapFreeSdg?.toString() ?? "0" },
      sales: null,
    };
  }

  const [shop, web] = await Promise.all([
    prisma.saleLine.findMany({
      where: { promotionId: p.id },
      select: {
        variantId: true,
        label: true,
        qty: true,
        unitPriceSdg: true,
        listPriceSdg: true,
        netSdg: true,
        costUsd: true,
        sale: { select: { sdgPerUsd: true } },
      },
    }),
    prisma.orderLine.findMany({
      where: { promotionId: p.id, order: { status: { notIn: live } } },
      select: { variantId: true, label: true, qty: true, unitPriceSdg: true, listPriceSdg: true, lineTotalSdg: true },
    }),
  ]);
  const rate = await currentSellingRate();
  let units = dec(0);
  let revenueSdg = dec(0);
  let discountSdg = dec(0);
  let discountUsd = dec(0);
  let shopRevenueUsd = dec(0);
  let shopCostUsd = dec(0);
  const byItem = new Map<string, { label: string; units: Decimal; discount: Decimal }>();
  const add = (variantId: string, label: string, qty: Decimal, d: Decimal) => {
    const r = byItem.get(variantId) ?? { label, units: dec(0), discount: dec(0) };
    r.units = r.units.plus(qty);
    r.discount = r.discount.plus(d);
    byItem.set(variantId, r);
  };
  for (const l of shop) {
    const qty = dec(l.qty.toString());
    const d = dec(l.listPriceSdg?.toString() ?? "0")
      .minus(l.unitPriceSdg.toString())
      .mul(qty)
      .toDecimalPlaces(0);
    const r = dec(l.sale.sdgPerUsd.toString());
    units = units.plus(qty);
    revenueSdg = revenueSdg.plus(l.netSdg.toString());
    discountSdg = discountSdg.plus(d);
    discountUsd = discountUsd.plus(d.div(r));
    shopRevenueUsd = shopRevenueUsd.plus(dec(l.netSdg.toString()).div(r));
    shopCostUsd = shopCostUsd.plus(l.costUsd.toString());
    add(l.variantId, l.label, qty, d);
  }
  for (const l of web) {
    const qty = dec(l.qty.toString());
    const d = dec(l.listPriceSdg?.toString() ?? "0")
      .minus(l.unitPriceSdg.toString())
      .mul(qty);
    units = units.plus(qty);
    revenueSdg = revenueSdg.plus(l.lineTotalSdg.toString());
    discountSdg = discountSdg.plus(d);
    // طلب المتجر: بسعر الجنيه الحالي (تقديري حتى التسليم)
    if (rate) discountUsd = discountUsd.plus(d.div(rate));
    add(l.variantId, l.label, qty, d);
  }
  // المقارنة: نفس المدة قبل البداية، لأصناف النطاق (المحل + طلبات المتجر القائمة)
  const before = { gte: new Date(p.startsAt.getTime() - days * 86_400_000), lt: p.startsAt };
  const scopeWhere: Prisma.ProductVariantWhereInput =
    p.scope === "CATEGORY"
      ? { product: { categoryId: { in: p.categoryIds } } }
      : p.scope === "PRODUCTS"
        ? { productId: { in: p.productIds } }
        : {};
  const [prevShop, prevWeb] = await Promise.all([
    prisma.saleLine.aggregate({ where: { sale: { createdAt: before }, variant: scopeWhere }, _sum: { qty: true } }),
    prisma.orderLine.aggregate({
      where: { order: { createdAt: before, status: { notIn: live } }, variant: scopeWhere },
      _sum: { qty: true },
    }),
  ]);
  const prevUnits = dec(prevShop._sum.qty?.toString() ?? "0").plus(prevWeb._sum.qty?.toString() ?? "0");
  // الأصناف المشمولة الآن بأسعار اليوم وتكلفتها: سعرها قبل وبعد، والمستثنى (تحت التكلفة)
  const covered = p.percent
    ? await previewPromotion(
        { scope: p.scope, categoryIds: p.categoryIds, productIds: p.productIds, percent: Number(p.percent.toString()) },
        rate,
        500,
      )
    : null;
  return {
    ...base,
    covered,
    scopeText:
      p.scope === "ALL"
        ? "كل الأصناف"
        : p.scope === "CATEGORY"
          ? (await prisma.category.findMany({ where: { id: { in: p.categoryIds } }, select: { nameAr: true } }))
              .map((c) => c.nameAr)
              .join("، ")
          : `${p.productIds.length} منتج`,
    channels: [p.inStore ? "المحل" : null, p.online ? "المتجر" : null].filter(Boolean).join(" و"),
    wrap: null,
    sales: {
      units: units.toFixed(),
      shopUnits: shop.reduce((a, l) => a.plus(l.qty.toString()), dec(0)).toFixed(),
      webUnits: web.reduce((a, l) => a.plus(l.qty.toString()), dec(0)).toFixed(),
      prevUnits: prevUnits.toFixed(),
      change: prevUnits.gt(0) ? units.minus(prevUnits).div(prevUnits).toFixed(4) : null,
      revenueSdg: revenueSdg.toFixed(0),
      discountSdg: discountSdg.toFixed(0),
      discountUsd: discountUsd.toFixed(2),
      // ربح المحل بعد الخصم (بتكلفة لحظة البيع) — لمن يرى التكاليف
      shopProfitUsd: shopRevenueUsd.minus(shopCostUsd).toFixed(2),
      items: [...byItem.values()]
        .map((r) => ({ label: r.label, units: r.units.toFixed(), discountSdg: r.discount.toFixed(0) }))
        .sort((a, b) => dec(b.units).comparedTo(a.units))
        .slice(0, 20),
    },
  };
}
