import { dec, type DecimalInput } from "./decimal";

/**
 * «تحتاج مراجعة» في المخزون (D-203): أخطاء تكلّف مالاً تُكتشف قبل البيع. تُحسب عند العرض ولا تُخزَّن.
 * LOSS: سعر البيع بالدولار (بسعر اليوم) أقل من متوسط التكلفة. LOW_MARGIN: يربح لكن تحت الحد الأدنى للهامش.
 * NO_COST: عليه رصيد ومتوسط تكلفته صفر. ODD_PRICE: سعره أقل من عُشر أعلى سعر بين متغيرات المنتج نفسه.
 * NEGATIVE: رصيد سالب (بيع دون اتصال، D-63).
 */
export type StockReviewFlag = "LOSS" | "LOW_MARGIN" | "NO_COST" | "ODD_PRICE" | "NEGATIVE";

/** المالية تحتاج رؤية التكلفة؛ الباقي لكل من يرى المخزون. */
export const FINANCIAL_REVIEW_FLAGS: readonly StockReviewFlag[] = ["LOSS", "LOW_MARGIN", "NO_COST"];

/** «سعر شاذ» = أقل من هذا الجزء من أعلى سعر بين المتغيرات. */
export const ODD_PRICE_RATIO = "0.1";

export interface StockReviewInput {
  qty: DecimalInput;
  avgCostUsd: DecimalInput;
  priceSdg: DecimalInput | null;
  /** سعر صرف اليوم (جنيه لكل دولار)؛ بلا سعر لا تُحسب الخسارة والهامش */
  sdgPerUsd: DecimalInput | null;
  /** الحد الأدنى للهامش (المنتج أو قسمه)، كسر مثل 0.25 */
  minMargin: DecimalInput;
  /** أعلى سعر بين متغيرات المنتج النشطة (يشمل هذا المتغير) */
  maxSiblingPriceSdg: DecimalInput | null;
}

export function stockReviewFlags(i: StockReviewInput): StockReviewFlag[] {
  const flags: StockReviewFlag[] = [];
  const qty = dec(i.qty);
  const cost = dec(i.avgCostUsd);
  if (qty.lt(0)) flags.push("NEGATIVE");
  if (qty.gt(0) && cost.lte(0)) flags.push("NO_COST");
  const price = i.priceSdg === null ? null : dec(i.priceSdg);
  if (price && price.gt(0) && i.sdgPerUsd !== null && dec(i.sdgPerUsd).gt(0) && cost.gt(0)) {
    const priceUsd = price.div(i.sdgPerUsd);
    if (priceUsd.lt(cost)) flags.push("LOSS");
    else if (priceUsd.minus(cost).div(priceUsd).lt(i.minMargin)) flags.push("LOW_MARGIN");
  }
  if (
    price &&
    price.gt(0) &&
    i.maxSiblingPriceSdg !== null &&
    price.lt(dec(i.maxSiblingPriceSdg).mul(ODD_PRICE_RATIO))
  ) {
    flags.push("ODD_PRICE");
  }
  return flags;
}
