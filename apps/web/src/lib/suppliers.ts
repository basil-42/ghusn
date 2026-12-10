import {
  allocateSupplierPayments,
  dec,
  replaySupplierLedger,
  roundMoney,
  supplierStatement,
  toLatinDigits,
  toUsdExact,
  type Decimal,
} from "@ghusn/core";
import { prisma, type SupplierEntryKind } from "@ghusn/db";
import { z } from "zod";
import { getRateAt } from "./exchange-rates";
import { coverageError } from "./wallets";
import { safeShiftFor, voidShiftFor } from "./shifts";

export const COUNTRIES: Record<string, string> = {
  SD: "السودان",
  QA: "قطر",
  SA: "السعودية",
  AE: "الإمارات",
  EG: "مصر",
  CN: "الصين",
  TR: "تركيا",
  OTHER: "أخرى",
};

export const ENTRY_LABELS: Record<SupplierEntryKind, string> = {
  OPENING_BALANCE: "رصيد افتتاحي",
  PURCHASE: "شحنة",
  PAYMENT: "دفعة",
};

export class SupplierError extends Error {}

/** مبلغ يُكتب في نموذج: أرقام عربية أو لاتينية، فواصل آلاف، حتى خانتين عشريتين. */
export const amountField = (label: string) =>
  z
    .string()
    .transform((v) =>
      toLatinDigits(v)
        .replace(/[,\s٬]/g, "")
        .replace("٫", "."),
    )
    .refine((v) => /^\d{1,13}(\.\d{1,2})?$/.test(v), `${label}: اكتبي رقماً (حتى خانتين عشريتين)`)
    .refine((v) => !/^\d{1,13}(\.\d{1,2})?$/.test(v) || dec(v).gt(0), `${label}: يجب أن يكون أكبر من صفر`);

// ---------- الرصيد وكشف الحساب ----------

type EntryRow = Awaited<ReturnType<typeof loadEntries>>[number];

function loadEntries(supplierId: string) {
  return prisma.supplierLedgerEntry.findMany({
    where: { supplierId },
    orderBy: [{ occurredAt: "asc" }, { createdAt: "asc" }],
    include: {
      wallet: { select: { name: true } },
      createdBy: { select: { name: true } },
      voidedBy: { select: { name: true } },
      shipment: { select: { id: true, number: true, _count: { select: { lines: true } } } },
    },
  });
}

/** القيمة الدقيقة بالدولار للحركة: الدفعة بما خرج من المحفظة، والبقية بسعرها. */
function exactUsd(e: Pick<EntryRow, "kind" | "amount" | "rateUsed" | "paidAmount" | "paidRate">): Decimal {
  if (e.kind === "PAYMENT" && e.paidAmount && e.paidRate) {
    return toUsdExact(e.paidAmount.toString(), e.paidRate.toString()).neg();
  }
  return toUsdExact(e.amount.toString(), e.rateUsed.toString());
}

/** يعيد تشغيل الحركات غير الملغاة بالترتيب (الملغاة تظهر في الكشف بلا أثر على الرصيد). */
function replay(entries: EntryRow[]) {
  const active = entries.filter((e) => !e.voidedAt);
  const result = replaySupplierLedger(active.map((e) => ({ id: e.id, amount: e.amount.toString(), usd: exactUsd(e) })));
  const byId = new Map(result.lines.map((l) => [l.entry.id, l]));
  return { result, byId };
}

export async function listSuppliers() {
  const suppliers = await prisma.supplier.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    include: {
      currency: { select: { code: true, symbol: true, decimals: true, nameAr: true } },
      entries: {
        where: { voidedAt: null },
        orderBy: [{ occurredAt: "asc" }, { createdAt: "asc" }],
        select: { id: true, kind: true, amount: true, rateUsed: true, paidAmount: true, paidRate: true },
      },
    },
  });
  return suppliers.map((s) => {
    const r = replaySupplierLedger(s.entries.map((e) => ({ amount: e.amount.toString(), usd: exactUsd(e) })));
    return {
      id: s.id,
      name: s.name,
      country: s.country,
      isActive: s.isActive,
      currency: s.currency,
      balance: r.balance.toString(),
      balanceUsd: r.balanceUsd.toString(),
    };
  });
}

/**
 * كشف حساب المورد لفترة (D-204): رصيد أول الفترة، الحركات من الأقدم مع الرصيد بعد كل منها، المجاميع،
 * والرصيد الختامي. الشحنات التي عليها متبقٍ تُحسب من كل الحساب (الدفعات على الأقدم أولاً)، لا من الفترة.
 */
export async function getSupplierStatement(
  id: string,
  range: { start: Date | null; end: Date | null } = { start: null, end: null },
  includeVoided = false,
) {
  const supplier = await prisma.supplier.findFirst({
    where: { id, deletedAt: null },
    include: { currency: { select: { code: true, symbol: true, decimals: true, nameAr: true } } },
  });
  if (!supplier) return null;
  const entries = await loadEntries(id);
  const { result, byId } = replay(entries);
  const statement = supplierStatement(
    entries.map((e) => ({ ...e, voided: e.voidedAt !== null })),
    range,
    true,
  );
  // الملغاة في الفترة: تُعدّ دائماً، وتظهر في الجدول عند الطلب فقط
  const voidedCount = statement.lines.filter((l) => l.entry.voided).length;
  const shownLines = includeVoided ? statement.lines : statement.lines.filter((l) => !l.entry.voided);
  const allocation = allocateSupplierPayments(entries.filter((e) => !e.voidedAt));

  return {
    supplier: {
      id: supplier.id,
      name: supplier.name,
      country: supplier.country,
      phone: supplier.phone,
      notes: supplier.notes,
      isActive: supplier.isActive,
      currency: supplier.currency,
      hasEntries: entries.length > 0,
    },
    balance: result.balance.toString(),
    balanceUsd: result.balanceUsd.toString(),
    realizedFxUsd: result.realizedFxUsd.toString(),
    opening: statement.opening.toString(),
    closing: statement.closing.toString(),
    debitTotal: statement.debitTotal.toString(),
    creditTotal: statement.creditTotal.toString(),
    debitCount: statement.debitCount,
    creditCount: statement.creditCount,
    // ما بقي على كل دين (رصيد افتتاحي أو شحنة) بعد توزيع الدفعات على الأقدم أولاً
    openDebts: allocation.debts
      .filter((d) => d.remaining.gt(0))
      .map((d) => ({
        id: d.entry.id,
        kind: d.entry.kind,
        occurredAt: d.entry.occurredAt,
        shipment: d.entry.shipment ? { id: d.entry.shipment.id, number: d.entry.shipment.number } : null,
        remaining: d.remaining.toString(),
      })),
    unappliedCredit: allocation.unappliedCredit.toString(),
    // الكشف: من الأقدم للأحدث، مع الرصيد بعد كل حركة
    voidedCount,
    lines: shownLines.map(({ entry: e, debit, credit, balance }) => {
      const line = byId.get(e.id);
      return {
        id: e.id,
        kind: e.kind,
        occurredAt: e.occurredAt,
        debit: debit?.toString() ?? null,
        credit: credit?.toString() ?? null,
        // دفعة بلا محفظة = دُفعت من خارج المحل (D-143)
        walletName: e.wallet?.name ?? (e.kind === "PAYMENT" ? "خارج المحل" : null),
        paidAmount: e.paidAmount?.toString() ?? null,
        paidCurrencyCode: e.paidCurrencyCode,
        reference: e.reference,
        note: e.note,
        shipment: e.shipment
          ? { id: e.shipment.id, number: e.shipment.number, lineCount: e.shipment._count.lines }
          : null,
        createdBy: e.createdBy?.name ?? null,
        voided: e.voidedAt ? { at: e.voidedAt, by: e.voidedBy?.name ?? null, reason: e.voidReason } : null,
        balance: balance?.toString() ?? null,
        realizedFxUsd: line && !line.realizedFxUsd.isZero() ? line.realizedFxUsd.toString() : null,
      };
    }),
  };
}

// ---------- الكتابة ----------

async function rateOrThrow(currencyCode: string, at: Date): Promise<string> {
  const rate = await getRateAt(currencyCode, at);
  if (!rate)
    throw new SupplierError(`لا يوجد سعر صرف لـ ${currencyCode} في ذلك التاريخ. أدخليه من شاشة سعر الصرف أولاً.`);
  return rate;
}

export async function createSupplier(
  input: {
    name: string;
    country: string;
    currencyCode: string;
    phone: string | null;
    notes: string | null;
    opening: { amount: string; direction: "OWE" | "CREDIT"; at: Date } | null;
  },
  userId: string,
): Promise<string> {
  const currency = await prisma.currency.findUnique({ where: { code: input.currencyCode } });
  if (!currency?.isActive) throw new SupplierError("عملة غير متاحة.");
  const opening = input.opening;
  const rate = opening ? await rateOrThrow(input.currencyCode, opening.at) : null;

  return prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.create({
      data: {
        name: input.name,
        country: input.country,
        currencyCode: input.currencyCode,
        phone: input.phone,
        notes: input.notes,
      },
    });
    if (opening && rate) {
      const amount = opening.direction === "OWE" ? dec(opening.amount) : dec(opening.amount).neg();
      await tx.supplierLedgerEntry.create({
        data: {
          supplierId: supplier.id,
          kind: "OPENING_BALANCE",
          occurredAt: opening.at,
          amount: amount.toFixed(2),
          currencyCode: input.currencyCode,
          rateUsed: rate,
          amountUsd: roundMoney(toUsdExact(amount, rate)).toFixed(2),
          note: "رصيد افتتاحي",
          createdById: userId,
        },
      });
    }
    return supplier.id;
  });
}

/**
 * دفعة للمورد من محفظة. إن كانت عملة المحفظة غير عملة المورد يُسجَّل المبلغان:
 * ما خرج من المحفظة (بسعر صرف عملتها يوم الدفع) وما خُصم من حساب المورد.
 * بلا محفظة = «دُفع من خارج المحل» (المالك، D-143): ينقص دين المورد ولا تتأثر أي محفظة؛ عملة الدفع تُختار.
 * من الخزنة ← على الوردية المفتوحة (D-143).
 */
export async function recordPayment(
  input: {
    supplierId: string;
    walletId: string | null;
    /** عملة ما دُفع من خارج المحل (حين لا محفظة) */
    paidCurrencyCode?: string;
    paidAmount: string;
    supplierAmount: string | null;
    at: Date;
    reference: string | null;
    note: string | null;
  },
  userId: string,
  /** يرى أرصدة المحافظ (المالك، D-86): رسالة الرفض تذكر الرصيد المتاح */
  showBalance = false,
): Promise<void> {
  const [supplier, wallet] = await Promise.all([
    prisma.supplier.findFirst({ where: { id: input.supplierId, deletedAt: null } }),
    input.walletId ? prisma.wallet.findFirst({ where: { id: input.walletId, isActive: true } }) : null,
  ]);
  if (!supplier) throw new SupplierError("المورد غير موجود.");
  if (input.walletId && !wallet) throw new SupplierError("اختاري المحفظة.");
  const paidCurrency = wallet?.currencyCode ?? input.paidCurrencyCode;
  if (!paidCurrency) throw new SupplierError("اختاري عملة الدفع.");

  const sameCurrency = paidCurrency === supplier.currencyCode;
  if (!sameCurrency && !input.supplierAmount) {
    throw new SupplierError(`اكتبي المبلغ المخصوم من حساب المورد بـ ${supplier.currencyCode}.`);
  }
  const paidRate = await rateOrThrow(paidCurrency, input.at);
  const paidUsd = toUsdExact(input.paidAmount, paidRate);
  const supplierAmount = dec(sameCurrency ? input.paidAmount : input.supplierAmount!);
  // سعر عملة المورد الضمني لهذه الدفعة = ما خُصم ÷ ما دُفع بالدولار
  const rateUsed = sameCurrency ? dec(paidRate) : supplierAmount.div(paidUsd);

  const paid = dec(input.paidAmount);
  await prisma.$transaction(async (tx) => {
    let shiftId: string | null = null;
    if (wallet) {
      // D-132: لا تُسجَّل دفعة أكبر من رصيد المحفظة — الرصيد السالب يعني تمويلاً أو تحويلاً لم يُسجَّل
      const short = await coverageError(tx, wallet.id, paid, showBalance);
      if (short) throw new SupplierError(short);
      shiftId = await safeShiftFor(tx, wallet.id, input.at, (m) => new SupplierError(m));
    }
    await tx.supplierLedgerEntry.create({
      data: {
        supplierId: supplier.id,
        kind: "PAYMENT",
        occurredAt: input.at,
        amount: supplierAmount.neg().toFixed(2),
        currencyCode: supplier.currencyCode,
        rateUsed: rateUsed.toDecimalPlaces(6).toString(),
        amountUsd: roundMoney(paidUsd).neg().toFixed(2),
        walletId: wallet?.id ?? null,
        paidAmount: paid.toFixed(2),
        paidCurrencyCode: paidCurrency,
        paidRate,
        reference: input.reference,
        note: input.note,
        shiftId,
        createdById: userId,
      },
    });
  });
}

/** إلغاء حركة خاطئة (دفعة أو رصيد افتتاحي) — تبقى في الكشف مشطوبة مع السبب. */
export async function voidEntry(supplierId: string, entryId: string, reason: string, userId: string): Promise<void> {
  const entry = await prisma.supplierLedgerEntry.findFirst({ where: { id: entryId, supplierId, voidedAt: null } });
  if (!entry) throw new SupplierError("الحركة غير موجودة أو ملغاة.");
  if (entry.kind === "PURCHASE") throw new SupplierError("حركة الشحنة تُعدَّل من الشحنة نفسها.");
  await prisma.$transaction(async (tx) => {
    // من خزنة وردية مغلقة ← يعود المبلغ للوردية المفتوحة الآن (D-143)
    const voidShiftId = await voidShiftFor(tx, entry.shiftId);
    const updated = await tx.supplierLedgerEntry.updateMany({
      where: { id: entry.id, voidedAt: null },
      data: { voidedAt: new Date(), voidedById: userId, voidReason: reason, voidShiftId },
    });
    if (updated.count === 0) throw new SupplierError("الحركة غير موجودة أو ملغاة.");
  });
}
