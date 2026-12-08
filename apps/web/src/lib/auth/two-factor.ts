/**
 * التحقق بخطوتين (D-198). من فعّلته: بعد كلمة السر لا جلسة حتى يُدخل رمز تطبيق المصادقة أو رمز استرداد
 * (كوكي Better Auth الموقّع صالح 10 دقائق، 5 محاولات). «تذكّر هذا الجهاز» يُسقط الخطوة 30 يوماً على الجهاز نفسه.
 */

/** رقم من ينتظر الرمز — لتسجيل النتيجة في سجل التدقيق فقط؛ الإثبات نفسه في كوكي Better Auth. */
export const PENDING_2FA_COOKIE = "ghusn_2fa_phone";
export const PENDING_2FA_MAX_AGE = 10 * 60;

/** الرمز كما يكتبه المستخدم: أرقام فقط (6) لتطبيق المصادقة؛ رمز الاسترداد بحروفه وشرطته. */
export function cleanTotp(raw: string): string {
  return raw.replace(/[\s-]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

export function cleanBackupCode(raw: string): string {
  const c = raw.trim().toLowerCase().replace(/[\s-]/g, "");
  return c.length === 10 ? `${c.slice(0, 5)}-${c.slice(5)}` : c;
}

/** رموز الاسترداد: حروف صغيرة وأرقام بلا المتشابهة (0/o، 1/l/i) — xxxxx-xxxxx، ويُقبل إدخالها بأي حالة أحرف. */
const BACKUP_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function generateBackupCodes(count = 10): string[] {
  const pick = () => {
    const bytes = crypto.getRandomValues(new Uint32Array(10));
    return Array.from(bytes, (b) => BACKUP_ALPHABET[b % BACKUP_ALPHABET.length]).join("");
  };
  return Array.from({ length: count }, () => {
    const c = pick();
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
}
