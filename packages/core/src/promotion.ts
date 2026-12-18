import { dec, type Decimal, type DecimalInput } from "./decimal";
import { CoreError } from "./errors";
import { ceilToStep, priceStepFor } from "./pricing";

/**
 * العروض والتخفيضات (D-212). العرض نسبة لا سعر ثابت (سعر الجنيه يتغير)، والسعر بعد العرض يُقرَّب
 * للأعلى بخطوات التسعير نفسها. لا تراكم: أكبر نسبة تنطبق على الصنف فقط. والصنف الذي يصير سعره
 * تحت تكلفته يُستثنى تلقائياً.
 */

export const PROMO_MIN_PERCENT = 1;
export const PROMO_MAX_PERCENT = 90;
/** تحت هذا الهامش بعد العرض: تنبيه عند الإنشاء (الحفظ مسموح). */
export const PROMO_WARN_MARGIN = "0.15";

export type PromotionStatus = "scheduled" | "active" | "ended" | "stopped";

export interface PromotionWindow {
  startsAt: Date;
  endsAt: Date;
  stoppedAt: Date | null;
}

export function promotionStatus(p: PromotionWindow, now: Date = new Date()): PromotionStatus {
  if (p.stoppedAt && p.stoppedAt <= now) return "stopped";
  if (now < p.startsAt) return "scheduled";
  if (now >= p.endsAt) return "ended";
  return "active";
}

export interface PromotionTarget {
  scope: "ALL" | "CATEGORY" | "PRODUCTS";
  categoryIds: readonly string[];
  productIds: readonly string[];
}

/** هل يشمل العرض هذا المنتج؟ */
export function promotionCovers(p: PromotionTarget, item: { productId: string; categoryId: string }): boolean {
  if (p.scope === "ALL") return true;
  if (p.scope === "CATEGORY") return p.categoryIds.includes(item.categoryId);
  return p.productIds.includes(item.productId);
}

/** سعر الوحدة بعد العرض: مقرّب للأعلى بخطوة التسعير، ولا يتجاوز السعر الأصلي. */
export function promoUnitPrice(listPriceSdg: DecimalInput, percent: DecimalInput): Decimal {
  const list = dec(listPriceSdg);
  const p = dec(percent);
  if (p.lt(PROMO_MIN_PERCENT) || p.gt(PROMO_MAX_PERCENT)) {
    throw new CoreError("INVALID_AMOUNT", `Promotion percent must be ${PROMO_MIN_PERCENT}..${PROMO_MAX_PERCENT}`);
  }
  if (list.lte(0)) return list;
  const raw = list.mul(dec(100).minus(p)).div(100);
  const rounded = ceilToStep(raw, priceStepFor(raw));
  return rounded.gt(list) ? list : rounded;
}

/** هامش الربح بعد العرض (من سعر البيع)؛ بلا تكلفة معروفة: null. */
export function promoMargin(input: {
  promoPriceSdg: DecimalInput;
  avgCostUsd: DecimalInput;
  sdgPerUsd: DecimalInput;
}): Decimal | null {
  const cost = dec(input.avgCostUsd);
  const rate = dec(input.sdgPerUsd);
  const price = dec(input.promoPriceSdg);
  if (!cost.gt(0) || !rate.gt(0) || !price.gt(0)) return null;
  const priceUsd = price.div(rate);
  return priceUsd.minus(cost).div(priceUsd);
}

export interface PromoCandidate {
  id: string;
  percent: DecimalInput;
}

export interface AppliedPromotion {
  id: string;
  percent: Decimal;
  unitPriceSdg: Decimal;
  listPriceSdg: Decimal;
}

/**
 * العرض المطبَّق على صنف: أكبر نسبة بين العروض التي تشمله، ثم يُستثنى إن صار السعر تحت التكلفة
 * (حينها لا عرض — لا يُجرَّب عرض أصغر، حتى لا يتفاجأ العميل بنسبة أخرى). null = بلا عرض.
 */
export function applyPromotion(input: {
  listPriceSdg: DecimalInput;
  candidates: readonly PromoCandidate[];
  avgCostUsd: DecimalInput;
  sdgPerUsd: DecimalInput;
}): AppliedPromotion | null {
  const list = dec(input.listPriceSdg);
  if (!list.gt(0) || input.candidates.length === 0) return null;
  const best = [...input.candidates].sort(
    (a, b) => dec(b.percent).comparedTo(dec(a.percent)) || a.id.localeCompare(b.id),
  )[0];
  if (!best) return null;
  const price = promoUnitPrice(list, best.percent);
  if (!price.lt(list)) return null;
  const margin = promoMargin({ promoPriceSdg: price, avgCostUsd: input.avgCostUsd, sdgPerUsd: input.sdgPerUsd });
  if (margin !== null && margin.lt(0)) return null;
  return { id: best.id, percent: dec(best.percent), unitPriceSdg: price, listPriceSdg: list };
}

const WRAP_RANK = { SMALL: 1, MEDIUM: 2, LARGE: 3 } as const;
export type FreeWrapSize = keyof typeof WRAP_RANK;

export interface FreeWrapRule {
  id: string;
  minTotalSdg: DecimalInput;
  maxWrapSize: FreeWrapSize;
}

/**
 * التغليف المجاني فوق مبلغ (D-212): للمستوى «عادي» فقط، والقطع بحجم الحد أو أصغر مجانية — الأكبر
 * والمستوى «فاخر» بسعرهما. المبلغ = مجموع الأصناف بعد العروض. يُرجع المبلغ المُعفى (0 = لا إعفاء).
 */
export function freeWrapDiscount(input: {
  rule: FreeWrapRule | null;
  tier: "REGULAR" | "PREMIUM";
  subtotalSdg: DecimalInput;
  lines: readonly { size: FreeWrapSize; lineTotalSdg: DecimalInput }[];
}): Decimal {
  const { rule } = input;
  if (!rule || input.tier !== "REGULAR" || dec(input.subtotalSdg).lt(rule.minTotalSdg)) return dec(0);
  return input.lines
    .filter((l) => WRAP_RANK[l.size] <= WRAP_RANK[rule.maxWrapSize])
    .reduce((a, l) => a.plus(l.lineTotalSdg), dec(0));
}

/** كم يُضاف للسلة حتى يصبح التغليف مجانياً (0 = تحقق). */
export function freeWrapRemaining(rule: Pick<FreeWrapRule, "minTotalSdg">, subtotalSdg: DecimalInput): Decimal {
  const left = dec(rule.minTotalSdg).minus(subtotalSdg);
  return left.gt(0) ? left : dec(0);
}
