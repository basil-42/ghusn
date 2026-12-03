/**
 * أيقونات المناسبات (D-178): تظهر في دائرة المناسبة حين لا توجد صورة مرفوعة (الصورة أولاً، D-168).
 * المحفوظ في قاعدة البيانات اسم الأيقونة فقط؛ الشكل والألوان في OccasionIcon فيتغير الأسلوب كله من مكان واحد.
 */
export const OCCASION_ICONS = [
  { key: "birthday", label: "كعكة" },
  { key: "wedding", label: "خاتمان" },
  { key: "graduation", label: "قبعة تخرج" },
  { key: "newborn", label: "خشخيشة" },
  { key: "mother", label: "قلب وغصن" },
  { key: "love", label: "قلبان" },
  { key: "gift", label: "هدية" },
] as const;

export type OccasionIconKey = (typeof OCCASION_ICONS)[number]["key"];

export const isOccasionIcon = (v: unknown): v is OccasionIconKey => OCCASION_ICONS.some((i) => i.key === v);

// المناسبات التي لم تُختر لها أيقونة: من الرابط أو الاسم
const GUESS: [RegExp, OccasionIconKey][] = [
  [/birthday|ميلاد/, "birthday"],
  [/wedding|bride|زواج|زفاف|عروس|شيلة|خطوبة/, "wedding"],
  [/graduat|تخرج|نجاح/, "graduation"],
  [/baby|newborn|born|مولود|ولادة|سماية/, "newborn"],
  [/mother|mom|الأم|الام/, "mother"],
  [/valentine|love|الحب/, "love"],
];

export function occasionIconFor(o: { icon: string | null; slug: string; nameAr: string }): OccasionIconKey {
  if (isOccasionIcon(o.icon)) return o.icon;
  const text = `${o.slug} ${o.nameAr}`.toLowerCase();
  return GUESS.find(([re]) => re.test(text))?.[1] ?? "gift";
}
