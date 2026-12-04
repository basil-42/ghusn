import { dec, type Decimal, type DecimalInput } from "./decimal";

/**
 * تقرير المخزون (D-184) — دوال صافية: شرائح العمر، الصلاحية القريبة، الدوران وأيام التغطية.
 * الحدود بقرار باسل (توصيات التصور).
 */

export const AGE_BUCKETS = [
  { key: "0-30", label: "0–30 يوماً", maxDays: 30 },
  { key: "31-90", label: "31–90 يوماً", maxDays: 90 },
  { key: "91-180", label: "91–180 يوماً", maxDays: 180 },
  { key: "180+", label: "أكثر من 180 يوماً", maxDays: Number.POSITIVE_INFINITY },
] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number]["key"];

/** تنبيه الصلاحية: دفعات تنتهي خلال هذه المدة (أو انتهت). */
export const EXPIRY_SOON_DAYS = 60;
/** تخمة: القسم يكفي أكثر من هذا بمعدل البيع الحالي. */
export const OVERSTOCK_DAYS = 180;
/** نافذة الدوران: مبيعات آخر 90 يوماً. */
export const TURNOVER_WINDOW_DAYS = 90;

const DAY_MS = 86_400_000;

/** عمر الدفعة بالأيام الكاملة منذ الاستلام. */
export function ageDays(receivedAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - receivedAt.getTime()) / DAY_MS));
}

export function ageBucket(receivedAt: Date, now: Date): AgeBucket {
  const days = ageDays(receivedAt, now);
  return AGE_BUCKETS.find((b) => days <= b.maxDays)?.key ?? "180+";
}

/** تنتهي صلاحيتها خلال المدة (المنتهية فعلاً تُحسب أيضاً). */
export function expiresSoon(expiresAt: Date | null, now: Date, days = EXPIRY_SOON_DAYS): boolean {
  return !!expiresAt && expiresAt.getTime() <= now.getTime() + days * DAY_MS;
}

/**
 * الدوران السنوي = تكلفة المباع في النافذة ÷ قيمة المخزون بالتكلفة × (365 ÷ أيام النافذة).
 * null بلا مخزون.
 */
export function annualTurnover(
  cogsUsd: DecimalInput,
  stockUsd: DecimalInput,
  windowDays = TURNOVER_WINDOW_DAYS,
): Decimal | null {
  const stock = dec(stockUsd);
  if (stock.lte(0) || windowDays <= 0) return null;
  return dec(cogsUsd).div(stock).mul(365).div(windowDays);
}

/** أيام التغطية = قيمة المخزون ÷ متوسط تكلفة المباع يومياً؛ null إن لم يُبع شيء. */
export function coverDays(
  stockUsd: DecimalInput,
  cogsUsd: DecimalInput,
  windowDays = TURNOVER_WINDOW_DAYS,
): Decimal | null {
  const cogs = dec(cogsUsd);
  if (cogs.lte(0) || windowDays <= 0) return null;
  return dec(stockUsd).div(cogs.div(windowDays));
}

export type StockFlag = "reorder" | "overstock" | "unsold" | null;

/**
 * «اطلب» إن قلّت التغطية عن مدة وصول الشحنة، و«لا تشترِ الآن» إن زادت عن حد التخمة،
 * و«لم يُبع» إن كان له مخزون ولم يُبع منه شيء في النافذة.
 */
export function stockFlag(
  cover: Decimal | null,
  stockUsd: DecimalInput,
  leadDays: number,
  overstock = OVERSTOCK_DAYS,
): StockFlag {
  if (cover === null) return dec(stockUsd).gt(0) ? "unsold" : null;
  if (cover.lt(leadDays)) return "reorder";
  if (cover.gt(overstock)) return "overstock";
  return null;
}
