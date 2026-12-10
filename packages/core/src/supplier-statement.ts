import { dec, type Decimal, type DecimalInput } from "./decimal";

/**
 * كشف حساب المورد لفترة، وتوزيع الدفعات على الشحنات (D-204).
 *
 * المبالغ بعملة المورد وبإشارتها في الحساب: موجب = علينا للمورد (شراء، رصيد افتتاحي)، سالب = دفعنا.
 * الحركات الملغاة لا تدخل أي رصيد ولا مجموع؛ تظهر في الكشف فقط إن طُلبت.
 */

export interface StatementEntry {
  occurredAt: Date;
  /** بعملة المورد وبإشارة: + علينا، − دفعنا */
  amount: DecimalInput;
  voided: boolean;
}

export interface StatementLine<T> {
  entry: T;
  /** ما أُضيف علينا (موجب) — null إن كانت دفعة */
  debit: Decimal | null;
  /** ما دفعناه (موجب) — null إن كانت شراء */
  credit: Decimal | null;
  /** الرصيد بعد الحركة — null للملغاة */
  balance: Decimal | null;
}

export interface SupplierStatement<T> {
  /** الرصيد قبل بداية الفترة */
  opening: Decimal;
  lines: StatementLine<T>[];
  debitTotal: Decimal;
  creditTotal: Decimal;
  /** عدد الحركات السارية في الفترة */
  debitCount: number;
  creditCount: number;
  closing: Decimal;
}

/**
 * يبني الكشف من الحركات مرتبة من الأقدم للأحدث. الفترة [start, end) — null = بلا حد.
 * الحركة الملغاة تظهر بلا رصيد إن كان includeVoided، وإلا تُحذف.
 */
export function supplierStatement<T extends StatementEntry>(
  entries: readonly T[],
  range: { start: Date | null; end: Date | null },
  includeVoided = false,
): SupplierStatement<T> {
  const inRange = (e: T) =>
    (range.start === null || e.occurredAt >= range.start) && (range.end === null || e.occurredAt < range.end);
  const opening = entries
    .filter((e) => !e.voided && range.start !== null && e.occurredAt < range.start)
    .reduce((s, e) => s.plus(dec(e.amount)), dec(0));
  let balance = opening;
  let debitTotal = dec(0);
  let creditTotal = dec(0);
  let debitCount = 0;
  let creditCount = 0;
  const lines: StatementLine<T>[] = [];

  for (const e of entries) {
    if (!inRange(e)) continue;
    const a = dec(e.amount);
    const debit = a.gt(0) ? a : null;
    const credit = a.lt(0) ? a.neg() : null;
    if (e.voided) {
      if (includeVoided) lines.push({ entry: e, debit, credit, balance: null });
      continue;
    }
    balance = balance.plus(a);
    if (debit) {
      debitTotal = debitTotal.plus(debit);
      debitCount += 1;
    }
    if (credit) {
      creditTotal = creditTotal.plus(credit);
      creditCount += 1;
    }
    lines.push({ entry: e, debit, credit, balance });
  }

  return {
    opening,
    lines,
    debitTotal,
    creditTotal,
    debitCount,
    creditCount,
    closing: opening.plus(debitTotal).minus(creditTotal),
  };
}

export interface AllocationEntry {
  amount: DecimalInput;
}

export interface AllocatedDebt<T> {
  entry: T;
  amount: Decimal;
  paid: Decimal;
  remaining: Decimal;
}

/**
 * توزيع الدفعات على الديون من الأقدم أولاً (D-204): كل ما دفعناه للمورد (والرصيد الافتتاحي السالب)
 * يسدّد ديونه بترتيبها — الرصيد الافتتاحي ثم الشحنات من الأقدم. لا يُخزَّن؛ يُشتق من الحركات السارية،
 * فإلغاء دفعة أو شحنة يعيد التوزيع تلقائياً. مجموع المتبقي = الرصيد إن كان موجباً.
 */
export function allocateSupplierPayments<T extends AllocationEntry>(
  activeEntries: readonly T[],
): { debts: AllocatedDebt<T>[]; unappliedCredit: Decimal } {
  let pool = activeEntries.reduce((s, e) => (dec(e.amount).lt(0) ? s.plus(dec(e.amount).neg()) : s), dec(0));
  const debts: AllocatedDebt<T>[] = [];
  for (const e of activeEntries) {
    const amount = dec(e.amount);
    if (!amount.gt(0)) continue;
    const paid = pool.gte(amount) ? amount : pool;
    pool = pool.minus(paid);
    debts.push({ entry: e, amount, paid, remaining: amount.minus(paid) });
  }
  return { debts, unappliedCredit: pool };
}
