import { normalizeArabic } from "./search";

/** دولة في قائمة مفتاح الهاتف: الرمز والمفتاح والاسم بلغة الواجهة وبالإنجليزية. */
export interface PhoneCountryOption {
  code: string;
  dial: string;
  name: string;
  en: string;
}

/** أسماء شائعة لا تطابق الاسم الرسمي («بريطانيا» ليست في «المملكة المتحدة»). */
const ALIASES: Record<string, string[]> = {
  GB: ["بريطانيا", "انجلترا", "uk", "england", "britain"],
  US: ["امريكا", "usa", "america"],
  AE: ["uae", "emirates", "دبي"],
  SA: ["ksa", "saudi"],
  QA: ["الدوحه"],
  SD: ["الخرطوم"],
  SS: ["جوبا"],
  KR: ["korea"],
  NL: ["holland"],
};

/** الدولة الرئيسية لكل مفتاح مشترك — تظهر أولاً عند البحث بالمفتاح (+44، +1، +7). */
const MAIN_FOR_DIAL: Record<string, string> = {
  "1": "US",
  "7": "RU",
  "39": "IT",
  "44": "GB",
  "47": "NO",
  "61": "AU",
  "212": "MA",
  "262": "RE",
  "290": "SH",
  "358": "FI",
  "590": "GP",
  "599": "CW",
};

/**
 * بحث قائمة مفتاح الدولة (D-191): بالاسم العربي أو الإنجليزي أو اسم شائع، متسامح مع الهمزات والتاء المربوطة،
 * أو بالمفتاح (44 / +44 / 0044). المفتاح يُطابَق من أوله؛ الدولة الرئيسية للمفتاح المشترك أولاً.
 * بحث فارغ يعيد القائمة كما هي.
 */
export function searchPhoneCountries<T extends PhoneCountryOption>(list: readonly T[], query: string): T[] {
  const q = normalizeArabic(query);
  if (!q) return [...list];
  const digits = /^(\+|00)?\s*\d+$/.test(q) ? q.replace(/\D/g, "").replace(/^00/, "") : null;
  if (digits) {
    const hits = list.filter((c) => c.dial.startsWith(digits));
    // المطابق تماماً قبل المطابق من أوله، والدولة الرئيسية للمفتاح المشترك قبل غيرها
    const rank = (c: T) =>
      (c.dial === digits ? 0 : 10) + (MAIN_FOR_DIAL[c.dial] && MAIN_FOR_DIAL[c.dial] !== c.code ? 1 : 0);
    return hits
      .map((c, i) => ({ c, i }))
      .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
      .map((x) => x.c);
  }
  const bare = q.replace(/^ال/, "");
  // الأقرب أولاً: اسم شائع يبدأ بالبحث («بريط» ← بريطانيا)، ثم كلمة تبدأ به، ثم ما يحتويه
  const score = (c: T) => {
    const aliases = (ALIASES[c.code] ?? []).map(normalizeArabic);
    const words = normalizeArabic([c.name, c.en, c.code].join(" "))
      .split(" ")
      .map((w) => w.replace(/^ال/, ""));
    const text = [normalizeArabic([c.name, c.en, c.code].join(" ")), ...aliases].join(" ");
    if (aliases.some((a) => a.startsWith(q) || a.startsWith(bare))) return 0;
    if (words.some((w) => w.startsWith(bare))) return 1;
    if (text.includes(q) || (bare.length >= 2 && text.includes(bare))) return 2;
    return -1;
  };
  return list
    .map((c, i) => ({ c, i, s: score(c) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.c);
}
