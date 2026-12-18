import type { BannerTextSide } from "@ghusn/db";

/**
 * جهة كلام البانر (D-155) مادية — يمين أو يسار الصورة — لأن الصورة لا تنعكس مع اللغة.
 * تُرجع هل تلك الجهة هي «بداية» السطر في اتجاه الصفحة، لنختار بين خصائص start و end.
 */
export function textAtStart(side: BannerTextSide, rtl: boolean): boolean {
  return (side === "RIGHT") === rtl;
}

/**
 * تظليل جهة الكلام (D-214): أخضر صافٍ خلف الكلام ثم انتقال قصير متدرّج (smoothstep) ينتهي قبل منتصف الصورة.
 * التدرج الخطي الطويل بأخضر شفاف فوق صورة فاتحة يصنع حزمة رمادية وحدّاً ظاهراً — هذا يتجنبهما.
 * `direction` جهة الامتداد في CSS («to left» = يبدأ من اليمين). الألوان من رمز forest.
 */
export function textScrim(direction: "to left" | "to right" | "to top", solidUntil: number, fadeTo: number): string {
  const steps = 8;
  const stops = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const alpha = 0.95 * (1 - t * t * (3 - 2 * t));
    const pos = solidUntil + (fadeTo - solidUntil) * t;
    return `color-mix(in srgb, var(--color-forest) ${(alpha * 100).toFixed(1)}%, transparent) ${pos.toFixed(1)}%`;
  });
  return `linear-gradient(${direction}, color-mix(in srgb, var(--color-forest) 95%, transparent) 0%, ${stops.join(", ")})`;
}
