import { randomBytes } from "node:crypto";
import {
  bulkTarget,
  assertTransition,
  consumeBatches,
  CoreError,
  dec,
  isStockOut,
  normalizePhone,
  resolveCustomerName,
  CARD_FROM_MAX,
  CARD_MESSAGE_MAX,
  effectiveWrapSize,
  orderTotals,
  quoteWrap,
  wrapMaterialNeeds,
  HOLD_MINUTES,
  HOLD_PURGE_DAYS,
  paymentDueAfterRejection,
  RESERVING_STATUSES,
  roundMoney,
  sum,
  variantLabel,
  weightedAverageCost,
  type Decimal,
  type OrderStatus,
  type WrapQuote,
  type WrappableSize,
  freeWrapDiscount,
  freeWrapRemaining,
  type FreeWrapRule,
  type FreeWrapSize,
} from "@ghusn/core";
import { Prisma, prisma, type DeliveryCity, type Fulfillment, type WrapTier } from "@ghusn/db";
import { storeVariantLabel, variantOptionInclude } from "./option-labels";
import { nextDocumentNumber } from "./documents";
import { notifyNewOrder, notifyPaymentProof } from "./notifications";
import { kickPushDelivery } from "./push";
import { currentSellingRate } from "./pricing";
import { PrivateImageError, savePrivateImage } from "./private-images";
import { activeCardDesign, activeWrapTiers } from "./wrapping";
import { bankakAccount, posWallets } from "./settings";
import { activeFreeWrap, onlinePromoPrices } from "./promotions";

/**
 * طلبات المتجر (D-88، customer-journey). السعر بالجنيه يُثبَّت عند الإنشاء؛ المخزون محجوز حتى
 * «قيد التجهيز» ثم يُخصم فعلياً (نفس منطق نقطة البيع: FEFO والمتوسط المرجّح). كل تغيير حالة يمر
 * بـ transitionOrder ويُكتب في OrderStatusHistory.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** خطأ للعميل بكود ثابت؛ الواجهة تترجمه (عربي/إنجليزي). */
export class OrderError extends Error {
  constructor(
    readonly code:
      | "EMPTY"
      | "TOO_MANY"
      | "INVALID_QTY"
      | "INVALID_PHONE"
      | "INVALID_RECIPIENT_PHONE"
      | "UNAVAILABLE"
      | "PRICE_CHANGED"
      | "DELIVERY_NEEDS_BANKAK"
      | "CONFLICT"
      | "INVALID"
      | "BANKAK_UNAVAILABLE"
      | "PAYMENT_CLOSED"
      | "IMAGE_TOO_LARGE"
      | "IMAGE_UNREADABLE"
      | "WRAP_UNAVAILABLE"
      | "CARD_DESIGN_UNAVAILABLE"
      | "CARD_TOO_LONG"
      | "HOLD_EXPIRED",
    readonly params: Record<string, string> = {},
  ) {
    super(code);
  }
}

/** خطأ لموظفات المحل (عربي). */
export class OrderActionError extends Error {}

export const MAX_ORDER_LINES = 30;
export const MAX_LINE_QTY = 20;
const RESERVING = RESERVING_STATUSES as unknown as OrderStatus[];
/** يحجز المخزون: الطلبات قبل التجهيز، والحجز المؤقت داخل مدته فقط (D-187). */
const reservingSql = Prisma.sql`(o."status"::text IN (${Prisma.join(RESERVING)}) OR (o."status" = 'HOLD' AND o."paymentDueAt" > now()))`;

/** المحجوز لكل متغيّر: كميات الطلبات التي لم يبدأ تجهيزها. */
export async function reservedByVariant(db: Db, variantIds?: string[]): Promise<Map<string, Decimal>> {
  const rows = await db.$queryRaw<{ variantId: string; qty: Prisma.Decimal }[]>`
    SELECT ol."variantId", SUM(ol."qty") AS "qty"
      FROM "OrderLine" ol JOIN "Order" o ON o."id" = ol."orderId"
     WHERE ${reservingSql}
       ${variantIds ? Prisma.sql`AND ol."variantId" IN (${Prisma.join(variantIds.length ? variantIds : [""])})` : Prisma.empty}
     GROUP BY ol."variantId"`;
  return new Map(rows.map((r) => [r.variantId, dec(r.qty.toString())]));
}

/** المتغيّرات النشطة المسعّرة التي لها متاح للبيع أونلاين (الرصيد − المحجوز > 0). */
export async function availableVariantIds(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT v."id" FROM "ProductVariant" v
      JOIN "StockLevel" s ON s."variantId" = v."id"
      LEFT JOIN (
        SELECT ol."variantId", SUM(ol."qty") AS "qty"
          FROM "OrderLine" ol JOIN "Order" o ON o."id" = ol."orderId"
         WHERE ${reservingSql}
         GROUP BY ol."variantId"
      ) r ON r."variantId" = v."id"
     WHERE v."deletedAt" IS NULL AND v."isActive" AND v."priceSdg" IS NOT NULL
       AND s."qty" - COALESCE(r."qty", 0) > 0`;
  return rows.map((r) => r.id);
}

/** المتاح لكل متغيّر (الرصيد − المحجوز) — للخادم فقط؛ المتجر يعرض «متوفر» و«كمية محدودة» دون العدد. */
export async function availableQtyByVariant(variantIds: string[]): Promise<Map<string, Decimal>> {
  if (variantIds.length === 0) return new Map();
  const [levels, reserved] = await Promise.all([
    prisma.stockLevel.findMany({ where: { variantId: { in: variantIds } }, select: { variantId: true, qty: true } }),
    reservedByVariant(prisma, variantIds),
  ]);
  return new Map(levels.map((l) => [l.variantId, dec(l.qty.toString()).minus(reserved.get(l.variantId) ?? 0)]));
}

/** المنتجات الظاهرة في المتجر (نفس شروط lib/storefront). */
const webVisible = {
  deletedAt: null,
  isActive: true,
  priceSdg: { not: null },
  product: { deletedAt: null, isActive: true, isWebVisible: true, type: "STOCK", category: { isActive: true } },
} satisfies Prisma.ProductVariantWhereInput;

export interface CartItemInput {
  variantId: string;
  qty: number;
}

function checkItems(items: CartItemInput[]) {
  if (items.length === 0) throw new OrderError("EMPTY");
  if (items.length > MAX_ORDER_LINES) throw new OrderError("TOO_MANY");
  if (new Set(items.map((i) => i.variantId)).size !== items.length) throw new OrderError("INVALID_QTY");
  for (const i of items) {
    if (!Number.isInteger(i.qty) || i.qty < 1 || i.qty > MAX_LINE_QTY) throw new OrderError("INVALID_QTY");
  }
}

export interface CartQuoteLine {
  variantId: string;
  productId: string;
  name: string;
  option: string;
  imageKey: string | null;
  imageFull: boolean;
  qty: number;
  unitPriceSdg: string;
  lineTotalSdg: string;
  /** عرض جارٍ (D-212): سعر الوحدة قبله ونسبته — null بلا عرض */
  listPriceSdg: string | null;
  promoPercent: string | null;
  /** المتاح يكفي الكمية المطلوبة (لا تُكشف الكمية نفسها). */
  available: boolean;
}

/** مستوى تغليف لهذه السلة (D-165): السعر من أحجام القطع، أو غير متاح. */
export interface CartWrapOption {
  tier: WrapTier;
  name: string;
  available: boolean;
  priceSdg: string;
  /** تفصيل السعر: «عطر 5,000 + دبدوب 15,000». */
  parts: { name: string; qty: number; priceSdg: string }[];
  /** قطع لا تُغلّف (مثل الورود). */
  skipped: string[];
  /** التغليف المجاني (D-212): المبلغ المُعفى من priceSdg (priceSdg بعده) */
  freeSdg: string;
}

/** عرض السلة من أسعار وتوفر الخادم الآن. الأصناف غير المعروضة تُسقط. */
export interface CartQuote {
  lines: CartQuoteLine[];
  subtotalSdg: string;
  /** مستويات التغليف المفعّلة بأسعارها لهذه السلة. */
  wrapOptions: CartWrapOption[];
  /** التغليف المختار إن كان متاحاً. */
  wrap: { tier: WrapTier; name: string; priceSdg: string; freeSdg: string } | null;
  totalSdg: string;
  allAvailable: boolean;
  /** ما وفّره العميل بالعروض والتغليف المجاني (D-212) */
  savingsSdg: string;
  /** عرض التغليف المجاني الجاري: الحد وكم بقي للوصول إليه */
  freeWrap: { name: string; minTotalSdg: string; remainingSdg: string; maxWrapSize: FreeWrapSize } | null;
}

/** الحقول اللازمة من المنتج لحجم التغليف (والقسم للعروض). */
const wrapSizeSelect = { wrapSize: true, categoryId: true, category: { select: { defaultWrapSize: true } } } as const;

/** عروض المتجر لأصناف السلة أو الطلب (D-212) — السعر من الخادم دائماً. */
function orderPromos(
  variants: readonly {
    id: string;
    productId: string;
    priceSdg: Prisma.Decimal | null;
    product: { categoryId: string };
    stockLevel?: { avgCostUsd: Prisma.Decimal } | null;
  }[],
) {
  return onlinePromoPrices(
    variants.map((v) => ({
      variantId: v.id,
      productId: v.productId,
      categoryId: v.product.categoryId,
      priceSdg: v.priceSdg ? dec(v.priceSdg.toString()).toFixed(0) : null,
      avgCostUsd: v.stockLevel?.avgCostUsd.toString() ?? "0",
    })),
  );
}

/** الإعفاء من التغليف (D-212) لمستوى وسعر محسوب. */
function wrapFree(
  rule: FreeWrapRule | null,
  tier: WrapTier,
  subtotal: Decimal,
  quote: Extract<WrapQuote, { available: true }>,
): Decimal {
  return freeWrapDiscount({
    rule,
    tier,
    subtotalSdg: subtotal,
    lines: quote.lines.map((l) => ({ size: l.size, lineTotalSdg: l.lineTotalSdg })),
  });
}

export async function quoteCart(
  locale: string,
  items: CartItemInput[],
  wrapTier: WrapTier | null = null,
): Promise<CartQuote> {
  const clean = items.filter((i) => Number.isInteger(i.qty) && i.qty >= 1).slice(0, MAX_ORDER_LINES);
  if (clean.length === 0) {
    return {
      lines: [],
      subtotalSdg: "0",
      wrapOptions: [],
      wrap: null,
      totalSdg: "0",
      allAvailable: false,
      savingsSdg: "0",
      freeWrap: null,
    };
  }
  const ids = clean.map((i) => i.variantId);
  const [variants, reserved] = await Promise.all([
    prisma.productVariant.findMany({
      where: { ...webVisible, id: { in: ids } },
      include: {
        ...variantOptionInclude,
        stockLevel: { select: { qty: true, avgCostUsd: true } },
        product: {
          select: {
            id: true,
            nameAr: true,
            nameEn: true,
            images: { orderBy: { sortOrder: "asc" }, take: 1, select: { key: true, fullBleed: true } },
            ...wrapSizeSelect,
          },
        },
      },
    }),
    reservedByVariant(prisma, ids),
  ]);
  const byId = new Map(variants.map((v) => [v.id, v]));
  const [promos, freeRule] = await Promise.all([orderPromos(variants), activeFreeWrap()]);
  const lines: CartQuoteLine[] = [];
  for (const i of clean) {
    const v = byId.get(i.variantId);
    if (!v) continue;
    const qty = Math.min(i.qty, MAX_LINE_QTY);
    const promo = promos.get(v.id);
    const unit = promo?.unitPriceSdg ?? dec(v.priceSdg?.toString() ?? "0");
    const avail = dec(v.stockLevel?.qty.toString() ?? "0").minus(reserved.get(v.id) ?? 0);
    lines.push({
      variantId: v.id,
      productId: v.product.id,
      name: locale === "en" && v.product.nameEn ? v.product.nameEn : v.product.nameAr,
      option: storeVariantLabel(locale, v),
      imageKey: v.product.images[0]?.key ?? null,
      imageFull: v.product.images[0]?.fullBleed ?? false,
      qty,
      unitPriceSdg: unit.toFixed(0),
      lineTotalSdg: unit.mul(qty).toFixed(0),
      listPriceSdg: promo ? promo.listPriceSdg.toFixed(0) : null,
      promoPercent: promo ? promo.percent.toFixed() : null,
      available: avail.gte(qty),
    });
  }
  const subtotal = sum(lines.map((l) => l.lineTotalSdg));
  const nameOf = new Map(lines.map((l) => [l.variantId, l.name]));
  const wrapLines = lines.map((l) => {
    const p = byId.get(l.variantId)!.product;
    return { key: l.variantId, qty: l.qty, size: effectiveWrapSize(p.wrapSize, p.category.defaultWrapSize) };
  });
  const wrapOptions: CartWrapOption[] = (await activeWrapTiers()).map((t) => {
    const q = quoteWrap(wrapLines, t.prices);
    const free = q.available ? wrapFree(freeRule, t.tier, subtotal, q) : dec(0);
    return {
      tier: t.tier,
      name: locale === "en" ? t.nameEn : t.nameAr,
      available: q.available,
      priceSdg: q.available ? q.totalSdg.minus(free).toFixed(0) : "0",
      freeSdg: free.toFixed(0),
      parts: q.available
        ? q.lines.map((l) => ({
            name: nameOf.get(l.key) ?? "",
            qty: l.qty.toNumber(),
            priceSdg: l.lineTotalSdg.toFixed(0),
          }))
        : [],
      skipped: q.skipped.map((k) => nameOf.get(k) ?? ""),
    };
  });
  const chosen = wrapOptions.find((o) => o.tier === wrapTier && o.available);
  const promoSaved = lines.reduce(
    (a, l) => (l.listPriceSdg ? a.plus(dec(l.listPriceSdg).minus(l.unitPriceSdg).mul(l.qty)) : a),
    dec(0),
  );
  return {
    lines,
    subtotalSdg: subtotal.toFixed(0),
    wrapOptions,
    wrap: chosen ? { tier: chosen.tier, name: chosen.name, priceSdg: chosen.priceSdg, freeSdg: chosen.freeSdg } : null,
    totalSdg: subtotal.plus(chosen?.priceSdg ?? 0).toFixed(0),
    allAvailable: lines.length > 0 && lines.every((l) => l.available),
    savingsSdg: promoSaved.plus(chosen?.freeSdg ?? 0).toFixed(0),
    freeWrap: freeRule
      ? {
          name: locale === "en" && freeRule.nameEn ? freeRule.nameEn : freeRule.name,
          minTotalSdg: dec(freeRule.minTotalSdg).toFixed(0),
          remainingSdg: freeWrapRemaining(freeRule, subtotal).toFixed(0),
          maxWrapSize: freeRule.maxWrapSize,
        }
      : null,
  };
}

export interface CreateOrderInput {
  /** معرّف يولّده المتصفح — إرسال الطلب مرتين لا ينشئ طلبين. */
  id: string;
  locale: string;
  customerName: string;
  phone: string;
  fulfillment: Fulfillment;
  address: string | null;
  /** رابط موقع التوصيل بعد normalizeLocation (D-163) — مطلوب للتوصيل */
  locationUrl: string | null;
  recipientName: string | null;
  recipientPhone: string | null;
  note: string | null;
  /** كل طلبات المتجر بتحويل بنكك مسبقاً (D-185) — لا دفع عند الاستلام. */
  payment: "BANKAK";
  /** التغليف (D-165): «عادي» أو «فاخر» أو بدون، وبطاقة الإهداء (الشكل، الرسالة، «من»). */
  wrapTier: WrapTier | null;
  cardMessage: string | null;
  cardDesignId: string | null;
  cardFrom: string | null;
  items: CartItemInput[];
  /** الإجمالي الذي رآه العميل — إن تغيّر السعر يُطلب منه التأكيد من جديد. */
  expectedTotalSdg: string;
}

export interface HoldResult {
  number: string;
  trackingToken: string;
  totalSdg: string;
  /** نهاية الحجز المؤقت — بعدها تعود الأصناف للبيع */
  holdUntil: Date | null;
}

const holdView = (o: {
  number: string;
  trackingToken: string;
  totalSdg: Prisma.Decimal;
  paymentDueAt: Date | null;
}) => ({
  number: o.number,
  trackingToken: o.trackingToken,
  totalSdg: dec(o.totalSdg.toString()).toFixed(0),
  holdUntil: o.paymentDueAt,
});

/**
 * «متابعة للدفع» في إتمام الطلب (D-187): ينشئ **حجزاً مؤقتاً** (HOLD) لساعة — السعر والأصناف محجوزة،
 * ورقم الطلب محجوز مرجعاً لملاحظة التحويل. يصير طلباً عند إرفاق الإشعار (`submitPaymentProof`).
 */
export async function createWebOrder(input: CreateOrderInput): Promise<HoldResult> {
  const phone = normalizePhone(input.phone, "SD");
  if (!phone) throw new OrderError("INVALID_PHONE");
  const recipientPhone = input.recipientPhone ? normalizePhone(input.recipientPhone, "SD") : null;
  // المستلم داخل السودان دائماً (D-188)
  if (input.recipientPhone && !recipientPhone?.startsWith("+249")) throw new OrderError("INVALID_RECIPIENT_PHONE");

  const existing = await prisma.order.findUnique({
    where: { id: input.id },
    select: {
      number: true,
      trackingToken: true,
      totalSdg: true,
      paymentDueAt: true,
      customer: { select: { phone: true } },
    },
  });
  if (existing) {
    if (existing.customer.phone !== phone) throw new OrderError("CONFLICT");
    return holdView(existing);
  }

  checkItems(input.items);
  const ids = input.items.map((i) => i.variantId);
  const variants = await prisma.productVariant.findMany({
    where: { ...webVisible, id: { in: ids } },
    include: { product: { select: { nameAr: true, ...wrapSizeSelect } }, stockLevel: { select: { avgCostUsd: true } } },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));
  const missing = input.items.filter((i) => !byId.has(i.variantId));
  if (missing.length) throw new OrderError("UNAVAILABLE");
  // العروض والتغليف المجاني الآن (D-212): السعر يُثبَّت في الطلب — طلب بنكك يبقى بسعره حتى لو انتهى العرض
  const [promos, freeRule] = await Promise.all([orderPromos(variants), activeFreeWrap()]);
  const unitOf = (id: string) => promos.get(id)?.unitPriceSdg.toFixed(0) ?? byId.get(id)?.priceSdg?.toString() ?? "0";

  const cardMessage = input.cardMessage?.trim() || null;
  if (cardMessage && cardMessage.length > CARD_MESSAGE_MAX) throw new OrderError("CARD_TOO_LONG");
  // البطاقة: «من» والشكل لا معنى لهما بلا رسالة
  const cardFrom = cardMessage ? input.cardFrom?.trim() || null : null;
  if (cardFrom && cardFrom.length > CARD_FROM_MAX) throw new OrderError("CARD_TOO_LONG");
  const cardDesign = cardMessage && input.cardDesignId ? await activeCardDesign(input.cardDesignId) : null;
  if (cardMessage && input.cardDesignId && !cardDesign) throw new OrderError("CARD_DESIGN_UNAVAILABLE");

  // التغليف يُحسب هنا من أحجام القطع وأسعار الآن — لا يُوثق بسعر المتصفح
  let wrap: { id: string; nameAr: string; tier: WrapTier; quote: Extract<WrapQuote, { available: true }> } | null =
    null;
  if (input.wrapTier) {
    const tier = (await activeWrapTiers()).find((t) => t.tier === input.wrapTier);
    const quote = tier
      ? quoteWrap(
          input.items.map((i) => {
            const p = byId.get(i.variantId)!.product;
            return { key: i.variantId, qty: i.qty, size: effectiveWrapSize(p.wrapSize, p.category.defaultWrapSize) };
          }),
          tier.prices,
        )
      : null;
    if (!tier || !quote?.available) throw new OrderError("WRAP_UNAVAILABLE");
    wrap = { id: tier.id, nameAr: tier.nameAr, tier: tier.tier, quote };
  }
  const wrapByKey = new Map(wrap?.quote.lines.map((l) => [l.key, l]) ?? []);

  const itemsSubtotal = input.items.reduce((a, i) => a.plus(dec(unitOf(i.variantId)).mul(i.qty)), dec(0));
  const wrapFreeSdg = wrap ? wrapFree(freeRule, wrap.tier, itemsSubtotal, wrap.quote) : dec(0);
  let totals;
  try {
    totals = orderTotals(
      input.items.map((i) => ({
        key: i.variantId,
        qty: i.qty,
        unitPriceSdg: unitOf(i.variantId),
      })),
      wrap ? wrap.quote.totalSdg.minus(wrapFreeSdg) : 0,
    );
  } catch (e) {
    if (e instanceof CoreError) throw new OrderError("INVALID_QTY");
    throw e;
  }
  if (!totals.totalSdg.eq(input.expectedTotalSdg)) {
    throw new OrderError("PRICE_CHANGED", { total: totals.totalSdg.toFixed(0) });
  }
  // كل طلب من المتجر بتحويل بنكك مسبقاً، توصيلاً أو استلاماً (D-185، قرار باسل ضد الطلبات الوهمية):
  // لا يُجهَّز شيء قبل وصول الإشعار، وغير المدفوع يُلغى تلقائياً بعد المهلة ويُحرَّر حجزه
  if (input.payment !== "BANKAK") throw new OrderError("DELIVERY_NEEDS_BANKAK");
  const paymentMethod = "BANKAK" as const;
  if (!(await bankakAccount())) throw new OrderError("BANKAK_UNAVAILABLE");

  const now = new Date();
  // حجز مؤقت مخفي (D-187): ساعة تثبّت السعر والأصناف حتى يُرفق الإشعار — لا يظهر للمحل ولا يرنّ
  const status: OrderStatus = "HOLD";
  const paymentDueAt = new Date(now.getTime() + HOLD_MINUTES * 60_000);
  try {
    const created = await prisma.$transaction(async (tx) => {
      // قفل أرصدة الأصناف بترتيب ثابت ثم حساب المحجوز: طلبان متزامنان على آخر قطعة لا ينجحان معاً
      const sorted = [...ids].sort();
      const levels = await tx.$queryRaw<{ variantId: string; qty: Prisma.Decimal }[]>`
        SELECT "variantId", "qty" FROM "StockLevel" WHERE "variantId" IN (${Prisma.join(sorted)})
         ORDER BY "variantId" FOR UPDATE`;
      const reserved = await reservedByVariant(tx, ids);
      const unavailable = input.items.filter((i) => {
        const stock = dec(levels.find((l) => l.variantId === i.variantId)?.qty.toString() ?? "0");
        return stock.minus(reserved.get(i.variantId) ?? 0).lt(i.qty);
      });
      if (unavailable.length) {
        throw new OrderError("UNAVAILABLE", {
          items: unavailable.map((i) => byId.get(i.variantId)?.product.nameAr ?? "").join("، "),
        });
      }

      // الاسم المسجّل لا يُستبدل من المتجر (D-116): يُملأ إن كان فارغاً فقط، والطلب يحفظ الاسم المكتوب
      const found = await tx.customer.findUnique({ where: { phone }, select: { id: true, name: true } });
      const name = resolveCustomerName({
        existing: found?.name ?? null,
        incoming: input.customerName,
        confirmRename: false,
      });
      const customer = found
        ? name.update
          ? await tx.customer.update({ where: { id: found.id }, data: { name: name.update } })
          : found
        : await tx.customer.upsert({ where: { phone }, create: { phone, name: name.update }, update: {} });
      const number = await nextDocumentNumber(tx, "GHS", now, 6);
      const trackingToken = randomBytes(18).toString("base64url");
      await tx.order.create({
        data: {
          id: input.id,
          number,
          trackingToken,
          channel: "WEB",
          status,
          paymentDueAt,
          locale: input.locale === "en" ? "en" : "ar",
          customerId: customer.id,
          customerName: input.customerName,
          fulfillment: input.fulfillment,
          // المدينة أُلغيت من المتجر (D-188): الموقع على الخريطة يكفي — الطلبات القديمة تبقى بمدنها
          city: null,
          address: input.fulfillment === "DELIVERY" ? input.address : null,
          locationUrl: input.fulfillment === "DELIVERY" ? input.locationUrl : null,
          recipientName: input.recipientName,
          recipientPhone,
          note: input.note,
          paymentMethod,
          subtotalSdg: totals.subtotalSdg.toFixed(2),
          totalSdg: totals.totalSdg.toFixed(2),
          wrapStyleId: wrap?.id ?? null,
          wrapName: wrap?.nameAr ?? null,
          wrapPriceSdg: wrap ? totals.wrapPriceSdg.toFixed(2) : null,
          wrapFreeSdg: wrapFreeSdg.gt(0) ? wrapFreeSdg.toFixed(2) : null,
          wrapPromotionId: wrapFreeSdg.gt(0) ? (freeRule?.id ?? null) : null,
          cardMessage,
          cardDesignId: cardDesign?.id ?? null,
          cardFrom,
          createdAt: now,
          lines: {
            create: totals.lines.map((l, i) => {
              const v = byId.get(l.key);
              return {
                variantId: l.key,
                label: [v?.product.nameAr, v ? variantLabel(v) : ""].filter(Boolean).join(" · "),
                qty: l.qty.toFixed(),
                unitPriceSdg: l.unitPriceSdg.toFixed(2),
                lineTotalSdg: l.lineTotalSdg.toFixed(2),
                sortOrder: i,
                wrapSize: wrapByKey.get(l.key)?.size ?? null,
                wrapUnitPriceSdg: wrapByKey.get(l.key)?.unitPriceSdg.toFixed(2) ?? null,
                ...(promos.get(l.key)
                  ? {
                      promotionId: promos.get(l.key)?.id,
                      promoPercent: promos.get(l.key)?.percent.toFixed(2),
                      listPriceSdg: promos.get(l.key)?.listPriceSdg.toFixed(2),
                    }
                  : {}),
              };
            }),
          },
          history: { create: { fromStatus: null, toStatus: status, createdAt: now } },
        },
      });
      // لا تنبيه هنا: الحجز المؤقت ليس طلباً — التنبيه عند إرفاق الإشعار (D-187)
      return { number, trackingToken, totalSdg: totals.totalSdg.toFixed(0), holdUntil: paymentDueAt };
    });
    return created;
  } catch (e) {
    // نفس الطلب أُرسل مرتين في نفس اللحظة: الأول نجح
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const saved = await prisma.order.findUnique({ where: { id: input.id } });
      if (saved) return holdView(saved);
    }
    throw e;
  }
}

export interface TransitionOptions {
  reason?: string | null;
  courierRef?: string | null;
  /** استلام من المحل: نقداً (درج الوردية) أو بنكك. */
  channel?: "CASH" | "BANKAK" | null;
  /** رقم عملية بنكك (استلام في المحل) أو مرجع رد المبلغ عند إلغاء طلب مدفوع. */
  reference?: string | null;
  /** مراجعة إشعار بنكك: الإشعار الذي رأته المديرة (قبول ← مؤكد، رفض ← بانتظار الدفع). */
  proofId?: string | null;
  /** إشعار جديد من العميل (صفحة المتابعة). */
  proof?: { imageKey: string; reference: string } | null;
  /** «تحويل إلى طلب» من الإدارة لحجز مؤقت انتهت مدته (D-187) — بعد فحص المخزون */
  allowExpired?: boolean;
}

/** سبب الإلغاء التلقائي — صفحة العميل تعرضه بلغته. */
export const UNPAID_CANCEL_REASON = "لم يُدفع خلال المهلة";

interface TransitionContext {
  rate: string | null;
  shopWallets: { cash: string; bankak: string } | null;
}

async function transitionContext(to: OrderStatus, needsBankak: boolean): Promise<TransitionContext> {
  const rate = to === "DELIVERED" ? await currentSellingRate() : null;
  if (to === "DELIVERED" && !rate) throw new OrderActionError("لا يوجد سعر للجنيه اليوم — اطلبي من المديرة إدخاله.");
  return {
    rate,
    shopWallets: to === "DELIVERED" || needsBankak ? await posWallets() : null,
  };
}

/**
 * الانتقال الوحيد لحالة الطلب (D-60). يتحقق من الجدول، ويخصم المخزون عند التجهيز، ويعيده عند
 * الإلغاء بعد التجهيز، ويسجّل المقبوض عند التسليم أو قبول إشعار بنكك (D-90)، ويرد المدفوع عند
 * الإلغاء، ويكتب السجل — كله في معاملة واحدة. actorId فارغ = العميل أو النظام (الإلغاء التلقائي).
 */
export async function transitionOrder(
  orderId: string,
  to: OrderStatus,
  actorId: string | null,
  opts: TransitionOptions = {},
): Promise<void> {
  const ctx = await transitionContext(to, to === "CONFIRMED" && !!opts.proofId);
  const heldBefore =
    (await prisma.order.findUnique({ where: { id: orderId }, select: { status: true } }))?.status === "HOLD";
  await prisma.$transaction(async (tx) => {
    await applyTransition(tx, orderId, to, actorId, opts, ctx);
    // حجز مؤقت صار طلباً (D-187) ← تنبيه «طلب جديد» واحد (الإشعار مرفق) بدل تنبيه الإشعار
    if (to === "PAYMENT_REVIEW" && opts.proof && heldBefore) {
      const o = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: {
          id: true,
          number: true,
          customerName: true,
          totalSdg: true,
          fulfillment: true,
          city: true,
          recipientName: true,
          _count: { select: { lines: true } },
        },
      });
      await notifyNewOrder(tx, {
        id: o.id,
        number: o.number,
        customerName: o.customerName,
        itemCount: o._count.lines,
        totalSdg: o.totalSdg,
        cityLabel: o.fulfillment === "DELIVERY" && o.city ? CITY_LABELS[o.city] : null,
        gift: !!o.recipientName,
        bankak: true,
        proofAttached: true,
      });
    } else if (to === "PAYMENT_REVIEW" && opts.proof) {
      const [order, proof] = await Promise.all([
        tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { id: true, number: true, totalSdg: true } }),
        tx.paymentProof.findFirstOrThrow({ where: { orderId }, orderBy: { createdAt: "desc" }, select: { id: true } }),
      ]);
      await notifyPaymentProof(tx, order, proof.id);
    }
  });
  if (to === "PAYMENT_REVIEW" && opts.proof) kickPushDelivery();
}

/** خصم كمية من المخزون (FEFO) بحركة مربوطة بالطلب — بلا رصيد سالب. يعيد تكلفة الوحدة والإجمالي. */
async function deductStock(
  tx: Prisma.TransactionClient,
  p: {
    variantId: string;
    qty: Decimal;
    kind: "SALE" | "CONSUMPTION";
    label: string;
    order: { id: string; number: string };
    actorId: string | null;
  },
): Promise<{ unitCost: Decimal; exact: Decimal }> {
  const [level] = await tx.$queryRaw<{ qty: Prisma.Decimal; avgCostUsd: Prisma.Decimal }[]>`
    SELECT "qty", "avgCostUsd" FROM "StockLevel" WHERE "variantId" = ${p.variantId} FOR UPDATE`;
  const stockQty = dec(level?.qty.toString() ?? "0");
  if (stockQty.lt(p.qty)) throw new OrderActionError(`الرصيد لا يكفي: ${p.label} — راجعي المخزون قبل التجهيز.`);
  const unitCost = dec(level?.avgCostUsd.toString() ?? "0");
  const batches = await tx.$queryRaw<
    { id: string; qtyRemaining: Prisma.Decimal; expiresAt: Date | null; receivedAt: Date }[]
  >`SELECT "id", "qtyRemaining", "expiresAt", "receivedAt" FROM "StockBatch"
    WHERE "variantId" = ${p.variantId} AND "qtyRemaining" > 0 FOR UPDATE`;
  const { takes } = consumeBatches(
    batches.map((b) => ({
      id: b.id,
      qtyRemaining: b.qtyRemaining.toString(),
      expiresAt: b.expiresAt ? b.expiresAt.toISOString().slice(0, 10) : null,
      receivedAt: b.receivedAt,
    })),
    p.qty,
  );
  for (const t of takes) {
    await tx.stockBatch.update({ where: { id: t.batchId }, data: { qtyRemaining: { decrement: t.qty.toFixed() } } });
  }
  const qtyAfter = stockQty.minus(p.qty);
  await tx.stockLevel.update({ where: { variantId: p.variantId }, data: { qty: qtyAfter.toFixed() } });
  const exact = p.qty.mul(unitCost);
  await tx.stockMovement.create({
    data: {
      variantId: p.variantId,
      batchId: takes.length === 1 ? takes[0]?.batchId : null,
      kind: p.kind,
      qty: p.qty.neg().toFixed(),
      unitCostUsd: unitCost.toFixed(6),
      valueUsd: roundMoney(exact).neg().toFixed(2),
      qtyAfter: qtyAfter.toFixed(),
      avgCostAfterUsd: unitCost.toFixed(6),
      orderId: p.order.id,
      note: p.order.number,
      createdById: p.actorId,
    },
  });
  return { unitCost, exact };
}

/** إعادة كمية للمخزون بتكلفتها (إلغاء بعد التجهيز) وإعادة حساب المتوسط المرجّح. */
async function restock(
  tx: Prisma.TransactionClient,
  p: {
    variantId: string;
    qty: Decimal;
    unitCost: Decimal;
    order: { id: string; number: string };
    actorId: string | null;
  },
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO "StockLevel" ("variantId", "qty", "avgCostUsd", "updatedAt")
    VALUES (${p.variantId}, 0, 0, now()) ON CONFLICT ("variantId") DO NOTHING`;
  const [level] = await tx.$queryRaw<{ qty: Prisma.Decimal; avgCostUsd: Prisma.Decimal }[]>`
    SELECT "qty", "avgCostUsd" FROM "StockLevel" WHERE "variantId" = ${p.variantId} FOR UPDATE`;
  const oldQty = level?.qty.toString() ?? "0";
  const avgAfter = weightedAverageCost({
    oldQty,
    oldAvgUsd: level?.avgCostUsd.toString() ?? "0",
    inQty: p.qty,
    inUnitUsd: p.unitCost,
  });
  const qtyAfter = dec(oldQty).plus(p.qty);
  await tx.stockLevel.update({
    where: { variantId: p.variantId },
    data: { qty: qtyAfter.toFixed(), avgCostUsd: avgAfter.toFixed(6) },
  });
  const [batch] = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "StockBatch" WHERE "variantId" = ${p.variantId}
    ORDER BY "receivedAt" DESC LIMIT 1 FOR UPDATE`;
  if (batch) {
    await tx.stockBatch.update({ where: { id: batch.id }, data: { qtyRemaining: { increment: p.qty.toFixed() } } });
  }
  await tx.stockMovement.create({
    data: {
      variantId: p.variantId,
      batchId: batch?.id ?? null,
      kind: "RETURN",
      qty: p.qty.toFixed(),
      unitCostUsd: p.unitCost.toFixed(6),
      valueUsd: roundMoney(p.qty.mul(p.unitCost)).toFixed(2),
      qtyAfter: qtyAfter.toFixed(),
      avgCostAfterUsd: avgAfter.toFixed(6),
      orderId: p.order.id,
      note: `${p.order.number} — إلغاء`,
      createdById: p.actorId,
    },
  });
}

async function applyTransition(
  tx: Prisma.TransactionClient,
  orderId: string,
  to: OrderStatus,
  actorId: string | null,
  opts: TransitionOptions,
  ctx: TransitionContext,
): Promise<void> {
  const { rate, shopWallets } = ctx;
  const reason = opts.reason?.trim() || null;
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: {
      lines: { orderBy: { sortOrder: "asc" } },
      payments: true,
      paymentProofs: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!order) throw new OrderActionError("الطلب غير موجود.");
  const from = order.status as OrderStatus;
  try {
    assertTransition(from, to, {
      fulfillment: order.fulfillment,
      payment: order.paymentMethod,
    });
  } catch {
    throw new OrderActionError("لا يمكن نقل الطلب لهذه الحالة الآن — حدّثي الصفحة.");
  }
  if (to === "CANCELLED" && !reason) throw new OrderActionError("اكتبي سبب الإلغاء.");
  if (from === "OUT_FOR_DELIVERY" && to === "READY" && !reason) {
    throw new OrderActionError("اكتبي سبب تعذّر التسليم.");
  }
  const now = new Date();
  const data: Prisma.OrderUpdateInput = { status: to };

  if (to === "PAYMENT_REVIEW") {
    // إشعار العميل: داخل المهلة فقط؛ بعدها يُلغى الطلب ويُفك الحجز
    if (!opts.proof) throw new OrderActionError("الإشعار يرفعه العميل من صفحة المتابعة.");
    if (order.paymentDueAt && order.paymentDueAt <= now && !opts.allowExpired) {
      throw new OrderError(from === "HOLD" ? "HOLD_EXPIRED" : "PAYMENT_CLOSED");
    }
    // الحجز المؤقت صار طلباً (D-187): مهلة رفع إشعار جديد إن رُفض هذا تبدأ من الآن
    if (from === "HOLD") data.paymentDueAt = paymentDueAfterRejection(null, now);
    await tx.paymentProof.create({
      data: { orderId: order.id, imageKey: opts.proof.imageKey, reference: opts.proof.reference, createdAt: now },
    });
  }

  if (from === "PAYMENT_REVIEW") {
    const proof = order.paymentProofs[0];
    if (to !== "CANCELLED" && (!proof || proof.id !== opts.proofId || proof.reviewedAt)) {
      throw new OrderActionError("وصل إشعار أحدث أو رُوجع هذا الإشعار — حدّثي الصفحة.");
    }
    if (to === "AWAITING_PAYMENT" && !reason) throw new OrderActionError("اكتبي سبب رفض الإشعار ليراه العميل.");
    if (proof && !proof.reviewedAt) {
      await tx.paymentProof.update({
        where: { id: proof.id },
        data: { reviewedAt: now, reviewedById: actorId, accepted: to === "CONFIRMED", reviewNote: reason },
      });
    }
    if (to === "AWAITING_PAYMENT") data.paymentDueAt = paymentDueAfterRejection(order.paymentDueAt, now);
    if (to === "CONFIRMED" && proof) {
      // المبلغ في حساب بنكك بعد المطابقة مع كشف الحساب
      if (!shopWallets) throw new Error("wallets");
      await tx.orderPayment.create({
        data: {
          orderId: order.id,
          method: "BANKAK",
          channel: "BANKAK",
          amountSdg: order.totalSdg.toFixed(2),
          walletId: shopWallets.bankak,
          reference: proof.reference,
          receivedById: actorId,
          receivedAt: now,
        },
      });
    }
  }

  if (to === "PREPARING" && from === "CONFIRMED") {
    // خصم المخزون فعلياً — نفس منطق نقطة البيع (الأقدم صلاحية أولاً، بمتوسط التكلفة)
    const costs: Decimal[] = [];
    const lines = [...order.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
    for (const line of lines) {
      const { unitCost, exact } = await deductStock(tx, {
        variantId: line.variantId,
        qty: dec(line.qty.toString()),
        kind: "SALE",
        label: line.label,
        order,
        actorId,
      });
      costs.push(exact);
      await tx.orderLine.update({ where: { id: line.id }, data: { unitCostUsd: unitCost.toFixed(6) } });
    }
    // مواد التغليف وقت التجهيز: لكل قطعة مغلّفة وصفة حجمها × الكمية (D-165)؛ والطلبات القديمة
    // (قبل D-165، بلا حجم على السطور) بوصفة النمط لكل هدية كما كانت (D-91)
    const wrapCosts: Decimal[] = [];
    if (order.wrapStyleId) {
      const wrapped = order.lines.flatMap((l) =>
        l.wrapSize && l.wrapSize !== "NONE" ? [{ size: l.wrapSize as WrappableSize, qty: l.qty.toString() }] : [],
      );
      const materials = await tx.wrapStyleMaterial.findMany({
        where: { wrapStyleId: order.wrapStyleId, size: wrapped.length ? { not: null } : null },
        include: { variant: { include: { product: { select: { nameAr: true } } } } },
      });
      const names = new Map(materials.map((m) => [m.variantId, m.variant.product.nameAr]));
      const needs = wrapped.length
        ? wrapMaterialNeeds(
            wrapped,
            materials.map((m) => ({ size: m.size as WrappableSize, variantId: m.variantId, qty: m.qty.toString() })),
          )
        : new Map(materials.map((m) => [m.variantId, dec(m.qty.toString())]));
      for (const [variantId, qty] of [...needs].sort(([a], [b]) => a.localeCompare(b))) {
        const { exact } = await deductStock(tx, {
          variantId,
          qty,
          kind: "CONSUMPTION",
          label: `مادة تغليف: ${names.get(variantId) ?? ""}`,
          order,
          actorId,
        });
        wrapCosts.push(exact);
      }
      data.wrapCostUsd = roundMoney(sum(wrapCosts)).toFixed(2);
    }
    data.cogsUsd = roundMoney(sum([...costs, ...wrapCosts])).toFixed(2);
    data.preparedAt = now;
  }

  // طلب قديم في حالة «بانتظار موافقة الصورة» الملغاة (D-99): يُفرَّغ موعدها عند خروجه منها
  if (from === "AWAITING_PHOTO_APPROVAL") data.photoDueAt = null;

  if (to === "CANCELLED") {
    data.cancelledAt = now;
    data.cancelReason = reason;
    // طلب مدفوع مسبقاً (بنكك): الإلغاء يسجّل رد المبلغ من نفس المحفظة
    const paidByWallet = new Map<string, Decimal>();
    for (const p of order.payments) {
      paidByWallet.set(p.walletId, (paidByWallet.get(p.walletId) ?? dec(0)).plus(p.amountSdg.toString()));
    }
    for (const [walletId, paid] of paidByWallet) {
      if (!paid.gt(0)) continue;
      if (!actorId) throw new OrderActionError("طلب مدفوع — يلغيه المدير مع رد المبلغ.");
      await tx.orderPayment.create({
        data: {
          orderId: order.id,
          method: order.paymentMethod,
          channel: "BANKAK",
          amountSdg: paid.neg().toFixed(2),
          walletId,
          reference: opts.reference?.trim() || null,
          receivedById: actorId,
          receivedAt: now,
        },
      });
    }
    if (isStockOut(from)) {
      // خرج المخزون عند التجهيز ← يعود بتكلفته (الأصناف ومواد التغليف) ويُعاد حساب المتوسط المرجّح
      for (const line of order.lines) {
        await restock(tx, {
          variantId: line.variantId,
          qty: dec(line.qty.toString()),
          unitCost: dec(line.unitCostUsd?.toString() ?? "0"),
          order,
          actorId,
        });
      }
      const consumed = await tx.stockMovement.findMany({
        where: { orderId: order.id, kind: "CONSUMPTION" },
        orderBy: { variantId: "asc" },
      });
      for (const m of consumed) {
        await restock(tx, {
          variantId: m.variantId,
          qty: dec(m.qty.toString()).neg(),
          unitCost: dec(m.unitCostUsd?.toString() ?? "0"),
          order,
          actorId,
        });
      }
    }
  }

  if (to === "OUT_FOR_DELIVERY") data.courierRef = opts.courierRef?.trim() || null;

  if (to === "DELIVERED" && rate) {
    const total = dec(order.totalSdg.toString());
    data.deliveredAt = now;
    data.sdgPerUsd = rate;
    data.revenueUsd = roundMoney(total.div(rate)).toFixed(2);
    if (order.paymentMethod === "COD") {
      // أُلغي الدفع عند الاستلام مع المندوب (D-143): لا تُقبل طلبات جديدة به
      throw new OrderActionError("طلب قديم بالدفع عند الاستلام — لم يعد مدعوماً. سجّلي المبلغ يدوياً من المال.");
    } else if (order.paymentMethod === "IN_SHOP") {
      if (!opts.channel) throw new OrderActionError("اختاري طريقة الدفع: نقداً أو بنكك.");
      let shiftId: string | null = null;
      if (opts.channel === "CASH") {
        // النقد يدخل الخزنة: على الوردية المفتوحة أياً كانت صاحبتها (D-143)
        const [shift] = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "Shift" WHERE "closedAt" IS NULL ORDER BY "openedAt" ASC LIMIT 1 FOR UPDATE`;
        if (!shift) throw new OrderActionError("افتحي الوردية أولاً — النقد يدخل الخزنة.");
        shiftId = shift.id;
      }
      if (!shopWallets) throw new Error("wallets");
      await tx.orderPayment.create({
        data: {
          orderId: order.id,
          method: "IN_SHOP",
          channel: opts.channel,
          amountSdg: total.toFixed(2),
          walletId: opts.channel === "CASH" ? shopWallets.cash : shopWallets.bankak,
          shiftId,
          reference: opts.channel === "BANKAK" ? opts.reference?.trim() || null : null,
          receivedById: actorId,
          receivedAt: now,
        },
      });
    }
  }

  await tx.order.update({ where: { id: order.id }, data });
  await tx.orderStatusHistory.create({
    data: { orderId: order.id, fromStatus: from, toStatus: to, actorId, reason, createdAt: now },
  });
}

/**
 * إشعار بنكك من صفحة المتابعة (D-90): صورة التحويل وحدها (رقم العملية أُلغي — D-188). يُقبل داخل المهلة فقط والطلب
 * «بانتظار الدفع»؛ بعد رفض إشعار سابق يمكن الإرسال من جديد.
 */
export async function submitPaymentProof(token: string, file: File): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { trackingToken: token },
    select: { id: true, status: true, paymentMethod: true, paymentDueAt: true },
  });
  if (!order || order.paymentMethod !== "BANKAK" || (order.status !== "AWAITING_PAYMENT" && order.status !== "HOLD")) {
    throw new OrderError("PAYMENT_CLOSED");
  }
  if (order.paymentDueAt && order.paymentDueAt <= new Date()) {
    // الحجز المؤقت المنتهي يبقى مخفياً (D-187)؛ طلب بنكك القديم يُلغى
    if (order.status === "HOLD") throw new OrderError("HOLD_EXPIRED");
    await expireUnpaidOrders();
    throw new OrderError("PAYMENT_CLOSED");
  }
  let imageKey: string;
  try {
    imageKey = await savePrivateImage(file, "payments");
  } catch (e) {
    if (e instanceof PrivateImageError) {
      throw new OrderError(e.code === "TOO_LARGE" ? "IMAGE_TOO_LARGE" : "IMAGE_UNREADABLE");
    }
    throw e;
  }
  try {
    // المطابقة مع كشف بنكك برقم الطلب في ملاحظة التحويل — المرجع فارغ (D-188)
    await transitionOrder(order.id, "PAYMENT_REVIEW", null, { proof: { imageKey, reference: "" } });
  } catch (e) {
    // سُبق بإلغاء أو بإشعار آخر في نفس اللحظة
    if (e instanceof OrderActionError) throw new OrderError("PAYMENT_CLOSED");
    throw e;
  }
}

/**
 * «تحويل إلى طلب» من الإدارة (D-187): عميل حوّل وأرسل الإشعار على واتساب بعد انتهاء الحجز المؤقت.
 * الموظفة ترفع صورة الإشعار؛ إن انتهى الحجز يُفحص المتاح أولاً، والنقص يحتاج تأكيداً صريحاً.
 */
export async function convertHold(
  orderId: string,
  file: File,
  actorId: string,
  force = false,
): Promise<{ ok: true } | { ok: false; short: string[] }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      status: true,
      paymentDueAt: true,
      lines: { select: { variantId: true, qty: true, label: true } },
    },
  });
  if (!order || order.status !== "HOLD") throw new OrderActionError("لم يعد محاولة غير مكتملة — حدّثي الصفحة.");
  const expired = !order.paymentDueAt || order.paymentDueAt <= new Date();
  if (expired && !force) {
    const avail = await availableQtyByVariant(order.lines.map((l) => l.variantId));
    const short = order.lines
      .filter((l) => (avail.get(l.variantId) ?? dec(0)).lt(l.qty.toString()))
      .map((l) => l.label);
    if (short.length) return { ok: false, short };
  }
  let imageKey: string;
  try {
    imageKey = await savePrivateImage(file, "payments");
  } catch (e) {
    if (e instanceof PrivateImageError) {
      throw new OrderActionError(e.code === "TOO_LARGE" ? "الصورة أكبر من المسموح." : "تعذّرت قراءة الصورة.");
    }
    throw e;
  }
  await transitionOrder(orderId, "PAYMENT_REVIEW", actorId, {
    proof: { imageKey, reference: "" },
    allowExpired: true,
  });
  return { ok: true };
}

/** حذف المحاولات غير المكتملة الأقدم من 30 يوماً (D-187) — مع أسطرها وسجلها. */
export async function purgeOldHolds(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - HOLD_PURGE_DAYS * 86_400_000);
  const old = await prisma.order.findMany({
    where: { status: "HOLD", createdAt: { lt: cutoff } },
    select: { id: true },
    take: 500,
  });
  if (!old.length) return 0;
  const ids = old.map((o) => o.id);
  const [, , deleted] = await prisma.$transaction([
    // كل حذف مشروط بأن الطلب ما زال «محاولة»: طلب أكمله عميله لحظة الحذف يبقى كاملاً بأسطره وسجله
    prisma.orderLine.deleteMany({ where: { orderId: { in: ids }, order: { status: "HOLD" } } }),
    prisma.orderStatusHistory.deleteMany({ where: { orderId: { in: ids }, order: { status: "HOLD" } } }),
    prisma.order.deleteMany({ where: { id: { in: ids }, status: "HOLD" } }),
  ]);
  return deleted.count;
}

/**
 * الإلغاء التلقائي لطلبات بنكك التي انتهت مهلتها دون إشعار (D-12): يُفك الحجز. يعمل كل بضع دقائق
 * (pg-boss، lib/jobs) وعند فتح لوحة الطلبات. الطلب «قيد المراجعة» لا يُلغى — ينتظر المديرة.
 */
export async function expireUnpaidOrders(now = new Date()): Promise<number> {
  const due = await prisma.order.findMany({
    where: { status: "AWAITING_PAYMENT", paymentDueAt: { lte: now } },
    select: { id: true },
    take: 200,
  });
  let n = 0;
  for (const o of due) {
    try {
      await transitionOrder(o.id, "CANCELLED", null, { reason: UNPAID_CANCEL_REASON });
      n++;
    } catch (e) {
      // وصل الإشعار في نفس اللحظة — لا شيء يُلغى
      if (!(e instanceof OrderActionError || e instanceof OrderError)) throw e;
    }
  }
  return n;
}

/**
 * «تتبّع طلبك» (D-93): رقم الطلب (كاملاً أو أرقامه الأخيرة) + هاتف الطلب ← رابط المتابعة. الهاتف شرط
 * دائماً، فلا يكفي تخمين الرقم؛ وحد المحاولات في الإجراء.
 */
export async function findOrderToken(numberInput: string, phoneInput: string): Promise<string | null> {
  const phone = normalizePhone(phoneInput, "SD");
  if (!phone) return null;
  const raw = numberInput.trim().toUpperCase().replace(/\s+/g, "");
  const digits = /^\d{1,6}$/.test(raw) ? raw.padStart(6, "0") : null;
  if (!digits && !/^GHS-\d{4}-\d{6}$/.test(raw)) return null;
  const order = await prisma.order.findFirst({
    where: {
      customer: { phone },
      ...(digits ? { number: { endsWith: `-${digits}` } } : { number: raw }),
    },
    orderBy: { createdAt: "desc" },
    select: { trackingToken: true },
  });
  return order?.trackingToken ?? null;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  HOLD: "محاولة غير مكتملة",
  NEW: "جديد",
  AWAITING_PAYMENT: "بانتظار الدفع",
  PAYMENT_REVIEW: "إشعار قيد المراجعة",
  CONFIRMED: "مؤكد",
  PREPARING: "قيد التجهيز",
  AWAITING_PHOTO_APPROVAL: "قيد التجهيز (قديم)",
  READY: "جاهز",
  OUT_FOR_DELIVERY: "مع شركة التوصيل",
  DELIVERED: "تم التسليم",
  CANCELLED: "ملغى",
};

/** لون شارة الحالة في اللوحة. */
export function statusVariant(s: OrderStatus): "default" | "success" | "warning" | "destructive" {
  if (s === "NEW") return "warning";
  if (s === "DELIVERED") return "success";
  if (s === "CANCELLED") return "destructive";
  return "default";
}

export const CITY_LABELS: Record<DeliveryCity, string> = { KHARTOUM: "الخرطوم", BAHRI: "بحري", OMDURMAN: "أم درمان" };

/** مجموعات لوحة الطلبات. */
export const ORDER_TABS = [
  { key: "new", label: "جديدة", statuses: ["NEW", "AWAITING_PAYMENT", "PAYMENT_REVIEW"] },
  { key: "confirmed", label: "مؤكدة", statuses: ["CONFIRMED"] },
  { key: "preparing", label: "قيد التجهيز", statuses: ["PREPARING", "AWAITING_PHOTO_APPROVAL"] },
  { key: "ready", label: "جاهزة", statuses: ["READY"] },
  { key: "delivery", label: "مع التوصيل", statuses: ["OUT_FOR_DELIVERY"] },
  { key: "delivered", label: "مسلّمة", statuses: ["DELIVERED"] },
  { key: "cancelled", label: "ملغاة", statuses: ["CANCELLED"] },
  // بلا رنين ولا رقم في «يحتاج إجراء» — للبحث عند الحاجة (D-187)
  { key: "incomplete", label: "محاولات غير مكتملة", statuses: ["HOLD"] },
] as const satisfies readonly { key: string; label: string; statuses: readonly OrderStatus[] }[];
export type OrderTab = (typeof ORDER_TABS)[number]["key"];

export async function orderTabCounts(): Promise<Record<OrderTab, number>> {
  const rows = await prisma.order.groupBy({ by: ["status"], _count: true });
  const count = (s: readonly string[]) => rows.filter((r) => s.includes(r.status)).reduce((n, r) => n + r._count, 0);
  return Object.fromEntries(ORDER_TABS.map((t) => [t.key, count(t.statuses)])) as Record<OrderTab, number>;
}

/** ما ينتظر إجراءً من المحل: طلبات جديدة، وإشعارات بنكك للمراجعة. */
export async function countNewOrders(): Promise<{ new: number; paymentReview: number }> {
  const [n, review] = await Promise.all([
    prisma.order.count({ where: { status: "NEW" } }),
    prisma.order.count({ where: { status: "PAYMENT_REVIEW" } }),
  ]);
  return { new: n, paymentReview: review };
}

/** شرط التبويب وترتيبه — مشترك بين القائمة والتنقل داخل صفحة الطلب (D-210). */
function tabQuery(tab: OrderTab, q: string) {
  const statuses = ORDER_TABS.find((t) => t.key === tab)?.statuses ?? [];
  // البحث في «محاولات غير مكتملة» برقم الهاتف أو المرجع (D-187)
  const term = q.trim();
  const digits = term.replace(/\D/g, "");
  const search: Prisma.OrderWhereInput | null = term
    ? {
        OR: [
          { number: { contains: term.toUpperCase() } },
          ...(digits.length >= 4 ? [{ customer: { phone: { contains: digits.slice(-9) } } }] : []),
          { customerName: { contains: term, mode: "insensitive" as const } },
        ],
      }
    : null;
  return {
    where: { status: { in: [...statuses] }, ...(search ?? {}) } satisfies Prisma.OrderWhereInput,
    orderBy: {
      createdAt: tab === "delivered" || tab === "cancelled" || tab === "incomplete" ? "desc" : "asc",
    } satisfies Prisma.OrderOrderByWithRelationInput,
  };
}

/** التبويب الذي فيه الطلب بحالته الحالية. */
export function tabForStatus(status: OrderStatus): OrderTab {
  return (ORDER_TABS.find((t) => (t.statuses as readonly OrderStatus[]).includes(status))?.key ?? "new") as OrderTab;
}

/** معرّفات طلبات التبويب بنفس ترتيب القائمة — «3 من 6» والسابق/التالي في صفحة الطلب (D-210). */
export async function orderTabIds(tab: OrderTab, take = 100, q = ""): Promise<string[]> {
  const rows = await prisma.order.findMany({ ...tabQuery(tab, q), take, select: { id: true } });
  return rows.map((r) => r.id);
}

export async function listOrders(tab: OrderTab, take = 100, q = "") {
  const rows = await prisma.order.findMany({
    ...tabQuery(tab, q),
    take,
    include: { customer: { select: { phone: true } }, _count: { select: { lines: true } } },
  });
  return rows.map((o) => ({
    id: o.id,
    number: o.number,
    status: o.status as OrderStatus,
    customerName: o.customerName,
    phone: o.customer.phone,
    fulfillment: o.fulfillment,
    city: o.city,
    totalSdg: o.totalSdg.toString(),
    lines: o._count.lines,
    paymentMethod: o.paymentMethod,
    paymentDueAt: o.paymentDueAt,
    wrapped: !!o.wrapStyleId,
    createdAt: o.createdAt,
  }));
}

/**
 * طلبات المتجر المسلّمة لصفحة «المبيعات» (المالك والمديرة): الإيراد بسعر يوم التسليم والتكلفة من
 * يوم التجهيز، مثل التقرير الشهري (D-89).
 */
export async function listDeliveredOrders(take = 100) {
  const rows = await prisma.order.findMany({
    where: { status: "DELIVERED" },
    orderBy: { deliveredAt: "desc" },
    take,
  });
  return rows.map((o) => ({
    id: o.id,
    number: o.number,
    customerName: o.customerName,
    fulfillment: o.fulfillment,
    paymentMethod: o.paymentMethod,
    deliveredAt: o.deliveredAt ?? o.updatedAt,
    totalSdg: o.totalSdg.toString(),
    profitUsd: dec(o.revenueUsd?.toString() ?? "0")
      .minus(o.cogsUsd?.toString() ?? "0")
      .toString(),
  }));
}

/** تفاصيل الطلب للوحة الموظفات (بلا تكلفة). */
export async function getOrderForStaff(id: string) {
  const o = await prisma.order.findUnique({
    where: { id },
    include: {
      customer: { select: { phone: true } },
      lines: { orderBy: { sortOrder: "asc" }, include: { variant: { select: { sku: true, barcode: true } } } },
      cardDesign: { select: { nameAr: true, imageKey: true, textColor: true } },
      history: { orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } } },
      payments: { orderBy: { receivedAt: "asc" }, include: { wallet: { select: { name: true } } } },
      paymentProofs: { orderBy: { createdAt: "desc" }, include: { reviewedBy: { select: { name: true } } } },
    },
  });
  if (!o) return null;
  return {
    id: o.id,
    number: o.number,
    status: o.status as OrderStatus,
    fulfillment: o.fulfillment,
    paymentMethod: o.paymentMethod,
    customerName: o.customerName,
    phone: o.customer.phone,
    city: o.city,
    address: o.address,
    locationUrl: o.locationUrl,
    recipientName: o.recipientName,
    recipientPhone: o.recipientPhone,
    note: o.note,
    courierRef: o.courierRef,
    totalSdg: o.totalSdg.toString(),
    createdAt: o.createdAt,
    cancelReason: o.cancelReason,
    paymentDueAt: o.paymentDueAt,
    wrapName: o.wrapName,
    wrapPriceSdg: o.wrapPriceSdg?.toString() ?? null,
    wrapFreeSdg: o.wrapFreeSdg?.toString() ?? null,
    subtotalSdg: o.subtotalSdg.toString(),
    cardMessage: o.cardMessage,
    cardFrom: o.cardFrom,
    /** شكل البطاقة (فارغ = قالب غصن). */
    cardDesign: o.cardDesign
      ? { name: o.cardDesign.nameAr, imageKey: o.cardDesign.imageKey, textColor: o.cardDesign.textColor }
      : null,
    proofs: o.paymentProofs.map((p) => ({
      id: p.id,
      reference: p.reference,
      at: p.createdAt,
      reviewedAt: p.reviewedAt,
      reviewer: p.reviewedBy?.name ?? null,
      accepted: p.accepted,
      note: p.reviewNote,
    })),
    lines: o.lines.map((l) => ({
      id: l.id,
      label: l.label,
      sku: l.variant.sku,
      qty: l.qty.toString(),
      unitPriceSdg: l.unitPriceSdg.toString(),
      lineTotalSdg: l.lineTotalSdg.toString(),
      /** حجم تغليف القطعة إن غُلّفت (D-165). */
      wrapSize: l.wrapSize,
    })),
    history: o.history.map((h) => ({
      id: h.id,
      from: h.fromStatus as OrderStatus | null,
      to: h.toStatus as OrderStatus,
      actor: h.actor?.name ?? null,
      reason: h.reason,
      at: h.createdAt,
    })),
    payments: o.payments.map((p) => ({
      id: p.id,
      method: p.method,
      channel: p.channel,
      amountSdg: p.amountSdg.toString(),
      wallet: p.wallet.name,
      reference: p.reference,
      at: p.receivedAt,
    })),
  };
}

/** صفحة متابعة العميل برابطها السرّي — ما يخصه فقط (بلا هاتف كامل ولا بيانات داخلية). */
export async function getOrderByToken(token: string, locale: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const o = await prisma.order.findUnique({
    where: { trackingToken: token },
    include: {
      lines: {
        orderBy: { sortOrder: "asc" },
        include: {
          variant: { include: { ...variantOptionInclude, product: { select: { nameAr: true, nameEn: true } } } },
        },
      },
      paymentProofs: { orderBy: { createdAt: "desc" }, take: 1 },
      wrapStyle: { select: { nameAr: true, nameEn: true } },
      // الحجز المؤقت مرحلة داخلية (D-187) — لا تظهر في سجل العميل
      history: {
        where: { toStatus: { not: "HOLD" } },
        orderBy: { createdAt: "asc" },
        select: { id: true, toStatus: true, createdAt: true },
      },
    },
  });
  if (!o) return null;
  const proof = o.paymentProofs[0];
  return {
    number: o.number,
    status: o.status as OrderStatus,
    fulfillment: o.fulfillment,
    paymentMethod: o.paymentMethod,
    customerName: o.customerName,
    city: o.city,
    address: o.address,
    locationUrl: o.locationUrl,
    recipientName: o.recipientName,
    totalSdg: o.totalSdg.toFixed(0),
    createdAt: o.createdAt,
    paymentDueAt: o.paymentDueAt,
    /** سبب رفض آخر إشعار (يكتبه المحل للعميل) — يظهر ما دام الطلب بانتظار الدفع. */
    proofRejection: o.status === "AWAITING_PAYMENT" && proof?.accepted === false ? (proof.reviewNote ?? "") : null,
    unpaidExpired: o.status === "CANCELLED" && o.cancelReason === UNPAID_CANCEL_REASON,
    wrap: o.wrapName
      ? {
          name: (locale === "en" ? o.wrapStyle?.nameEn : o.wrapStyle?.nameAr) ?? o.wrapName,
          priceSdg: o.wrapPriceSdg?.toFixed(0) ?? "0",
        }
      : null,
    cardMessage: o.cardMessage,
    cardFrom: o.cardFrom,
    /** الخط الزمني للعميل: كل مرحلة ووقتها (بلا أسباب ولا أسماء الموظفين). */
    timeline: o.history.map((h) => ({ id: h.id, status: h.toStatus as OrderStatus, at: h.createdAt })),
    lines: o.lines.map((l) => ({
      id: l.id,
      name: locale === "en" && l.variant.product.nameEn ? l.variant.product.nameEn : l.variant.product.nameAr,
      option: storeVariantLabel(locale, l.variant),
      qty: l.qty.toFixed(0),
      lineTotalSdg: l.lineTotalSdg.toFixed(0),
    })),
  };
}

export const BULK_MAX = 50;

export interface BulkResult {
  id: string;
  number: string;
  ok: boolean;
  error?: string;
}

/**
 * إجراء جماعي (D-124): نفس transitionOrder لكل طلب على حدة وبالترتيب — كل طلب في معاملته، فتعذّر واحد
 * (رصيد لا يكفي، تغيّرت حالته) لا يوقف البقية ولا يتراجع عنها. يُقبل الطلب فقط إن كان إجراؤه الجماعي
 * هو المطلوب (bulkTarget) — لا إلغاء ولا مراجعة ولا تسليم استلام من المحل.
 */
export async function bulkTransition(
  ids: string[],
  to: OrderStatus,
  actorId: string,
  opts: { courierRef?: string | null } = {},
): Promise<BulkResult[]> {
  const unique = [...new Set(ids)].slice(0, BULK_MAX);
  const orders = await prisma.order.findMany({
    where: { id: { in: unique } },
    select: { id: true, number: true, status: true, fulfillment: true, paymentMethod: true },
  });
  const byId = new Map(orders.map((o) => [o.id, o]));
  const results: BulkResult[] = [];
  for (const id of unique) {
    const o = byId.get(id);
    if (!o) {
      results.push({ id, number: "—", ok: false, error: "الطلب غير موجود." });
      continue;
    }
    const target = bulkTarget({
      status: o.status as OrderStatus,
      fulfillment: o.fulfillment,
      payment: o.paymentMethod,
    });
    if (target !== to) {
      results.push({ id, number: o.number, ok: false, error: "تغيّرت حالته أو لا يناسب هذا الإجراء — من صفحته." });
      continue;
    }
    try {
      await transitionOrder(id, to, actorId, { courierRef: to === "OUT_FOR_DELIVERY" ? opts.courierRef : null });
      results.push({ id, number: o.number, ok: true });
    } catch (e) {
      if (!(e instanceof OrderActionError)) console.error("bulkTransition", o.number, e);
      results.push({
        id,
        number: o.number,
        ok: false,
        error: e instanceof OrderActionError ? e.message : "تعذّر — افتحي الطلب وحاولي من صفحته.",
      });
    }
  }
  return results;
}
