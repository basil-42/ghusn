import { dec, type Decimal } from "./decimal";

/**
 * تقارير العملاء والمتجر (D-183) — دوال صافية بلا قاعدة بيانات.
 * الشراء = فاتورة محل لها عميل، أو طلب متجر مسلّم (بتاريخ التسليم كما في الأرباح والخسائر).
 */

/** العميل منقطع: اشترى مرتين على الأقل ولم يشترِ منذ هذه المدة (قرار باسل). */
export const LAPSED_DAYS = 90;
export const LAPSED_MIN_PURCHASES = 2;
/** الطلب المفتوح متأخر إذا مضى على إنشائه أكثر من هذا (قرار باسل). */
export const LATE_ORDER_HOURS = 48;

const DAY_MS = 86_400_000;

export interface PurchaseEvent {
  customerId: string;
  at: Date;
}

export interface BuyerStats {
  buyers: number;
  /** أول شراء له في الفترة */
  newCount: number;
  /** اشترى قبل الفترة أيضاً */
  returning: number;
  /** اشترى مرتين أو أكثر حتى نهاية الفترة (عائد، أو جديد اشترى مرتين فيها) */
  repeat: number;
  repeatRate: Decimal | null;
}

/**
 * المشترون في الفترة: جديد = أول شراء له (على الإطلاق) داخل الفترة، وإلا عائد.
 * `firstAt` أول شراء لكل عميل على الإطلاق، و`events` مشتريات الفترة فقط.
 */
export function buyerStats(
  events: readonly PurchaseEvent[],
  firstAt: ReadonlyMap<string, Date>,
  start: Date,
): BuyerStats {
  const counts = new Map<string, number>();
  for (const e of events) counts.set(e.customerId, (counts.get(e.customerId) ?? 0) + 1);
  let newCount = 0;
  let repeat = 0;
  for (const [id, n] of counts) {
    const first = firstAt.get(id);
    const isNew = !first || first.getTime() >= start.getTime();
    if (isNew) newCount += 1;
    if (!isNew || n >= 2) repeat += 1;
  }
  const buyers = counts.size;
  return {
    buyers,
    newCount,
    returning: buyers - newCount,
    repeat,
    repeatRate: buyers ? dec(repeat).div(buyers) : null,
  };
}

/** منقطع: مشترياته ≥ 2 وآخرها أقدم من المدة. */
export function isLapsed(purchases: number, lastAt: Date | null, now: Date, days = LAPSED_DAYS): boolean {
  if (purchases < LAPSED_MIN_PURCHASES || !lastAt) return false;
  return now.getTime() - lastAt.getTime() > days * DAY_MS;
}

/** الوسيط (لا يشوّهه طلب واحد شاذ)، أو null بلا قيم. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/** «3 ساعات»، «1.4 يوم»، «45 دقيقة» — مدة بالساعات. */
export function durationParts(hours: number): { value: string; unit: "minute" | "hour" | "day" } {
  if (hours < 1) return { value: String(Math.max(1, Math.round(hours * 60))), unit: "minute" };
  if (hours < 24)
    return { value: hours < 10 ? hours.toFixed(1).replace(/\.0$/, "") : String(Math.round(hours)), unit: "hour" };
  const days = hours / 24;
  return { value: days < 10 ? days.toFixed(1).replace(/\.0$/, "") : String(Math.round(days)), unit: "day" };
}

/** الطلب المفتوح (لم يُسلَّم ولم يُلغَ) متأخر إذا مضى على إنشائه أكثر من الحد. */
export function isLateOrder(status: string, createdAt: Date, now: Date, hours = LATE_ORDER_HOURS): boolean {
  if (status === "DELIVERED" || status === "CANCELLED") return false;
  return now.getTime() - createdAt.getTime() > hours * 3_600_000;
}

/** الحالات التي تعني أن الطلب تأكد (دُفع أو قُبل للتجهيز). */
export const CONFIRMED_STATUSES = [
  "CONFIRMED",
  "PREPARING",
  "AWAITING_PHOTO_APPROVAL",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;
