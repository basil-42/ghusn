/**
 * Cloudflare Turnstile في إتمام الطلب (D-186): يميّز الإنسان عن البوت. المفتاحان في البيئة (Coolify):
 * `TURNSTILE_SITE_KEY` (عام، يظهر في الصفحة) و`TURNSTILE_SECRET_KEY` (سري، للخادم فقط). بلا المفتاحين
 * لا تحقق ويعمل المتجر كما كان. يُقرأ عند الطلب (لا عند البناء).
 */

export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
const VERIFY_URL = `${TURNSTILE_ORIGIN}/turnstile/v0/siteverify`;
/** اسم الإجراء في الويدجت — يُطابق عند التحقق حتى لا يُعاد استخدام رمز من صفحة أخرى. */
export const TURNSTILE_ACTION = "checkout";

export function turnstileSiteKey(env: Record<string, string | undefined> = process.env): string | null {
  const key = env.TURNSTILE_SITE_KEY?.trim();
  return key && env.TURNSTILE_SECRET_KEY?.trim() ? key : null;
}

export type TurnstileResult = "ok" | "failed" | "unavailable";

/**
 * التحقق من الرمز عند Cloudflare (مرة واحدة لكل رمز). «unavailable» = لم نصل لـ Cloudflare (مهلة أو خطأ شبكة):
 * نقبل الطلب حينها — كل الطلبات مدفوعة مسبقاً ببنكك (D-185)، فتعطيل البيع أسوأ من طلب واحد غير مُتحقَّق منه.
 */
export async function verifyTurnstile(
  token: string | null | undefined,
  ip: string | null,
  env: Record<string, string | undefined> = process.env,
  fetcher: typeof fetch = fetch,
): Promise<TurnstileResult> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret || !env.TURNSTILE_SITE_KEY?.trim()) return "ok";
  if (!token || token.length > 2048) return "failed";
  const body = new URLSearchParams({ secret, response: token });
  if (ip && ip !== "unknown") body.set("remoteip", ip);
  try {
    const res = await fetcher(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return "unavailable";
    const data = (await res.json()) as { success?: boolean; action?: string; "error-codes"?: string[] };
    if (data["error-codes"]?.includes("internal-error")) return "unavailable";
    if (!data.success) return "failed";
    if (data.action && data.action !== TURNSTILE_ACTION) return "failed";
    return "ok";
  } catch {
    return "unavailable";
  }
}
