import { variantLabel } from "@ghusn/core";

/**
 * اسم الصنف بلغة المتجر (D-177): الإنجليزي من قيمة الخيار، وإلا النص العربي المحفوظ مع الصنف.
 * نفس ترتيب variantLabel: «100ml · أحمر · L».
 */
const nameSelect = { select: { nameAr: true, nameEn: true } } as const;

export const variantOptionInclude = {
  sizeValue: nameSelect,
  colorValue: nameSelect,
  volumeValue: nameSelect,
} as const;

type Named = { nameEn: string | null } | null | undefined;

export function storeVariantLabel(
  locale: string,
  v: {
    size: string | null;
    color: string | null;
    volume: string | null;
    sizeValue?: Named;
    colorValue?: Named;
    volumeValue?: Named;
  },
): string {
  if (locale !== "en") return variantLabel(v);
  return variantLabel({
    volume: v.volumeValue?.nameEn || v.volume,
    color: v.colorValue?.nameEn || v.color,
    size: v.sizeValue?.nameEn || v.size,
  });
}
