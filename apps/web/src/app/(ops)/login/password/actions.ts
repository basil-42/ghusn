"use server";

import { prisma } from "@ghusn/db";
import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth/auth";
import { getSession } from "@/lib/auth/session";

export type PasswordState = { error?: string; success?: string };

const PASSWORD_MIN = 8;

const schema = z
  .object({
    current: z.string().min(1, "اكتبي كلمة السر الحالية"),
    next: z.string().min(PASSWORD_MIN, `كلمة السر الجديدة ${PASSWORD_MIN} أحرف على الأقل`).max(128),
    confirm: z.string(),
    forced: z.literal("1").optional(),
  })
  .refine((v) => v.next === v.confirm, { message: "كلمتا السر الجديدتان غير متطابقتين", path: ["confirm"] })
  .refine((v) => v.next !== v.current, { message: "اختاري كلمة سر مختلفة عن الحالية", path: ["next"] });

/**
 * تغيير المستخدمة كلمة سرها بنفسها (D-200): من «الأمان»، أو إجبارياً عند أول دخول بكلمة سر عيّنها المالك.
 * تُنهى جلساتها على الأجهزة الأخرى؛ هذا الجهاز يبقى داخلاً.
 */
export async function changeOwnPassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const session = await getSession();
  if (!session) redirect("/login");
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  try {
    await auth.api.changePassword({
      body: { currentPassword: parsed.data.current, newPassword: parsed.data.next, revokeOtherSessions: true },
      headers: await headers(),
    });
  } catch (error) {
    if (error instanceof APIError && (error.body as { code?: string } | undefined)?.code === "INVALID_PASSWORD") {
      return { error: "كلمة السر الحالية غير صحيحة." };
    }
    if (error instanceof APIError) return { error: "تعذّر تغيير كلمة السر. حاولي مرة أخرى." };
    throw error;
  }

  const wasForced = session.user.mustChangePassword === true;
  if (wasForced) await prisma.user.update({ where: { id: session.user.id }, data: { mustChangePassword: false } });
  await recordAudit({
    type: "USER_PASSWORD",
    actorId: session.user.id,
    title: `تغيير كلمة السر بنفسها · ${session.user.name}`,
    detail: wasForced ? "أول دخول بعد كلمة سر من المالك" : "أُنهيت جلساتها على الأجهزة الأخرى",
  });
  if (parsed.data.forced) redirect("/admin");
  return { success: "تم تغيير كلمة السر، وأُخرجتِ من الأجهزة الأخرى." };
}
