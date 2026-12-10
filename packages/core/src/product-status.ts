import { dec, type DecimalInput } from "./decimal";

/**
 * حالة المنتج في قائمة الإدارة (D-201): الكمية مجموع متغيراته النشطة، و«قليل» عند حد النفاد
 * (حد المنتج إن ضُبط، وإلا الحد العام في الضبط). مواد التغليف لا تُحسب لها حالة مخزون.
 */
export type ProductStockState = "OUT" | "LOW" | "OK";

export function productStockState(totalQty: DecimalInput, threshold: DecimalInput): ProductStockState {
  const qty = dec(totalQty);
  if (qty.lte(0)) return "OUT";
  return qty.lte(dec(threshold)) ? "LOW" : "OK";
}

/** نطاق سعر البيع من أسعار المتغيرات النشطة؛ `missing` إن كان أحدها بلا سعر. */
export function priceRange(prices: readonly (DecimalInput | null | undefined)[]): {
  min: string | null;
  max: string | null;
  missing: boolean;
} {
  const set = prices.filter((p): p is DecimalInput => p !== null && p !== undefined).map((p) => dec(p));
  const missing = set.length < prices.length;
  if (!set.length) return { min: null, max: null, missing };
  const min = set.reduce((a, b) => (b.lt(a) ? b : a));
  const max = set.reduce((a, b) => (b.gt(a) ? b : a));
  return { min: min.toString(), max: max.toString(), missing };
}
