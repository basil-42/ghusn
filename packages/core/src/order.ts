import { dec, type Decimal, type DecimalInput } from "./decimal";
import { CoreError } from "./errors";

/**
 * دورة حياة الطلب (customer-journey §2، D-60). الانتقال يمر بدالة واحدة في التطبيق تتحقق من هذا
 * الجدول وتكتب السجل. الحجز: من الإنشاء حتى بدء التجهيز؛ عند التجهيز يُخصم المخزون فعلياً.
 */

export const ORDER_STATUSES = [
  // حجز مؤقت مخفي (D-187): «متابعة للدفع» في إتمام الطلب — ليس طلباً بعد حتى يُرفق الإشعار
  "HOLD",
  "NEW",
  "AWAITING_PAYMENT",
  "PAYMENT_REVIEW",
  "CONFIRMED",
  "PREPARING",
  "AWAITING_PHOTO_APPROVAL",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  // يصير طلباً بإرفاق الإشعار فقط؛ غير المكتمل يبقى حتى يُحذف بعد 30 يوماً
  HOLD: ["PAYMENT_REVIEW"],
  NEW: ["CONFIRMED", "AWAITING_PAYMENT", "CANCELLED"],
  AWAITING_PAYMENT: ["PAYMENT_REVIEW", "CANCELLED"],
  PAYMENT_REVIEW: ["CONFIRMED", "AWAITING_PAYMENT", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  // ملغاة (D-99): لا يدخلها طلب جديد؛ تبقى في قاعدة البيانات ومخرجها فقط لأي طلب قديم عالق فيها
  AWAITING_PHOTO_APPROVAL: ["READY", "CANCELLED"],
  READY: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  // تعذّر التسليم ← يعود جاهزاً بموعد جديد؛ رفض الاستلام ← إلغاء ويعود للمخزون
  OUT_FOR_DELIVERY: ["DELIVERED", "READY", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

/** الحالات التي تحجز المخزون (قبل الخصم الفعلي عند التجهيز). */
export const RESERVING_STATUSES = [
  "NEW",
  "AWAITING_PAYMENT",
  "PAYMENT_REVIEW",
  "CONFIRMED",
] as const satisfies readonly OrderStatus[];

/** بعد بدء التجهيز خرج المخزون فعلاً: الإلغاء يعيده، وهو إجراء المديرة/المالك بسبب مكتوب. */
export const STOCK_OUT_STATUSES = [
  "PREPARING",
  "AWAITING_PHOTO_APPROVAL",
  "READY",
  "OUT_FOR_DELIVERY",
] as const satisfies readonly OrderStatus[];

export function nextStatuses(from: OrderStatus): readonly OrderStatus[] {
  return TRANSITIONS[from];
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export type Fulfillment = "DELIVERY" | "PICKUP";
export type OrderPaymentMethod = "COD" | "IN_SHOP" | "BANKAK";

/** مراحل الدفع المسبق — لطلبات بنكك فقط (D-90). */
const PAYMENT_STAGES: readonly OrderStatus[] = ["AWAITING_PAYMENT", "PAYMENT_REVIEW"];

/**
 * التحقق الكامل من الانتقال مع طريقة الاستلام والدفع: «مع شركة التوصيل» للتوصيل فقط، و«تم التسليم»
 * من «جاهز» مباشرة للاستلام من المحل فقط (التوصيل يمر بشركة التوصيل). طلب بنكك لا يُؤكَّد إلا بمراجعة
 * الإشعار، والدفع عند الاستلام/في المحل لا يمر بمراحل الدفع المسبق.
 */
export function assertTransition(
  from: OrderStatus,
  to: OrderStatus,
  order: { fulfillment: Fulfillment; payment: OrderPaymentMethod },
): void {
  const { fulfillment, payment } = order;
  const bankak = payment === "BANKAK";
  const ok =
    canTransition(from, to) &&
    !(to === "OUT_FOR_DELIVERY" && fulfillment !== "DELIVERY") &&
    !(from === "READY" && to === "DELIVERED" && fulfillment !== "PICKUP") &&
    !(bankak && from === "NEW" && to === "CONFIRMED") &&
    !(!bankak && PAYMENT_STAGES.includes(to));
  if (!ok) {
    throw new CoreError("INVALID_TRANSITION", `Order cannot go from ${from} to ${to} (${fulfillment}, ${payment})`);
  }
}

/** نص بطاقة الإهداء (customer-journey §3). */
export const CARD_MESSAGE_MAX = 150;

/** بعد رفض إشعار بنكك: يبقى للعميل 12 ساعة على الأقل لإرسال إشعار صحيح (D-90). */
export const PAYMENT_WINDOW_HOURS = 24;
export const PAYMENT_RETRY_HOURS = 12;

/** موعد انتهاء مهلة الدفع بعد رفض الإشعار: الأبعد من المهلة الأصلية و«الآن + 12 ساعة». */
export function paymentDueAfterRejection(currentDue: Date | null, now: Date): Date {
  const retry = new Date(now.getTime() + PAYMENT_RETRY_HOURS * 3_600_000);
  return currentDue && currentDue > retry ? currentDue : retry;
}

export const isStockOut = (s: OrderStatus) => (STOCK_OUT_STATUSES as readonly OrderStatus[]).includes(s);
export const isReserving = (s: OrderStatus) => (RESERVING_STATUSES as readonly OrderStatus[]).includes(s);

/**
 * الحجز المؤقت (D-187): ساعة من «متابعة للدفع» تثبّت السعر والأصناف، ولا يظهر للمحل ولا يرنّ.
 * يحجز المخزون ما دام داخل المدة فقط؛ وغير المكتمل يُحذف بعد 30 يوماً.
 */
export const HOLD_MINUTES = 60;
export const HOLD_PURGE_DAYS = 30;

/** الحجز المؤقت ما زال سارياً (يحجز المخزون ويقبل الإشعار). */
export function isActiveHold(status: OrderStatus, paymentDueAt: Date | null, now: Date): boolean {
  return status === "HOLD" && !!paymentDueAt && paymentDueAt.getTime() > now.getTime();
}

/** المتاح للبيع أونلاين = الرصيد − المحجوز لطلبات لم يبدأ تجهيزها (لا يقل عن صفر). */
export function availableQty(stockQty: DecimalInput, reservedQty: DecimalInput): Decimal {
  const a = dec(stockQty).minus(reservedQty);
  return a.gt(0) ? a : dec(0);
}

export interface OrderLineInput {
  key: string;
  qty: DecimalInput;
  unitPriceSdg: DecimalInput;
}

/**
 * إجمالي الطلب بالجنيه من أسعار الخادم (لا يُوثق بمجموع المتصفح). بلا خصم في المتجر حالياً.
 * خدمة التغليف (D-91) تُضاف بعد مجموع الأصناف.
 */
export function orderTotals(lines: readonly OrderLineInput[], wrapPriceSdg: DecimalInput = 0) {
  if (lines.length === 0) throw new CoreError("EMPTY_CART", "Order has no lines");
  const out = lines.map((l) => {
    const qty = dec(l.qty);
    if (!qty.isInteger() || qty.lte(0)) throw new CoreError("INVALID_QUANTITY", "Quantity must be a positive integer");
    const unit = dec(l.unitPriceSdg);
    if (unit.lte(0)) throw new CoreError("INVALID_AMOUNT", "Unit price must be > 0");
    return { key: l.key, qty, unitPriceSdg: unit, lineTotalSdg: qty.mul(unit) };
  });
  const subtotalSdg = out.reduce((a, l) => a.plus(l.lineTotalSdg), dec(0));
  const wrap = dec(wrapPriceSdg);
  if (wrap.lt(0)) throw new CoreError("INVALID_AMOUNT", "Wrap price must be >= 0");
  return { lines: out, subtotalSdg, wrapPriceSdg: wrap, totalSdg: subtotalSdg.plus(wrap) };
}

/**
 * الإجراء الجماعي المسموح لطلب (D-124): الخطوة التالية العادية التي لا تحتاج سبباً ولا مراجعة ولا اختيار
 * طريقة قبض. غيرها (الإلغاء، مراجعة بنكك، تسليم الاستلام من المحل، تعذّر التسليم) فردي من صفحة الطلب.
 */
export function bulkTarget(order: {
  status: OrderStatus;
  fulfillment: Fulfillment;
  payment: OrderPaymentMethod;
}): OrderStatus | null {
  switch (order.status) {
    case "NEW":
      return order.payment === "BANKAK" ? null : "CONFIRMED";
    case "CONFIRMED":
      return "PREPARING";
    case "PREPARING":
    case "AWAITING_PHOTO_APPROVAL":
      return "READY";
    case "READY":
      return order.fulfillment === "DELIVERY" ? "OUT_FOR_DELIVERY" : null;
    case "OUT_FOR_DELIVERY":
      return "DELIVERED";
    default:
      return null;
  }
}
