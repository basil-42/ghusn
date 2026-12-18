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
  type PromotionStatus,
} from "@ghusn/core";
import { prisma, type Prisma } from "@ghusn/db";
import { z } from "zod";
import { recordAudit } from "./audit";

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

export const promotionInput = z
  .object({
    nameAr: z.string().trim().min(2, "اكتبي اسم العرض").max(80),
    nameEn: z.string().trim().max(80).optional().default(""),
    percent: z.coerce
      .number()
      .min(PROMO_MIN_PERCENT, `النسبة من ${PROMO_MIN_PERCENT}% إلى ${PROMO_MAX_PERCENT}%`)
      .max(PROMO_MAX_PERCENT, `النسبة من ${PROMO_MIN_PERCENT}% إلى ${PROMO_MAX_PERCENT}%`),
    scope: z.enum(["ALL", "CATEGORY", "PRODUCTS"]),
    categoryIds: z.array(z.string().max(40)).max(50).default([]),
    productIds: z.array(z.string().max(40)).max(500).default([]),
    from: day,
    to: day,
    inStore: z.boolean(),
    online: z.boolean(),
    occasion: z.string().trim().max(60).optional().default(""),
  })
  .refine((v) => v.inStore || v.online, { message: "اختاري المحل أو المتجر أو كليهما", path: ["inStore"] })
  .refine((v) => v.to >= v.from, { message: "تاريخ النهاية قبل البداية", path: ["to"] })
  .refine((v) => v.scope !== "CATEGORY" || v.categoryIds.length > 0, {
    message: "اختاري قسماً واحداً على الأقل",
    path: ["categoryIds"],
  })
  .refine((v) => v.scope !== "PRODUCTS" || v.productIds.length > 0, {
    message: "اختاري صنفاً واحداً على الأقل",
    path: ["productIds"],
  });
export type PromotionInput = z.infer<typeof promotionInput>;

const nextDay = (d: string) => shopDay(new Date(shopDayStart(d).getTime() + 36 * 3600_000));
const prevDay = (d: string) => shopDay(new Date(shopDayStart(d).getTime() - 12 * 3600_000));

function toData(v: PromotionInput) {
  return {
    nameAr: v.nameAr,
    nameEn: v.nameEn || null,
    kind: "PERCENT" as const,
    percent: dec(v.percent).toFixed(2),
    scope: v.scope,
    categoryIds: v.scope === "CATEGORY" ? [...new Set(v.categoryIds)] : [],
    productIds: v.scope === "PRODUCTS" ? [...new Set(v.productIds)] : [],
    inStore: v.inStore,
    online: v.online,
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

const STATUS_ORDER: Record<PromotionStatus, number> = { active: 0, scheduled: 1, ended: 2, stopped: 2 };

/** قائمة العروض: الجارية ثم القادمة ثم المنتهية، مع القطع المباعة بالعرض. */
export async function listPromotions(now: Date = new Date()) {
  const [rows, cats, sold] = await Promise.all([
    prisma.promotion.findMany({ where: { deletedAt: null }, orderBy: { startsAt: "desc" } }),
    prisma.category.findMany({ select: { id: true, nameAr: true } }),
    prisma.saleLine.groupBy({ by: ["promotionId"], where: { promotionId: { not: null } }, _sum: { qty: true } }),
  ]);
  const catNames = new Map(cats.map((c) => [c.id, c.nameAr]));
  const units = new Map(sold.map((s) => [s.promotionId, s._sum.qty?.toString() ?? "0"]));
  return rows
    .map((p) => {
      const status = promotionStatus(p, now);
      return {
        id: p.id,
        nameAr: p.nameAr,
        percent: p.percent ? dec(p.percent.toString()).toFixed() : null,
        scope: scopeText(p, catNames),
        channels: [p.inStore ? "المحل" : null, p.online ? "المتجر" : null].filter(Boolean).join(" و"),
        occasion: p.occasion,
        status,
        from: shopDay(p.startsAt),
        to: prevDay(shopDay(p.endsAt)),
        stoppedAt: p.stoppedAt,
        unitsSold: units.get(p.id) ?? "0",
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
      percent: p.percent ? dec(p.percent.toString()).toFixed() : "",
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
    title: `عرض جديد «${v.nameAr}» ${v.percent}%`,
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
    rows: rows.sort((a, b) => order[a.state] - order[b.state]).slice(0, 60),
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
