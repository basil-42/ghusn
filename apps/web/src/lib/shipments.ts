import {
  allocateLandedCost,
  allocateSupplierPayments,
  SHIPMENT_STATUSES,
  canChangeShipmentCosts,
  canTransitionShipment,
  dec,
  isShipmentEditable,
  planReceipt,
  roundMoney,
  searchTerms,
  shipmentGoodsTotal,
  shopDay,
  toUsdExact,
  variantLabel,
  type Decimal,
  type ShipmentStatus,
} from "@ghusn/core";
import { Prisma, prisma, type ShipmentCostKind } from "@ghusn/db";
import { coverageError } from "./wallets";
import { nextDocumentNumber } from "./documents";
import { getRateAt } from "./exchange-rates";
import { ShipmentError } from "./shipment-error";
import { revalueForCost } from "./stock";
import { safeShiftFor, voidShiftFor } from "./shifts";

export { ShipmentError };

export const STATUS_LABELS: Record<ShipmentStatus, string> = {
  DRAFT: "مسودة",
  PURCHASED: "مشتراة",
  IN_TRANSIT: "في الطريق",
  IN_CUSTOMS: "في الجمارك",
  ARRIVED: "وصلت",
  RECEIVED: "مستلمة",
  CANCELLED: "ملغاة",
};

export const COST_LABELS: Record<ShipmentCostKind, string> = {
  SHIPPING: "شحن",
  CUSTOMS: "جمارك",
  CLEARANCE: "تخليص",
  TRANSPORT: "نقل داخلي",
  COMMISSION: "عمولة",
  OTHER: "أخرى",
};

type Tx = Prisma.TransactionClient;

async function rateOrThrow(currencyCode: string, at: Date): Promise<string> {
  const rate = await getRateAt(currencyCode, at);
  if (!rate)
    throw new ShipmentError(`لا يوجد سعر صرف لـ ${currencyCode} في ذلك التاريخ. أدخليه من شاشة سعر الصرف أولاً.`);
  return rate;
}

// ---------- القراءة ----------

export const SHIPMENTS_PAGE_SIZE = 30;
/** مسودة أقدم من هذا تظهر في «يحتاج إجراء» (D-204). */
export const STALE_DRAFT_DAYS = 3;

/**
 * المتبقي للمورد على كل شحنة (D-204): الدفعات تُوزَّع على ديون المورد من الأقدم أولاً (الرصيد الافتتاحي ثم
 * الشحنات). يُشتق من الحركات السارية ولا يُخزَّن.
 */
async function shipmentPayments(supplierIds?: string[]) {
  const entries = await prisma.supplierLedgerEntry.findMany({
    where: { voidedAt: null, ...(supplierIds ? { supplierId: { in: supplierIds } } : {}) },
    orderBy: [{ occurredAt: "asc" }, { createdAt: "asc" }],
    select: { supplierId: true, shipmentId: true, amount: true },
  });
  const bySupplier = new Map<string, typeof entries>();
  for (const e of entries) bySupplier.set(e.supplierId, [...(bySupplier.get(e.supplierId) ?? []), e]);
  const result = new Map<string, { amount: Decimal; paid: Decimal; remaining: Decimal }>();
  for (const list of bySupplier.values()) {
    for (const d of allocateSupplierPayments(list.map((e) => ({ ...e, amount: e.amount.toString() }))).debts) {
      if (!d.entry.shipmentId) continue;
      const prev = result.get(d.entry.shipmentId);
      result.set(d.entry.shipmentId, {
        amount: d.amount.plus(prev?.amount ?? 0),
        paid: d.paid.plus(prev?.paid ?? 0),
        remaining: d.remaining.plus(prev?.remaining ?? 0),
      });
    }
  }
  return result;
}

export interface ShipmentListQuery {
  status?: ShipmentStatus;
  q?: string;
  supplierId?: string;
  page?: number;
  /** التكلفة بالدولار (للمالك ومن يرى التكاليف) */
  withCost?: boolean;
  /** المدفوع والمتبقي للمورد (لمن يرى حسابات الموردين) */
  withPayments?: boolean;
}

/** قائمة الشحنات (D-204): بحث وفلتر بالمورد وصفحات، وعدد كل حالة، والسداد والتكلفة الكاملة على البطاقة. */
export async function listShipments(query: ShipmentListQuery = {}) {
  const terms = query.q ? searchTerms(query.q) : [];
  const raw = query.q?.trim() ?? "";
  const base: Prisma.ShipmentWhereInput = {
    ...(query.supplierId ? { supplierId: query.supplierId } : {}),
    ...(raw
      ? {
          OR: [
            { number: { contains: raw, mode: "insensitive" } },
            { supplier: { name: { contains: raw, mode: "insensitive" } } },
            ...(terms.length
              ? [
                  {
                    lines: {
                      some: { variant: { product: { AND: terms.map((t) => ({ searchText: { contains: t } })) } } },
                    },
                  },
                ]
              : []),
          ],
        }
      : {}),
  };
  const where: Prisma.ShipmentWhereInput = { ...base, ...(query.status ? { status: query.status } : {}) };
  const page = Math.max(1, query.page ?? 1);

  const [groups, total, rows] = await Promise.all([
    prisma.shipment.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.shipment.count({ where }),
    prisma.shipment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * SHIPMENTS_PAGE_SIZE,
      take: SHIPMENTS_PAGE_SIZE,
      include: {
        supplier: { select: { name: true } },
        lines: { select: { qty: true, unitPrice: true } },
        costs: { where: { voidedAt: null }, select: { amountUsd: true } },
        _count: { select: { lines: true } },
      },
    }),
  ]);
  const counts = Object.fromEntries(SHIPMENT_STATUSES.map((st) => [st, 0])) as Record<ShipmentStatus, number>;
  for (const g of groups) counts[g.status] = g._count._all;

  const [currencies, payments] = await Promise.all([
    currencyMap(),
    query.withPayments ? shipmentPayments([...new Set(rows.map((r) => r.supplierId))]) : null,
  ]);

  return {
    total,
    page,
    pages: Math.max(1, Math.ceil(total / SHIPMENTS_PAGE_SIZE)),
    counts,
    countAll: Object.values(counts).reduce((a, b) => a + b, 0),
    rows: rows.map((s) => {
      const goods = shipmentGoodsTotal(
        s.lines.map((l) => ({ qty: l.qty.toString(), unitPrice: l.unitPrice.toString() })),
      );
      const costsUsd = s.costs.reduce((a, c) => a.plus(c.amountUsd.toString()), dec(0));
      const pay = payments?.get(s.id);
      return {
        id: s.id,
        number: s.number,
        status: s.status,
        supplierName: s.supplier.name,
        purchasedAt: s.purchasedAt,
        createdAt: s.createdAt,
        receivedAt: s.receivedAt,
        lineCount: s._count.lines,
        goodsTotal: goods.toString(),
        costCount: s.costs.length,
        currency: currencies.get(s.currencyCode) ?? { code: s.currencyCode, symbol: s.currencyCode, decimals: 2 },
        // البضاعة بسعر يوم الشراء + التكاليف بأسعار دفعها — بعد تأكيد الشراء فقط (المسودة بلا سعر مثبّت)
        costsUsd: query.withCost ? roundMoney(costsUsd).toString() : null,
        totalUsd:
          query.withCost && s.rateUsed
            ? roundMoney(toUsdExact(goods, s.rateUsed.toString()).plus(costsUsd)).toString()
            : null,
        payment: pay && query.withPayments ? { paid: pay.paid.toString(), remaining: pay.remaining.toString() } : null,
      };
    }),
  };
}

/** «يحتاج إجراء» أعلى صفحة الشحنات (D-204): وصلت ولم تُستلم، مسودة قديمة، ومستلمة عليها متبقٍ للمورد. */
export async function shipmentsNeedingAction(withPayments: boolean, now = new Date()) {
  const staleBefore = new Date(now.getTime() - STALE_DRAFT_DAYS * 86_400_000);
  const [arrived, drafts, received, currencies] = await Promise.all([
    prisma.shipment.findMany({
      where: { status: "ARRIVED" },
      orderBy: { purchasedAt: "asc" },
      select: { id: true, number: true, supplier: { select: { name: true } } },
    }),
    prisma.shipment.findMany({
      where: { status: "DRAFT", createdAt: { lt: staleBefore } },
      orderBy: { createdAt: "asc" },
      select: { id: true, number: true, createdAt: true, supplier: { select: { name: true } } },
    }),
    withPayments
      ? prisma.shipment.findMany({
          where: { status: "RECEIVED" },
          orderBy: { receivedAt: "asc" },
          select: { id: true, number: true, currencyCode: true, supplier: { select: { name: true } } },
        })
      : [],
    withPayments ? currencyMap() : null,
  ]);
  const payments = withPayments && received.length ? await shipmentPayments() : null;
  const unpaid = received.flatMap((s) => {
    const p = payments?.get(s.id);
    if (!p || !p.remaining.gt(0)) return [];
    const c = currencies?.get(s.currencyCode);
    return [
      {
        id: s.id,
        number: s.number,
        supplierName: s.supplier.name,
        remaining: p.remaining.toString(),
        symbol: c?.symbol ?? s.currencyCode,
        decimals: c?.decimals ?? 2,
      },
    ];
  });
  return {
    arrived: arrived.map((s) => ({ id: s.id, number: s.number, supplierName: s.supplier.name })),
    drafts: drafts.map((s) => ({ id: s.id, number: s.number, supplierName: s.supplier.name, createdAt: s.createdAt })),
    unpaid,
  };
}

/** شحنات وصلت ولم تُستلم — شارة القائمة والرئيسية (D-204). */
export function countArrivedShipments(): Promise<number> {
  return prisma.shipment.count({ where: { status: "ARRIVED" } });
}

async function currencyMap() {
  const list = await prisma.currency.findMany({ select: { code: true, symbol: true, decimals: true } });
  return new Map(list.map((c) => [c.code, c]));
}

export async function getShipment(id: string) {
  const s = await prisma.shipment.findUnique({
    where: { id },
    include: {
      supplier: { select: { id: true, name: true } },
      receivedBy: { select: { name: true } },
      lines: {
        orderBy: { sortOrder: "asc" },
        include: {
          variant: {
            select: {
              id: true,
              sku: true,
              barcode: true,
              size: true,
              color: true,
              volume: true,
              product: { select: { nameAr: true, unit: true, trackExpiry: true } },
            },
          },
          batch: { select: { expiresAt: true } },
        },
      },
      costs: {
        orderBy: { paidAt: "asc" },
        include: { wallet: { select: { name: true } }, voidedBy: { select: { name: true } } },
      },
    },
  });
  if (!s) return null;
  const currencies = await currencyMap();
  const lines = s.lines.map((l) => ({
    id: l.id,
    variantId: l.variantId,
    label: [l.variant.product.nameAr, variantLabel(l.variant)].filter(Boolean).join(" · "),
    sku: l.variant.sku,
    barcode: l.variant.barcode,
    unit: l.variant.product.unit,
    trackExpiry: l.variant.product.trackExpiry,
    qty: l.qty.toString(),
    unitPrice: l.unitPrice.toString(),
    received:
      l.receivedQty === null
        ? null
        : {
            qty: l.receivedQty.toString(),
            damaged: l.damagedQty?.toString() ?? "0",
            missing: l.qty
              .minus(l.receivedQty)
              .minus(l.damagedQty ?? 0)
              .toString(),
            lossUsd: l.lossUsd?.toString() ?? "0",
            expiresAt: l.batch?.expiresAt ?? null,
          },
  }));
  const activeCosts = s.costs.filter((c) => !c.voidedAt);

  // سعر الشراء: المثبّت عند التأكيد، أو سعر يوم الشراء للمسودة (للمعاينة)
  const purchaseRate = s.rateUsed?.toString() ?? (await getRateAt(s.currencyCode, s.purchasedAt));
  const costInputs = activeCosts.map((c) => ({ amount: c.amount.toString(), rateUsed: c.rateUsed.toString() }));
  const received = s.status === "RECEIVED";
  // بعد الاستلام: التكلفة الفعلية (السليم فقط، وتشمل الفواتير المتأخرة)؛ قبله: معاينة بالكمية المشتراة
  const landed =
    lines.length && purchaseRate
      ? received
        ? planReceipt(
            lines.map((l) => ({
              key: l.id,
              qty: l.qty,
              unitPrice: l.unitPrice,
              rateUsed: purchaseRate,
              receivedQty: l.received?.qty ?? "0",
              damagedQty: l.received?.damaged ?? "0",
            })),
            costInputs,
          )
        : allocateLandedCost(
            lines.map((l) => ({
              key: l.id,
              qty: l.qty,
              unitPrice: l.unitPrice,
              rateUsed: purchaseRate,
              receivedQty: l.qty,
            })),
            costInputs,
          ).lines.map((l) => ({
            key: l.key,
            landedUnitUsd: l.landedUnitUsd as Decimal | null,
            totalUsd: l.lineValueUsd.plus(l.extraUsd),
          }))
      : null;
  const goodsUsd = purchaseRate ? toUsdExact(shipmentGoodsTotal(lines), purchaseRate) : null;
  const extraUsd = costInputs.reduce((acc, c) => acc.plus(toUsdExact(c.amount, c.rateUsed)), dec(0));

  return {
    id: s.id,
    number: s.number,
    status: s.status,
    supplier: s.supplier,
    origin: s.origin,
    purchasedAt: s.purchasedAt,
    notes: s.notes,
    currency: currencies.get(s.currencyCode) ?? { code: s.currencyCode, symbol: s.currencyCode, decimals: 2 },
    rateUsed: s.rateUsed?.toString() ?? null,
    purchaseRate,
    goodsTotal: shipmentGoodsTotal(lines).toString(),
    lines,
    costs: s.costs.map((c) => ({
      id: c.id,
      kind: c.kind,
      amount: c.amount.toString(),
      currencyCode: c.currencyCode,
      rateUsed: c.rateUsed.toString(),
      amountUsd: c.amountUsd.toString(),
      // بلا محفظة = دُفع من خارج المحل (D-143)
      walletName: c.wallet?.name ?? "من خارج المحل",
      paidAt: c.paidAt,
      note: c.note,
      voided: c.voidedAt ? { at: c.voidedAt, by: c.voidedBy?.name ?? null, reason: c.voidReason } : null,
    })),
    receivedAt: s.receivedAt,
    receivedBy: s.receivedBy?.name ?? null,
    landed: landed &&
      goodsUsd && {
        goodsUsd: roundMoney(goodsUsd).toString(),
        extraUsd: roundMoney(extraUsd).toString(),
        totalUsd: roundMoney(goodsUsd.plus(extraUsd)).toString(),
        lossUsd: roundMoney(lines.reduce((acc, l) => acc.plus(l.received?.lossUsd ?? "0"), dec(0))).toString(),
        lines: landed.map((l) => {
          const line = lines.find((x) => x.id === l.key)!;
          const valueUsd = toUsdExact(dec(line.qty).mul(line.unitPrice), purchaseRate!);
          return {
            lineId: l.key,
            valueUsd: roundMoney(valueUsd).toString(),
            sharePct: valueUsd.div(goodsUsd).mul(100).toDecimalPlaces(1).toString(),
            extraUsd: roundMoney(l.totalUsd.minus(valueUsd)).toString(),
            landedUnitUsd: l.landedUnitUsd?.toString() ?? null,
          };
        }),
      },
  };
}

/** بحث المتغيرات لإضافتها للشحنة (بالاسم أو SKU أو الباركود). */
export async function searchVariants(query: string) {
  const terms = searchTerms(query);
  if (terms.length === 0) return [];
  const products = await prisma.product.findMany({
    where: { deletedAt: null, AND: terms.map((t) => ({ searchText: { contains: t } })) },
    take: 10,
    include: { variants: { where: { deletedAt: null }, orderBy: { sortOrder: "asc" } } },
  });
  return products.flatMap((p) =>
    p.variants.map((v) => ({
      variantId: v.id,
      label: [p.nameAr, variantLabel(v)].filter(Boolean).join(" · "),
      sku: v.sku,
      unit: p.unit,
    })),
  );
}

// ---------- الكتابة ----------

export async function createShipment(supplierId: string, userId: string): Promise<string> {
  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, deletedAt: null, isActive: true } });
  if (!supplier) throw new ShipmentError("اختاري مورداً نشطاً.");
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const shipment = await tx.shipment.create({
      data: {
        number: await nextDocumentNumber(tx, "SHP", now),
        supplierId,
        origin: supplier.country,
        currencyCode: supplier.currencyCode,
        purchasedAt: now,
        createdById: userId,
      },
    });
    return shipment.id;
  });
}

/** قفل صف الشحنة حتى نهاية المعاملة: التعديل والاستلام والإلغاء لا تتداخل. */
async function lockShipment(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Shipment" WHERE "id" = ${id} FOR UPDATE`;
}

async function loadEditable(tx: Tx, id: string) {
  await lockShipment(tx, id);
  const s = await tx.shipment.findUnique({ where: { id }, include: { lines: true } });
  if (!s) throw new ShipmentError("الشحنة غير موجودة.");
  if (!isShipmentEditable(s.status)) throw new ShipmentError("الشحنة مغلقة ولا تُعدَّل.");
  return s;
}

/**
 * يسجّل قيمة البضاعة في حساب المورد بسعر يوم الشراء. عند التعديل تُلغى الحركة السابقة
 * (مع السبب) وتُنشأ جديدة — كشف الحساب يحتفظ بكل التاريخ (D-74).
 */
async function postPurchase(tx: Tx, shipmentId: string, userId: string, reason: string) {
  const s = await tx.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { lines: true } });
  await tx.supplierLedgerEntry.updateMany({
    where: { shipmentId, kind: "PURCHASE", voidedAt: null },
    data: { voidedAt: new Date(), voidedById: userId, voidReason: reason },
  });
  // إلغاء مسودة لم يُؤكَّد شراؤها: لا سعر ولا حركة سابقة، فلا شيء يُسجَّل
  if (s.status === "CANCELLED") return;
  if (!s.rateUsed) throw new Error("purchase rate missing");
  const total = shipmentGoodsTotal(s.lines.map((l) => ({ qty: l.qty.toString(), unitPrice: l.unitPrice.toString() })));
  await tx.supplierLedgerEntry.create({
    data: {
      supplierId: s.supplierId,
      kind: "PURCHASE",
      occurredAt: s.purchasedAt,
      amount: total.toFixed(2),
      currencyCode: s.currencyCode,
      rateUsed: s.rateUsed,
      amountUsd: roundMoney(toUsdExact(total, s.rateUsed.toString())).toFixed(2),
      note: s.number,
      shipmentId: s.id,
      createdById: userId,
    },
  });
}

export async function updateShipmentDetails(
  id: string,
  input: { purchasedAt: Date | null; origin: string; notes: string | null },
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const s = await tx.shipment.findUnique({ where: { id } });
    if (!s) throw new ShipmentError("الشحنة غير موجودة.");
    // بلد المصدر والملاحظات تبقى قابلة للتعديل بعد الاستلام
    if (s.status === "CANCELLED") throw new ShipmentError("الشحنة ملغاة ولا تُعدَّل.");
    if (input.purchasedAt && s.status !== "DRAFT" && shopDay(input.purchasedAt) !== shopDay(s.purchasedAt)) {
      throw new ShipmentError("تاريخ الشراء يُعدَّل في المسودة فقط (سعر صرفه ثبّت التكلفة).");
    }
    await tx.shipment.update({
      where: { id },
      data: {
        ...(s.status === "DRAFT" && input.purchasedAt ? { purchasedAt: input.purchasedAt } : {}),
        origin: input.origin,
        notes: input.notes,
      },
    });
  });
}

export async function saveShipmentLines(
  id: string,
  lines: { variantId: string; qty: string; unitPrice: string }[],
  userId: string,
): Promise<void> {
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.variantId)) throw new ShipmentError("المنتج مكرر في البنود — اجمعي الكمية في سطر واحد.");
    seen.add(l.variantId);
  }
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: [...seen] }, deletedAt: null, product: { deletedAt: null } },
    include: { product: { select: { nameAr: true, unit: true } } },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));
  for (const l of lines) {
    const v = byId.get(l.variantId);
    if (!v) throw new ShipmentError("منتج غير موجود أو مؤرشف.");
    if (dec(l.qty).lte(0)) throw new ShipmentError(`${v.product.nameAr}: الكمية يجب أن تكون أكبر من صفر.`);
    if (v.product.unit === "PIECE" && !dec(l.qty).isInteger()) {
      throw new ShipmentError(`${v.product.nameAr}: الكمية بالحبة عدد صحيح.`);
    }
  }

  await prisma.$transaction(async (tx) => {
    const s = await loadEditable(tx, id);
    await tx.shipmentLine.deleteMany({ where: { shipmentId: id } });
    await tx.shipmentLine.createMany({
      data: lines.map((l, i) => ({
        shipmentId: id,
        variantId: l.variantId,
        qty: l.qty,
        unitPrice: l.unitPrice,
        sortOrder: i,
      })),
    });
    if (s.status !== "DRAFT") {
      if (lines.length === 0) throw new ShipmentError("الشحنة المشتراة تحتاج بنداً واحداً على الأقل.");
      await postPurchase(tx, id, userId, "تعديل بنود الشحنة");
    }
  });
}

export async function transitionShipment(id: string, to: ShipmentStatus, userId: string): Promise<void> {
  const current = await prisma.shipment.findUnique({ where: { id }, include: { _count: { select: { lines: true } } } });
  if (!current) throw new ShipmentError("الشحنة غير موجودة.");
  if (!canTransitionShipment(current.status, to)) throw new ShipmentError("لا يمكن الانتقال لهذه الحالة.");
  // شراء بتاريخ اليوم ← لحظة التأكيد (يُطبَّق آخر سعر أُدخل اليوم، لا سعر لحظة إنشاء المسودة)
  const now = new Date();
  const purchasedAt = shopDay(current.purchasedAt) === shopDay(now) ? now : current.purchasedAt;
  const rate = to === "PURCHASED" ? await rateOrThrow(current.currencyCode, purchasedAt) : null;

  await prisma.$transaction(async (tx) => {
    // إعادة الفحص تحت القفل: ربما استُلمت أو تغيّرت من جهاز آخر منذ القراءة الأولى
    await lockShipment(tx, id);
    const locked = await tx.shipment.findUniqueOrThrow({ where: { id }, select: { status: true } });
    if (!canTransitionShipment(locked.status, to)) throw new ShipmentError("تغيّرت حالة الشحنة — حدّثي الصفحة.");
    if (to === "PURCHASED") {
      if (current._count.lines === 0) throw new ShipmentError("أضيفي بنود الشحنة قبل تأكيد الشراء.");
      await tx.shipment.update({ where: { id }, data: { status: to, rateUsed: rate, purchasedAt } });
      await postPurchase(tx, id, userId, "تأكيد الشراء");
      return;
    }
    if (to === "CANCELLED") {
      const costs = await tx.shipmentCost.count({ where: { shipmentId: id, voidedAt: null } });
      if (costs > 0) throw new ShipmentError("ألغي تكاليف الشحنة أولاً (مبالغ مدفوعة من المحافظ).");
      await tx.shipment.update({ where: { id }, data: { status: to } });
      await postPurchase(tx, id, userId, "إلغاء الشحنة");
      return;
    }
    await tx.shipment.update({ where: { id }, data: { status: to } });
  });
}

export async function addShipmentCost(
  id: string,
  input: {
    kind: ShipmentCostKind;
    amount: string;
    /** null = «دُفع من خارج المحل» (المالك، D-143): لا تنقص أي محفظة، والعملة تُختار */
    walletId: string | null;
    currencyCode?: string;
    paidAt: Date;
    note: string | null;
  },
  userId: string,
  /** يرى أرصدة المحافظ (المالك): رسالة الرفض تذكر الرصيد (D-132) */
  showBalance = false,
): Promise<void> {
  const wallet = input.walletId
    ? await prisma.wallet.findFirst({ where: { id: input.walletId, isActive: true } })
    : null;
  if (input.walletId && !wallet) throw new ShipmentError("اختاري المحفظة.");
  const currencyCode = wallet?.currencyCode ?? input.currencyCode;
  if (!currencyCode) throw new ShipmentError("اختاري العملة.");
  const rate = await rateOrThrow(currencyCode, input.paidAt);
  await prisma.$transaction(async (tx) => {
    const s = await loadForCosts(tx, id);
    let shiftId: string | null = null;
    if (wallet) {
      // D-132: التكلفة تُدفع من رصيد موجود؛ ومن الخزنة على الوردية المفتوحة (D-143)
      const short = await coverageError(tx, wallet.id, input.amount, showBalance);
      if (short) throw new ShipmentError(short);
      shiftId = await safeShiftFor(tx, wallet.id, input.paidAt, (m) => new ShipmentError(m));
    }
    const cost = await tx.shipmentCost.create({
      data: {
        shipmentId: id,
        kind: input.kind,
        amount: dec(input.amount).toFixed(2),
        currencyCode,
        rateUsed: rate,
        amountUsd: roundMoney(toUsdExact(input.amount, rate)).toFixed(2),
        walletId: wallet?.id ?? null,
        shiftId,
        paidAt: input.paidAt,
        note: input.note,
        createdById: userId,
      },
    });
    // فاتورة متأخرة بعد الاستلام ← إعادة تقييم المخزون (D-78)
    if (s.status === "RECEIVED") {
      await revalueForCost(
        tx,
        id,
        { id: cost.id, amount: cost.amount.toString(), rateUsed: cost.rateUsed.toString() },
        1,
        userId,
        `تكلفة متأخرة: ${COST_LABELS[input.kind]}`,
      );
    }
  });
}

export async function voidShipmentCost(id: string, costId: string, reason: string, userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const s = await loadForCosts(tx, id);
    const cost = await tx.shipmentCost.findFirst({ where: { id: costId, shipmentId: id, voidedAt: null } });
    if (!cost) throw new ShipmentError("التكلفة غير موجودة أو ملغاة.");
    // الشرط voidedAt: null يمنع إلغاءها مرتين من جهازين؛ من خزنة وردية مغلقة ← تعود للمفتوحة (D-143)
    const voidShiftId = await voidShiftFor(tx, cost.shiftId);
    const updated = await tx.shipmentCost.updateMany({
      where: { id: costId, voidedAt: null },
      data: { voidedAt: new Date(), voidedById: userId, voidReason: reason, voidShiftId },
    });
    if (updated.count === 0) throw new ShipmentError("التكلفة غير موجودة أو ملغاة.");
    if (s.status === "RECEIVED") {
      await revalueForCost(
        tx,
        id,
        { id: cost.id, amount: cost.amount.toString(), rateUsed: cost.rateUsed.toString() },
        -1,
        userId,
        `إلغاء تكلفة: ${reason}`,
      );
    }
  });
}

async function loadForCosts(tx: Tx, id: string) {
  await lockShipment(tx, id);
  const s = await tx.shipment.findUnique({ where: { id } });
  if (!s) throw new ShipmentError("الشحنة غير موجودة.");
  if (s.status === "DRAFT") throw new ShipmentError("أكّدي الشراء قبل تسجيل تكاليف الشحنة.");
  if (!canChangeShipmentCosts(s.status)) throw new ShipmentError("الشحنة ملغاة ولا تُعدَّل.");
  return s;
}
