import type { BannerTextSide } from "@ghusn/db";

/**
 * جهة كلام البانر (D-155) مادية — يمين أو يسار الصورة — لأن الصورة لا تنعكس مع اللغة.
 * تُرجع هل تلك الجهة هي «بداية» السطر في اتجاه الصفحة، لنختار بين خصائص start و end.
 */
export function textAtStart(side: BannerTextSide, rtl: boolean): boolean {
  return (side === "RIGHT") === rtl;
}

/**
 * تظليل جهة الكلام (D-214، عُدّل بقرار باسل «أ»): تدرج خطي منتظم على كامل العرض — أخضر 92% عند جهة
 * الكلام ويخفّ بنفس المعدل حتى الشفافية عند الطرف المقابل، بلا حدّ ولا منطقة صافية.
 * `direction` جهة الامتداد في CSS («to left» = يبدأ من اليمين). اللون من رمز forest.
 */
export function textScrim(direction: "to left" | "to right" | "to top"): string {
  return `linear-gradient(${direction}, color-mix(in srgb, var(--color-forest) 92%, transparent) 0%, transparent 100%)`;
}
