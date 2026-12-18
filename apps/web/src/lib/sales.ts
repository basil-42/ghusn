import {
  CoreError,
  checkDiscount,
  computeSale,
  consumeBatches,
  maxDiscountPercentAboveCost,
  dec,
  normalizePhone,
  resolveCustomerName,
  roundMoney,
  searchTerms,
  applyExchangeCredit,
  settlePayments,
  sum,
  variantLabel,
  type Decimal,
  type DecimalInput,
  type PaymentMethod,
} from "@ghusn/core";
import { Prisma, prisma } from "@ghusn/db";
import { recordAudit } from "./audit";
import { nextDocumentNumber } from "./documents";
import { reservedByVariant } from "./orders";
import { SELLING_CURRENCY, getRateAt } from "./exchange-rates";
import { currentSellingRate } from "./pricing";
import { accessKeyOf, discountLimitFor } from "./auth/limits";
import { posWallets } from "./settings";
import { activePromotions, pricePromotions, type PricedPromotion } from "./promotions";

export class SaleError extends Error {}

const sellable = {
  deletedAt: null,
  isActive: true,
  product: { deletedAt: null, isActive: true, type: "STOCK" as const },
} satisfies Prisma.ProductVariantWhereInput;

/** صنف في نقطة البيع: الاسم والسعر والرصيد فقط (بلا تكلفة — يصل للموظفة). */
export interface PosItem {
  variantId: string;
  label: string;
  sku: string;
  barcode: string;
  unit: string;
  priceSdg: string | null;
  stockQty: string;
  /** عرض جارٍ (D-212): السعر بعده، ونهايته لجهاز دون اتصال. السعر الأصلي في priceSdg. */
  promo: { id: string; name: string; percent: string; priceSdg: string; endsAt: string } | null;
}

type VariantRow = Prisma.ProductVariantGetPayload<{ include: { product: true; stockLevel: true } }>;

/** أسعار العروض الجارية في المحل لهذه الأصناف (بتكلفتها وسعر الجنيه الحاليين). */
async function inStorePromos(variants: readonly VariantRow[], at: Date = new Date()) {
  const [promos, rate] = await Promise.all([activePromotions(at, "inStore"), currentSellingRate()]);
  return pricePromotions(variants.map(promoItemOf), promos, rate);
}

const promoItemOf = (v: VariantRow) => ({
  variantId: v.id,
  productId: v.productId,
  categoryId: v.product.categoryId,
  priceSdg: v.priceSdg ? dec(v.priceSdg.toString()).toFixed(0) : null,
  avgCostUsd: v.stockLevel?.avgCostUsd.toString() ?? "0",
});

function toItem(v: VariantRow, promos: Map<string, PricedPromotion>): PosItem {
  const promo = promos.get(v.id);
  return {
    promo: promo
      ? {
          id: promo.id,
          name: promo.name,
          percent: promo.percent.toFixed(),
          priceSdg: promo.unitPriceSdg.toFixed(0),
          endsAt: promo.endsAt.toISOString(),
        }
      : null,
    variantId: v.id,
    label: [v.product.nameAr, variantLabel(v)].filter(Boolean).join(" · "),
    sku: v.sku,
    barcode: v.barcode,
    unit: v.product.unit,
    priceSdg: v.priceSdg ? dec(v.priceSdg.toString()).toFixed(0) : null,
    stockQty: v.stockLevel?.qty.toString() ?? "0",
  };
}

/** الكتالوج كله لجهاز نقطة البيع (دون اتصال) — مع نص البحث الموحّد. */
export async function listPosCatalog(): Promise<(PosItem & { searchText: string })[]> {
  const variants = await prisma.productVariant.findMany({
    where: sellable,
    include: { product: true, stockLevel: true },
    orderBy: [{ product: { nameAr: "asc" } }, { sortOrder: "asc" }],
  });
  const promos = await inStorePromos(variants);
  return variants.map((v) => ({ ...toItem(v, promos), searchText: v.product.searchText }));
}

/** مسح الباركود أو SKU: تطابق تام أولاً، وإلا بحث بالاسم. */
export async function findPosItems(query: string): Promise<PosItem[]> {
  const code = query.trim();
  if (!code) return [];
  const exact = await prisma.productVariant.findMany({
    where: { ...sellable, OR: [{ barcode: code }, { sku: code.toUpperCase() }] },
    include: { product: true, stockLevel: true },
    take: 1,
  });
  if (exact.length) {
    const promos = await inStorePromos(exact);
    return exact.map((v) => toItem(v, promos));
  }
  const terms = searchTerms(code);
  if (terms.length === 0) return [];
  const variants = await prisma.productVariant.findMany({
    where: { ...sellable, product: { ...sellable.product, AND: terms.map((t) => ({ searchText: { contains: t } })) } },
    include: { product: true, stockLevel: true },
    orderBy: [{ product: { nameAr: "asc" } }, { sortOrder: "asc" }],
    take: 12,
  });
  const promos = await inStorePromos(variants);
  return variants.map((v) => toItem(v, promos));
}

export interface SaleInput {
  /** معرّف يولَّده الجهاز (D-61): إعادة الإرسال لا تكرر البيع. */
  id: string;
  lines: { variantId: string; qty: string; lineDiscountSdg: string; promotionId?: string | null }[];
  invoiceDiscountSdg: string;
  payments: { method: PaymentMethod; amountSdg: string; reference: string | null }[];
  cashTenderedSdg: string | null;
  customerPhone: string | null;
  customerName: string | null;
  /** الموظفة أكّدت استبدال الاسم المسجّل بالمكتوب (D-116)؛ بدونه يبقى المسجّل. */
  renameCustomer?: boolean;
  /** استبدال: مرتجع رصيده يُستخدم في هذه الفاتورة (D-81). */
  creditReturnId: string | null;
  /**
   * بيع تم دون اتصال ويُزامَن الآن (D-63، D-82): يُقبل دائماً (البضاعة خرجت) بسعره ووقته على
   * الجهاز، وما كان سيُمنع يُسجَّل ملاحظة مراجعة للمديرة بدل الرفض.
   */
  offline?: { createdAt: Date; localNumber: string; unitPrices: Record<string, string> } | null;
}

/**
 * البيع (D-80): الأسعار والإجماليات تُحسب على الخادم من قاعدة البيانات (لا يُوثق بأرقام الجهاز)،
 * والمخزون يُصرف من الدفعات (FEFO) بمتوسط التكلفة، والدفع المقسوم يدخل محفظتي النقد وبنكك —
 * كله في معاملة واحدة. قواعد ثابتة بلا موافقات (D-150): الخصم فوق حد دور البائعة (D-194)، أو السعر تحت التكلفة،
 * أو رصيد لا يكفي — كلها ممنوعة برسالة تشرح السبب والحل.
 */
export async function createSale(input: SaleInput, cashierId: string): Promise<{ id: string; number: string }> {
  const existing = await prisma.sale.findUnique({ where: { id: input.id }, select: { number: true, cashierId: true } });
  if (existing) {
    if (existing.cashierId !== cashierId) throw new SaleError("معرّف فاتورة مستخدم.");
    return { id: input.id, number: existing.number };
  }

  const offline = input.offline ?? null;
  if (offline && input.creditReturnId) throw new SaleError("الاستبدال يحتاج اتصالاً.");
  // دون اتصال: سعر الجنيه الساري وقت البيع على الجهاز
  const rate = offline ? await getRateAt(SELLING_CURRENCY, offline.createdAt) : await currentSellingRate();
  if (!rate) throw new SaleError("لا يوجد سعر للجنيه — اطلبي من المديرة إدخاله.");
  const review: string[] = [];
  const ids = input.lines.map((l) => l.variantId);
  if (new Set(ids).size !== ids.length) throw new SaleError("صنف مكرر في الفاتورة — اجمعي الكمية في سطر واحد.");
  const variants = await prisma.productVariant.findMany({
    // دون اتصال: قد يُؤرشف الصنف بعد البيع — البيع حدث فعلاً
    where: offline ? { id: { in: ids } } : { ...sellable, id: { in: ids } },
    include: { product: true, stockLevel: true },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));
  for (const l of input.lines) {
    const v = byId.get(l.variantId);
    if (!v) throw new SaleError("صنف غير موجود أو غير معروض للبيع.");
    if (!v.priceSdg && !offline) {
      throw new SaleError(`${v.product.nameAr}: لا سعر له بعد — اطلبي من المديرة اعتماد سعره.`);
    }
    if (v.product.unit === "PIECE" && !dec(l.qty).isInteger()) {
      throw new SaleError(`${v.product.nameAr}: الكمية بالحبة عدد صحيح.`);
    }
  }
  // العروض السارية لحظة البيع (D-212): الخادم يحسب سعر العرض بنفسه — أكبر نسبة، ولا تحت التكلفة
  const saleAt = offline?.createdAt ?? new Date();
  const applied = pricePromotions(variants.map(promoItemOf), await activePromotions(saleAt, "inStore"), rate);
  // سعر الوحدة: من القاعدة (بعد العرض)؛ ودون اتصال السعر الذي دفعه العميل (من نسخة الجهاز) مع تنبيه إن تغيّر
  const listPrice = (id: string) => dec(byId.get(id)?.priceSdg?.toString() ?? "0").toFixed(0);
  const unitPrice = (id: string): string => {
    const current = applied.get(id)?.unitPriceSdg.toFixed(0) ?? listPrice(id);
    if (!offline) return current;
    const used = offline.unitPrices[id];
    if (!used || !/^\d{1,12}$/.test(used)) throw new SaleError("سعر الصنف مفقود في فاتورة دون اتصال.");
    const note = `${byId.get(id)?.product.nameAr}: بيع بـ ${used} والسعر الحالي ${current}.`;
    if (used !== current && !review.includes(note)) review.push(note);
    return used;
  };
  // السطر بعرض: سعره سعر العرض (دون اتصال: دُفع سعر العرض فعلاً)
  const promoOf = (id: string) => {
    const a = applied.get(id);
    return a && unitPrice(id) === a.unitPriceSdg.toFixed(0) ? a : null;
  };
  for (const l of input.lines) {
    // الجهاز يحمل نسخة العروض (تتحدث كل 30 ثانية): عرض بدأ أو أُوقف للتو ← رسالة واضحة بدل فرق المبلغ
    if (!offline && l.promotionId !== undefined && (l.promotionId ?? null) !== (promoOf(l.variantId)?.id ?? null)) {
      throw new SaleError(
        `تغيّر العرض على «${byId.get(l.variantId)?.product.nameAr}» الآن — احذفي الصنف وأضيفيه من جديد.`,
      );
    }
    if (promoOf(l.variantId) && dec(l.lineDiscountSdg).gt(0) && !offline) {
      throw new SaleError(`«${byId.get(l.variantId)?.product.nameAr}» عليه عرض — لا خصم إضافي عليه.`);
    }
  }

  let totals;
  try {
    totals = computeSale(
      input.lines.map((l) => ({
        key: l.variantId,
        qty: l.qty,
        unitPriceSdg: unitPrice(l.variantId),
        // دون اتصال: خصم يدوي على سطر بعرض (جهاز قديم) يُقبل كما بيع ويُعامل كسطر عادي
        lineDiscountSdg: l.lineDiscountSdg,
        promo: !!promoOf(l.variantId) && !(offline && dec(l.lineDiscountSdg).gt(0)),
      })),
      input.invoiceDiscountSdg,
    );
  } catch (e) {
    if (e instanceof CoreError) throw new SaleError("الخصم أكبر من المبلغ أو الكمية غير صحيحة.");
    throw e;
  }

  // رصيد الاستبدال يُستهلك أولاً، والباقي يُدفع نقداً/بنكك، والفائض يُرد نقداً
  const credit = input.creditReturnId ? await availableCredit(prisma, input.creditReturnId) : null;
  const exchange = credit ? applyExchangeCredit(credit, totals.totalSdg) : null;

  let paid;
  try {
    paid = settlePayments({
      totalSdg: exchange ? exchange.dueSdg : totals.totalSdg,
      payments: input.payments,
      cashTenderedSdg: input.cashTenderedSdg,
    });
  } catch {
    throw new SaleError(
      `المدفوع يجب أن يساوي الإجمالي (${totals.totalSdg.toFixed(0)} ج.س)، والنقد المستلم لا يقل عن نصيب النقد.`,
    );
  }

  const customerPhone = input.customerPhone ? normalizePhone(input.customerPhone, "SD") : null;
  if (input.customerPhone && !customerPhone) throw new SaleError("رقم هاتف العميل غير صحيح.");

  // القواعد (D-150): خصم فوق الحد، تحت التكلفة، أو رصيد لا يكفي — ممنوعة
  // حد الخصم من دور البائعة (D-194)
  const maxDiscountPercent = await discountLimitFor(await accessKeyOf(cashierId));
  const avg = (id: string) => byId.get(id)?.stockLevel?.avgCostUsd.toString() ?? "0";
  // نسبة الخصم اليدوي من الأسطر بلا عرض (D-212)
  const discount = checkDiscount({
    subtotalSdg: totals.eligibleSubtotalSdg,
    discountSdg: totals.discountSdg,
    maxDiscountPercent,
    sdgPerUsd: rate,
    lines: totals.lines.map((l) => ({
      key: l.key,
      qty: input.lines.find((x) => x.variantId === l.key)?.qty ?? "0",
      netSdg: l.netSdg,
      avgCostUsd: avg(l.key),
    })),
  });
  const reasons: string[] = [];
  if (discount.overLimit) {
    reasons.push(
      `الخصم ${discount.discountRatio.mul(100).toFixed(1)}% — أقصى خصم ${maxDiscountPercent}%. عدّلي الخصم.`,
    );
  }
  for (const id of discount.belowCost) {
    // أقصى خصم للصنف بدل تكلفته — التكلفة لا تصل للموظفة
    const qty = input.lines.find((x) => x.variantId === id)?.qty ?? "0";
    const max = maxDiscountPercentAboveCost({
      grossSdg: dec(qty).mul(unitPrice(id)),
      qty,
      avgCostUsd: avg(id),
      sdgPerUsd: rate,
    });
    reasons.push(
      `«${byId.get(id)?.product.nameAr}»: هذا الخصم يجعل السعر تحت التكلفة — أقصى خصم لهذا الصنف ${max?.toFixed() ?? 0}%.`,
    );
  }
  // المتاح = الرصيد − المحجوز لطلبات المتجر التي لم يبدأ تجهيزها (D-88)
  const reserved = offline ? new Map<string, Decimal>() : await reservedByVariant(prisma, ids);
  const freeQty = (id: string, stock: DecimalInput) => dec(stock).minus(reserved.get(id) ?? 0);
  const short = input.lines.filter((l) =>
    freeQty(l.variantId, byId.get(l.variantId)?.stockLevel?.qty.toString() ?? "0").lt(l.qty),
  );
  for (const l of short) {
    const v = byId.get(l.variantId);
    const raw = freeQty(l.variantId, v?.stockLevel?.qty.toString() ?? "0");
    const free = raw.lt(0) ? dec(0) : raw;
    const held = reserved.get(l.variantId)?.gt(0);
    reasons.push(
      `لا يمكن البيع: «${v?.product.nameAr}» المتاح في النظام ${free.toFixed()}${held ? " (والباقي محجوز لطلبات المتجر)" : ""}. إن كان موجوداً على الرف سجّلي «تسوية زيادة» ليعتمدها المالك.`,
    );
  }
  if (offline) {
    // دون اتصال البيع حدث فعلاً: يُقبل وتُسجَّل ملاحظة للمراجعة (D-63)
    review.push(...reasons);
  } else if (reasons.length) {
    throw new SaleError(reasons.join(" "));
  }

  // الأسطر التي طُبِّق عليها عرض فعلاً (سطر بخصم يدوي دون اتصال يُعامل كسطر عادي)
  const promoLines = new Map(
    input.lines.flatMap((l) => {
      const a = promoOf(l.variantId);
      return a && !(offline && dec(l.lineDiscountSdg).gt(0)) ? [[l.variantId, a] as const] : [];
    }),
  );
  const wallets = await posWallets();
  const now = offline?.createdAt ?? new Date();

  try {
    const result = await prisma.$transaction(async (tx) => {
      // قفل الوردية: لا تُغلق أثناء بيع، ولا بيع على وردية مغلقة. وردية واحدة للخزنة (D-143): البيع على
      // الوردية المفتوحة أياً كانت صاحبتها، والبائعة تُحفظ في الفاتورة. دون اتصال: الوردية المفتوحة وقت البيع
      const [shift] = offline
        ? await tx.$queryRaw<{ id: string; closedAt: Date | null }[]>`
            SELECT "id", "closedAt" FROM "Shift" WHERE "openedAt" <= ${offline.createdAt}
              AND ("closedAt" IS NULL OR "closedAt" >= ${offline.createdAt})
            ORDER BY "openedAt" DESC LIMIT 1 FOR UPDATE`
        : await tx.$queryRaw<{ id: string; closedAt: Date | null }[]>`
            SELECT "id", "closedAt" FROM "Shift" WHERE "closedAt" IS NULL ORDER BY "openedAt" ASC LIMIT 1 FOR UPDATE`;
      if (!shift) throw new SaleError("افتحي الوردية أولاً.");
      if (shift.closedAt) review.push("أُغلقت الوردية قبل وصول هذه الفاتورة — راجعي مطابقة النقد.");

      if (input.creditReturnId && exchange && credit) {
        // قفل المرتجع: الرصيد لا يُستخدم مرتين
        await tx.$queryRaw`SELECT "id" FROM "SaleReturn" WHERE "id" = ${input.creditReturnId} FOR UPDATE`;
        const now = await availableCredit(tx, input.creditReturnId);
        if (!now.eq(credit)) throw new SaleError("رصيد الاستبدال تغيّر — حدّثي الصفحة.");
      }

      // العميل برقمه؛ الاسم المسجّل لا يُستبدل إلا بتأكيد الموظفة (D-116)
      let customerId: string | null = null;
      let customerName: string | null = null;
      let renamed: { before: string; after: string } | null = null;
      if (customerPhone) {
        const found = await tx.customer.findUnique({
          where: { phone: customerPhone },
          select: { id: true, name: true },
        });
        const name = resolveCustomerName({
          existing: found?.name ?? null,
          incoming: input.customerName,
          confirmRename: !!input.renameCustomer,
        });
        const customer = found
          ? name.update
            ? await tx.customer.update({ where: { id: found.id }, data: { name: name.update }, select: { id: true } })
            : found
          : await tx.customer.upsert({
              where: { phone: customerPhone },
              create: { phone: customerPhone, name: name.update },
              update: {},
              select: { id: true },
            });
        customerId = customer.id;
        customerName = name.snapshot;
        renamed = name.renamed;
      }

      const number = await nextDocumentNumber(tx, "INV", now, 6);
      const lineInput = new Map(input.lines.map((l) => [l.variantId, l]));
      const costs: Decimal[] = [];
      const saleLines: Prisma.SaleLineCreateManyInput[] = [];
      const movements: Prisma.StockMovementCreateManyInput[] = [];

      // ترتيب ثابت للأقفال يمنع الجمود مع الاستلام وغيره
      const ordered = [...totals.lines].sort((a, b) => a.key.localeCompare(b.key));
      for (const l of ordered) {
        const v = byId.get(l.key);
        const qty = dec(lineInput.get(l.key)?.qty ?? "0");
        if (!v) throw new Error("variant vanished");
        const [level] = await tx.$queryRaw<{ qty: Prisma.Decimal; avgCostUsd: Prisma.Decimal }[]>`
          SELECT "qty", "avgCostUsd" FROM "StockLevel" WHERE "variantId" = ${l.key} FOR UPDATE`;
        const stockQty = dec(level?.qty.toString() ?? "0");
        const unitCost = dec(level?.avgCostUsd.toString() ?? "0");
        // فحص الرصيد تحت القفل: ربما باعت وردية أخرى آخر قطعة للتو
        if (freeQty(l.key, stockQty).lt(qty)) {
          if (!offline) throw new SaleError(`لا يمكن البيع: «${v.product.nameAr}» نفد للتو — حدّثي الصفحة.`);
          const note = `الرصيد في النظام لا يكفي: ${v.product.nameAr}.`;
          if (!review.includes(note)) review.push(note);
        }

        const batches = await tx.$queryRaw<
          { id: string; qtyRemaining: Prisma.Decimal; expiresAt: Date | null; receivedAt: Date }[]
        >`SELECT "id", "qtyRemaining", "expiresAt", "receivedAt" FROM "StockBatch"
          WHERE "variantId" = ${l.key} AND "qtyRemaining" > 0 FOR UPDATE`;
        const { takes } = consumeBatches(
          batches.map((b) => ({
            id: b.id,
            qtyRemaining: b.qtyRemaining.toString(),
            expiresAt: b.expiresAt ? b.expiresAt.toISOString().slice(0, 10) : null,
            receivedAt: b.receivedAt,
          })),
          qty,
        );
        for (const t of takes) {
          await tx.stockBatch.update({
            where: { id: t.batchId },
            data: { qtyRemaining: { decrement: t.qty.toFixed() } },
          });
        }

        const qtyAfter = stockQty.minus(qty);
        if (level) {
          await tx.stockLevel.update({ where: { variantId: l.key }, data: { qty: qtyAfter.toFixed() } });
        } else {
          await tx.stockLevel.create({ data: { variantId: l.key, qty: qtyAfter.toFixed(), avgCostUsd: "0" } });
        }
        const costUsd = roundMoney(qty.mul(unitCost));
        costs.push(qty.mul(unitCost));
        saleLines.push({
          saleId: input.id,
          variantId: l.key,
          label: [v.product.nameAr, variantLabel(v)].filter(Boolean).join(" · "),
          qty: qty.toFixed(),
          unitPriceSdg: dec(unitPrice(l.key)).toFixed(2),
          lineDiscountSdg: l.lineDiscountSdg.toFixed(2),
          invoiceDiscountSdg: l.invoiceDiscountSdg.toFixed(2),
          netSdg: l.netSdg.toFixed(2),
          unitCostUsd: unitCost.toFixed(6),
          costUsd: costUsd.toFixed(2),
          sortOrder: input.lines.findIndex((x) => x.variantId === l.key),
          ...(promoLines.has(l.key)
            ? {
                promotionId: promoLines.get(l.key)?.id,
                promoPercent: promoLines.get(l.key)?.percent.toFixed(2),
                listPriceSdg: promoLines.get(l.key)?.listPriceSdg.toFixed(2),
              }
            : {}),
        });
        movements.push({
          variantId: l.key,
          batchId: takes.length === 1 ? takes[0]?.batchId : null,
          kind: "SALE",
          qty: qty.neg().toFixed(),
          unitCostUsd: unitCost.toFixed(6),
          valueUsd: costUsd.neg().toFixed(2),
          qtyAfter: qtyAfter.toFixed(),
          avgCostAfterUsd: unitCost.toFixed(6),
          saleId: input.id,
          override: stockQty.lt(qty),
          note: number,
          createdById: cashierId,
        });
      }

      await tx.sale.create({
        data: {
          id: input.id,
          number,
          shiftId: shift.id,
          cashierId,
          customerId,
          customerName,
          subtotalSdg: totals.subtotalSdg.toFixed(2),
          lineDiscountSdg: totals.lineDiscountSdg.toFixed(2),
          invoiceDiscountSdg: totals.invoiceDiscountSdg.toFixed(2),
          totalSdg: totals.totalSdg.toFixed(2),
          sdgPerUsd: rate,
          revenueUsd: roundMoney(totals.totalSdg.div(rate)).toFixed(2),
          cogsUsd: roundMoney(sum(costs)).toFixed(2),
          cashTenderedSdg: input.cashTenderedSdg ? dec(input.cashTenderedSdg).toFixed(2) : null,
          changeSdg: paid.changeSdg.toFixed(2),
          createdAt: now,
          ...(offline
            ? {
                offline: true,
                localNumber: offline.localNumber,
                syncedAt: new Date(),
                reviewNote: review.length ? review.join(" ") : null,
              }
            : {}),
        },
      });
      await tx.saleLine.createMany({ data: saleLines });
      await tx.stockMovement.createMany({ data: movements });
      await tx.salePayment.createMany({
        data: input.payments
          .filter((p) => dec(p.amountSdg).gt(0))
          .map((p) => ({
            saleId: input.id,
            method: p.method,
            amountSdg: dec(p.amountSdg).toFixed(2),
            walletId: p.method === "CASH" ? wallets.cash : wallets.bankak,
            reference: p.method === "BANKAK" ? p.reference : null,
          })),
      });
      if (input.creditReturnId && exchange) {
        if (exchange.usedSdg.gt(0)) {
          await tx.salePayment.create({
            data: {
              saleId: input.id,
              method: "CREDIT",
              amountSdg: exchange.usedSdg.toFixed(2),
              saleReturnId: input.creditReturnId,
            },
          });
        }
        if (exchange.cashBackSdg.gt(0)) {
          await tx.returnRefund.create({
            data: {
              returnId: input.creditReturnId,
              method: "CASH",
              amountSdg: exchange.cashBackSdg.toFixed(2),
              walletId: wallets.cash,
              shiftId: shift.id,
              saleId: input.id,
            },
          });
        }
      }
      return { id: input.id, number, customerId, renamed };
    });
    if (result.renamed && result.customerId) {
      await recordAudit({
        type: "CUSTOMER_UPDATED",
        actorId: cashierId,
        title: `تعديل اسم عميل من نقطة البيع · ${result.renamed.after}`,
        detail: result.number,
        href: `/admin/customers/${result.customerId}`,
        changes: [{ field: "الاسم", ...result.renamed }],
      });
    }
    return { id: result.id, number: result.number };
  } catch (e) {
    // نفس الفاتورة أُرسلت مرتين في نفس اللحظة: الأولى نجحت
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const saved = await prisma.sale.findUnique({ where: { id: input.id }, select: { number: true } });
      if (saved) return { id: input.id, number: saved.number };
    }
    throw e;
  }
}

/** الإيصال: كل ما يُطبع (بلا تكلفة). */
export async function getReceipt(id: string) {
  const s = await prisma.sale.findUnique({
    where: { id },
    include: {
      lines: { orderBy: { sortOrder: "asc" }, include: { promotion: { select: { nameAr: true } } } },
      payments: true,
      cashier: { select: { name: true } },
      customer: { select: { phone: true, name: true } },
    },
  });
  if (!s) return null;
  // الاسم كما كان وقت البيع (D-116)، وللفواتير القديمة بلا نسخة: الاسم الحالي
  const cashBack = await prisma.returnRefund.aggregate({ where: { saleId: s.id }, _sum: { amountSdg: true } });
  return {
    id: s.id,
    number: s.number,
    creditCashBackSdg: cashBack._sum.amountSdg?.toString() ?? "0",
    createdAt: s.createdAt,
    shiftId: s.shiftId,
    cashierId: s.cashierId,
    cashierName: s.cashier.name,
    customer: s.customer ? { phone: s.customer.phone, name: s.customerName ?? s.customer.name } : null,
    subtotalSdg: s.subtotalSdg.toString(),
    discountSdg: dec(s.lineDiscountSdg.toString()).plus(s.invoiceDiscountSdg.toString()).toString(),
    totalSdg: s.totalSdg.toString(),
    cashTenderedSdg: s.cashTenderedSdg?.toString() ?? null,
    changeSdg: s.changeSdg.toString(),
    lines: s.lines.map((l) => ({
      id: l.id,
      label: l.label,
      qty: l.qty.toString(),
      unitPriceSdg: l.unitPriceSdg.toString(),
      lineDiscountSdg: l.lineDiscountSdg.toString(),
      // مبلغ السطر على الإيصال: الكمية × السعر − خصم الصنف (خصم الفاتورة يظهر في الإجمالي)
      amountSdg: dec(l.qty.toString())
        .mul(l.unitPriceSdg.toString())
        .toDecimalPlaces(0)
        .minus(l.lineDiscountSdg.toString())
        .toString(),
      netSdg: l.netSdg.toString(),
      // العرض المطبَّق (D-212): السعر قبله واسمه ونسبته
      promo: l.listPriceSdg
        ? {
            name: l.promotion?.nameAr ?? "عرض",
            percent: dec(l.promoPercent?.toString() ?? "0").toFixed(),
            listPriceSdg: l.listPriceSdg.toString(),
          }
        : null,
    })),
    payments: s.payments.map((p) => ({ method: p.method, amountSdg: p.amountSdg.toString(), reference: p.reference })),
  };
}

/** قائمة المبيعات للمالك والمديرة، مع الإيراد والربح الإجمالي بالدولار. */
export async function listSales(take = 100) {
  const sales = await prisma.sale.findMany({
    orderBy: { createdAt: "desc" },
    take,
    include: { cashier: { select: { name: true } }, approvedBy: { select: { name: true } } },
  });
  return sales.map((s) => ({
    id: s.id,
    number: s.number,
    createdAt: s.createdAt,
    cashierName: s.cashier.name,
    approvedBy: s.approvedBy?.name ?? null,
    totalSdg: s.totalSdg.toString(),
    discountSdg: dec(s.lineDiscountSdg.toString()).plus(s.invoiceDiscountSdg.toString()).toString(),
    revenueUsd: s.revenueUsd.toString(),
    profitUsd: dec(s.revenueUsd.toString()).minus(s.cogsUsd.toString()).toString(),
  }));
}

type Db = Prisma.TransactionClient | typeof prisma;

/** رصيد استبدال متاح = المسترد − ما رُدّ نقداً/بنكك − ما استُخدم في فواتير. */
export async function availableCredit(db: Db, returnId: string): Promise<Decimal> {
  const r = await db.saleReturn.findUnique({
    where: { id: returnId },
    select: { isExchange: true, refundSdg: true },
  });
  if (!r?.isExchange) throw new SaleError("مرتجع الاستبدال غير موجود.");
  const [refunded, used] = await Promise.all([
    db.returnRefund.aggregate({ where: { returnId }, _sum: { amountSdg: true } }),
    db.salePayment.aggregate({ where: { saleReturnId: returnId }, _sum: { amountSdg: true } }),
  ]);
  return dec(r.refundSdg.toString())
    .minus(refunded._sum.amountSdg?.toString() ?? "0")
    .minus(used._sum.amountSdg?.toString() ?? "0");
}

/** مبيعات دون اتصال تحتاج مراجعة المديرة (D-82). */
export async function listSalesToReview() {
  const rows = await prisma.sale.findMany({
    where: { reviewNote: { not: null }, reviewedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { cashier: { select: { name: true } } },
  });
  return rows.map((s) => ({
    id: s.id,
    number: s.number,
    localNumber: s.localNumber,
    createdAt: s.createdAt,
    cashierName: s.cashier.name,
    totalSdg: s.totalSdg.toString(),
    reviewNote: s.reviewNote ?? "",
  }));
}

export async function countSalesToReview(): Promise<number> {
  return prisma.sale.count({ where: { reviewNote: { not: null }, reviewedAt: null } });
}

export async function markSaleReviewed(id: string, userId: string): Promise<void> {
  await prisma.sale.updateMany({
    where: { id, reviewNote: { not: null }, reviewedAt: null },
    data: { reviewedAt: new Date(), reviewedById: userId },
  });
}
