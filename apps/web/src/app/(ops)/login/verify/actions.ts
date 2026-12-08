"use server";

import { APIError } from "better-auth/api";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { recordLogin } from "@/lib/audit";
import { auth } from "@/lib/auth/auth";
import { PENDING_2FA_COOKIE, cleanBackupCode, cleanTotp } from "@/lib/auth/two-factor";

export type VerifyState = { error?: string; expired?: boolean };

const schema = z.object({
  mode: z.enum(["totp", "backup"]),
  code: z.string().trim().min(1, "اكتبي الرمز"),
  trust: z.literal("on").optional(),
});

const EXPIRED = "انتهت مهلة الدخول (10 دقائق) أو كثرت المحاولات. سجّلي الدخول من جديد.";

/** الخطوة الثانية (D-198): رمز تطبيق المصادقة أو رمز استرداد ← الجلسة، و«تذكّر هذا الجهاز» 30 يوماً. */
export async function verifyCode(_prev: VerifyState, formData: FormData): Promise<VerifyState> {
  const jar = await cookies();
  const phone = jar.get(PENDING_2FA_COOKIE)?.value;
  if (!phone) return { error: EXPIRED, expired: true };

  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { mode, trust } = parsed.data;
  const code = mode === "totp" ? cleanTotp(parsed.data.code) : cleanBackupCode(parsed.data.code);
  if (mode === "totp" && !/^\d{6}$/.test(code)) return { error: "الرمز 6 أرقام من تطبيق المصادقة." };

  const requestHeaders = await headers();
  try {
    const body = { code, trustDevice: trust === "on" };
    if (mode === "totp") await auth.api.verifyTOTP({ body, headers: requestHeaders });
    else await auth.api.verifyBackupCode({ body, headers: requestHeaders });
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    const reason = mode === "totp" ? "رمز تحقق خاطئ" : "رمز استرداد خاطئ";
    await recordLogin(phone, false, reason);
    const code = (error.body as { code?: string } | undefined)?.code;
    if (code === "INVALID_CODE" || code === "INVALID_BACKUP_CODE") {
      return {
        error: mode === "totp" ? "الرمز غير صحيح. تأكدي من الرمز الحالي في التطبيق." : "رمز الاسترداد غير صحيح.",
      };
    }
    jar.delete(PENDING_2FA_COOKIE);
    if (code === "ACCOUNT_TEMPORARILY_LOCKED") {
      return {
        error: "أُوقف التحقق مؤقتاً بعد محاولات خاطئة كثيرة. انتظري قليلاً ثم سجّلي الدخول من جديد.",
        expired: true,
      };
    }
    return { error: EXPIRED, expired: true };
  }

  jar.delete(PENDING_2FA_COOKIE);
  await recordLogin(phone, true, mode === "backup" ? "برمز استرداد" : undefined);
  redirect("/admin");
}
