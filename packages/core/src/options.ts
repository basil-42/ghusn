import { normalizeArabic } from "./search";

/**
 * خيارات المنتجات (D-177): قيم معرّفة مرة واحدة (لون، حجم، مقاس) بالعربي والإنجليزي.
 * القاموس يقترح الإنجليزي للكلمات الشائعة عند إنشاء قيمة (والـ migration ملأ به القيم الأولى).
 */
export const OPTION_VALUE_KINDS = ["COLOR", "SIZE", "VOLUME"] as const;
export type OptionValueKind = (typeof OPTION_VALUE_KINDS)[number];

const COLORS: [string, string][] = [
  ["أحمر", "Red"],
  ["أحمر غامق", "Dark red"],
  ["عنابي", "Burgundy"],
  ["خمري", "Wine"],
  ["وردي", "Pink"],
  ["وردي فاتح", "Light pink"],
  ["بمبي", "Pink"],
  ["فوشي", "Fuchsia"],
  ["زهري", "Rose"],
  ["روز", "Rose"],
  ["أسود", "Black"],
  ["أبيض", "White"],
  ["رمادي", "Grey"],
  ["فضي", "Silver"],
  ["ذهبي", "Gold"],
  ["ذهبي وردي", "Rose gold"],
  ["روز جولد", "Rose gold"],
  ["نود", "Nude"],
  ["بيج", "Beige"],
  ["كريمي", "Cream"],
  ["أوف وايت", "Off-white"],
  ["عاجي", "Ivory"],
  ["بني", "Brown"],
  ["بني فاتح", "Light brown"],
  ["عسلي", "Honey"],
  ["كراميل", "Caramel"],
  ["شوكولاتة", "Chocolate"],
  ["موف", "Mauve"],
  ["بنفسجي", "Purple"],
  ["ليلكي", "Lilac"],
  ["أزرق", "Blue"],
  ["أزرق فاتح", "Light blue"],
  ["سماوي", "Sky blue"],
  ["كحلي", "Navy"],
  ["تركواز", "Turquoise"],
  ["أخضر", "Green"],
  ["أخضر فاتح", "Light green"],
  ["زيتي", "Olive"],
  ["مينت", "Mint"],
  ["أصفر", "Yellow"],
  ["برتقالي", "Orange"],
  ["مرجاني", "Coral"],
  ["كورال", "Coral"],
  ["خوخي", "Peach"],
  ["شفاف", "Clear"],
  ["متعدد الألوان", "Multicolour"],
  ["ملون", "Multicolour"],
];
const SIZES: [string, string][] = [
  ["صغير", "Small"],
  ["صغيرة", "Small"],
  ["متوسط", "Medium"],
  ["متوسطة", "Medium"],
  ["كبير", "Large"],
  ["كبيرة", "Large"],
  ["كبير جدا", "Extra large"],
  ["كبيرة جدا", "Extra large"],
  ["عائلي", "Family"],
  ["عائلية", "Family"],
  ["مقاس واحد", "One size"],
  ["فري سايز", "Free size"],
  ["أطفال", "Kids"],
];
const VOLUMES: [string, string][] = [
  ["صغير", "Small"],
  ["كبير", "Large"],
  ["عينة", "Sample"],
  ["تستر", "Tester"],
];

const DICTIONARY: Record<OptionValueKind, Map<string, string>> = {
  COLOR: new Map(COLORS.map(([ar, en]) => [normalizeArabic(ar), en])),
  SIZE: new Map(SIZES.map(([ar, en]) => [normalizeArabic(ar), en])),
  VOLUME: new Map(VOLUMES.map(([ar, en]) => [normalizeArabic(ar), en])),
};

/** القاموس كقائمة (لتوليد بيانات الـ migration والاختبارات). */
export function optionDictionary(kind: OptionValueKind): [string, string][] {
  return [...DICTIONARY[kind]];
}

/** مفتاح مقارنة القيم: «أحمر» و«احمر» و«أحمر » قيمة واحدة. */
export function optionKey(name: string): string {
  return normalizeArabic(name);
}

const UNITS: [RegExp, string][] = [
  [/\s*(مل|ملل|مليلتر)$/, " ml"],
  [/\s*(غ|غم|جم|جرام|غرام)$/, " g"],
  [/\s*(لتر|ل)$/, " L"],
  [/\s*(سم)$/, " cm"],
];

/**
 * اقتراح الاسم الإنجليزي: النص اللاتيني والأرقام كما هي (S، 50ml)، والأرقام مع وحدة عربية تُحوَّل
 * («100 مل» ← «100 ml»)، وإلا من القاموس. null = لا اقتراح (تظهر في «بلا إنجليزي»).
 */
export function suggestOptionEn(kind: OptionValueKind, nameAr: string): string | null {
  const name = normalizeArabic(nameAr);
  if (!name) return null;
  if (!/[؀-ۿ]/.test(name)) return nameAr.trim().replace(/\s+/g, " ");
  const numeric = /^(\d+(?:[.,]\d+)?)(.*)$/.exec(name);
  if (numeric) {
    const amount = numeric[1] ?? "";
    const rest = numeric[2] ?? "";
    for (const [re, unit] of UNITS) if (rest.replace(re, "") === "" && re.test(rest)) return `${amount}${unit}`;
  }
  return DICTIONARY[kind].get(name) ?? null;
}
