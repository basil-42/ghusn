"use server";

import { prisma } from "@ghusn/db";
import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth/auth";
import { requireSession } from "@/lib/auth/session";
import { cleanTotp } from "@/lib/auth/two-factor";

/**
 * التحقق بخطوتين لكل مستخدم بنفسه (D-198): التفعيل (كلمة السر ← رمز QR ورموز الاسترداد ← تأكيد أول رمز)،
 * والإيقاف، ورموز استرداد جديدة. كلها تطلب كلمة السر الحالية.
 */

export type SetupState = {
  error?: string;
  /** بعد كلمة السر: صورة QR والسر للإدخال اليدوي ورموز الاسترداد — تُعرض مرة واحدة */
  setup?: { qrSvg: string; secret: string; backupCodes: string[] };
  done?: boolean;
};

export type CodesState = { error?: string; backupCodes?: string[] };
export type DisableState = { error?: string; done?: boolean };

const password = z.string().min(1, "اكتبي كلمة السر الحالية");
const WRONG_PASSWORD = "كلمة السر غير صحيحة.";

function isWrongPassword(error: unknown): boolean {
  return error instanceof APIError && (error.body as { code?: string } | undefined)?.code === "INVALID_PASSWORD";
}

/** الخطوة 1: كلمة السر ← سر جديد (غير مفعّل بعد) مع QR ورموز الاسترداد. */
export async function startSetup(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const { user } = await requireSession();
  const parsed = password.safeParse(formData.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  try {
    const result = await auth.api.enableTwoFactor({
      body: { password: parsed.data, issuer: "Ghusn", method: "totp" },
      headers: await headers(),
    });
    if (result.method !== "totp") throw new Error("unexpected 2FA method");
    const { totpURI, backupCodes } = result;
    const secret = new URL(totpURI).searchParams.get("secret") ?? "";
    // اسم الحساب في التطبيق: «غصن» ورقم الهاتف (لا البريد الداخلي)
    const label = encodeURIComponent(`Ghusn:${user.phoneNumber ?? user.name}`);
    const uri = `otpauth://totp/${label}?secret=${secret}&issuer=Ghusn&algorithm=SHA1&digits=6&period=30`;
    const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    return { setup: { qrSvg, secret: secret.replace(/(.{4})/g, "$1 ").trim(), backupCodes } };
  } catch (error) {
    if (isWrongPassword(error)) return { error: WRONG_PASSWORD };
    if (error instanceof APIError) return { error: "التحقق بخطوتين مفعّل بالفعل لهذا الحساب." };
    throw error;
  }
}

/** الخطوة 2: أول رمز من التطبيق يثبت أن الإضافة نجحت ← يُفعَّل. */
export async function confirmSetup(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const { user } = await requireSession();
  const code = cleanTotp(String(formData.get("code") ?? ""));
  if (!/^\d{6}$/.test(code)) return { error: "الرمز 6 أرقام من تطبيق المصادقة." };
  try {
    await auth.api.verifyTOTP({ body: { code }, headers: await headers() });
  } catch (error) {
    if (error instanceof APIError) return { error: "الرمز غير صحيح. تأكدي أن وقت الجوال تلقائي، واكتبي الرمز الحالي." };
    throw error;
  }
  await recordAudit({ type: "TWO_FACTOR_ENABLED", actorId: user.id, title: `تفعيل التحقق بخطوتين · ${user.name}` });
  // بلا revalidatePath: Better Auth استبدل الجلسة، وإعادة العرض داخل نفس الطلب تحمل الكوكي القديم ← الواجهة تحدّث نفسها
  return { done: true };
}

/** رموز استرداد جديدة — القديمة تبطل فوراً. */
export async function regenerateCodes(_prev: CodesState, formData: FormData): Promise<CodesState> {
  const { user } = await requireSession();
  const parsed = password.safeParse(formData.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  try {
    const { backupCodes } = await auth.api.generateBackupCodes({
      body: { password: parsed.data },
      headers: await headers(),
    });
    await recordAudit({ type: "TWO_FACTOR_CODES", actorId: user.id, title: `رموز استرداد جديدة · ${user.name}` });
    return { backupCodes };
  } catch (error) {
    if (isWrongPassword(error)) return { error: WRONG_PASSWORD };
    throw error;
  }
}

/** إيقاف التحقق بخطوتين، وتُنسى الأجهزة الموثوقة. */
export async function disableTwoFactor(_prev: DisableState, formData: FormData): Promise<DisableState> {
  const { user } = await requireSession();
  const parsed = password.safeParse(formData.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  try {
    await auth.api.disableTwoFactor({ body: { password: parsed.data }, headers: await headers() });
  } catch (error) {
    if (isWrongPassword(error)) return { error: WRONG_PASSWORD };
    throw error;
  }
  await forgetTrustedDevices(user.id);
  await recordAudit({ type: "TWO_FACTOR_DISABLED", actorId: user.id, title: `إيقاف التحقق بخطوتين · ${user.name}` });
  // بلا revalidatePath: Better Auth استبدل الجلسة، وإعادة العرض داخل نفس الطلب تحمل الكوكي القديم ← الواجهة تحدّث نفسها
  return { done: true };
}

/** «تذكّر هذا الجهاز» محفوظ في جدول Verification بقيمة معرّف المستخدم. */
async function forgetTrustedDevices(userId: string) {
  await prisma.verification.deleteMany({ where: { identifier: { startsWith: "trust-device-" }, value: userId } });
}
