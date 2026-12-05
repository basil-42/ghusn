import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
  type CountryCode,
} from "libphonenumber-js/max";

/** الدولة الافتراضية للأرقام المحلية (0912345678 ← +249912345678). */
export const DEFAULT_PHONE_COUNTRY: CountryCode = "SD";

const ARABIC_INDIC = /[٠-٩۰-۹]/g;

/** يحوّل الأرقام العربية الهندية (٠١٢ / ۰۱۲) إلى أرقام لاتينية — لوحة مفاتيح الجوال العربية تكتبها. */
export function toLatinDigits(value: string): string {
  return value.replace(ARABIC_INDIC, (ch) => String((ch.charCodeAt(0) & 0xf) % 10));
}

/**
 * يوحّد رقم الهاتف إلى صيغة E.164 (مثل +249912345678)، أو null إن لم يكن رقماً صالحاً.
 * يقبل: 0912345678، ‎+249 91 234 5678، 00249912345678، ٠٩١٢٣٤٥٦٧٨، وأرقام الدول الأخرى بمفتاحها (+974…).
 * هو المعرّف الوحيد للموظفات عند الدخول، وللعملاء لاحقاً (system-design §4.6).
 */
export function normalizePhone(input: string, defaultCountry: CountryCode = DEFAULT_PHONE_COUNTRY): string | null {
  const cleaned = toLatinDigits(input).trim().replace(/^00/, "+");
  const parsed = parsePhoneNumberFromString(cleaned, defaultCountry);
  return parsed?.isValid() ? parsed.number : null;
}

/**
 * Better Auth يشترط بريداً لكل مستخدم. للموظفات بلا بريد نولّد بريداً داخلياً
 * غير قابل للتسليم (نطاق ‎.invalid محجوز) — لا يُرسل إليه شيء أبداً.
 */
export function internalEmailForPhone(phoneE164: string): string {
  return `${phoneE164.replace(/\D/g, "")}@phone.ghusn.invalid`;
}

/** للعرض: «‎+249 91 234 5678» — والنص كما هو إن لم يُفهم. */
export function formatPhone(phoneE164: string): string {
  return parsePhoneNumberFromString(phoneE164)?.formatInternational() ?? phoneE164;
}

/** دول المغتربين الأكثر طلباً — تظهر أولاً في قائمة مفتاح الدولة بإتمام الطلب (D-188). */
export const PHONE_COUNTRIES_FIRST: readonly CountryCode[] = ["SD", "QA", "SA", "AE", "OM", "KW", "BH", "EG"];

/** كل الدول بمفتاحها (‎249، ‎974…) — للقائمة «أخرى». */
export function phoneCountries(): { code: CountryCode; dial: string }[] {
  return getCountries().map((code) => ({ code, dial: getCountryCallingCode(code) }));
}

export function isPhoneCountry(code: string): code is CountryCode {
  return (getCountries() as string[]).includes(code);
}

/**
 * يركّب رقماً كاملاً (E.164) من الدولة المختارة والرقم كما كتبه العميل (D-188):
 * الصفر في أوله مقبول (0912… = 912…)، ومن كتب المفتاح داخل الخانة (+974… أو 00974… أو 249912…) يُفهم أيضاً.
 * null إن كان الرقم ناقصاً أو غير صالح لتلك الدولة.
 */
export function composePhone(country: CountryCode, input: string): string | null {
  const raw = toLatinDigits(input).trim();
  if (!raw) return null;
  if (/^(\+|00)/.test(raw)) return normalizePhone(raw);
  const dial = getCountryCallingCode(country);
  const digits = raw.replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return null;
  return normalizePhone(`+${dial}${digits}`) ?? (digits.startsWith(dial) ? normalizePhone(`+${digits}`) : null);
}

/** سبب رفض الرقم لعرض رسالة قصيرة أثناء الكتابة: ناقص، أو غير صحيح. null إن كان سليماً أو فارغاً. */
export function phoneProblem(country: CountryCode, input: string): "SHORT" | "INVALID" | null {
  const raw = toLatinDigits(input).trim();
  if (!raw || composePhone(country, raw)) return null;
  const intl = /^(\+|00)/.test(raw);
  const digits = raw.replace(/\D/g, "").replace(intl ? /^00/ : /^0+/, "");
  const length = intl ? validatePhoneNumberLength(`+${digits}`) : validatePhoneNumberLength(digits, country);
  return length === "TOO_SHORT" ? "SHORT" : "INVALID";
}
