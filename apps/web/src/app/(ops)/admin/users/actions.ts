"use server";

import { internalEmailForPhone, normalizePhone } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { APIError } from "better-auth/api";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth/auth";
import { OWNER_LABEL } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";

export type ActionState = { error?: string; success?: string };

const PASSWORD_MIN = 8;
const password = z.string().min(PASSWORD_MIN, `كلمة السر ${PASSWORD_MIN} أحرف على الأقل`);
// «OWNER» أو معرّف دور مخصّص (D-194)
const role = z.string({ message: "اختاري الدور" }).min(1, "اختاري الدور").max(40);

/** يتحقق من الدور المختار ويعيد ما يُكتب في المستخدم. */
async function resolveRole(key: string) {
  if (key === "OWNER") return { role: "OWNER" as const, staffRoleId: null, label: OWNER_LABEL };
  const r = await prisma.staffRole.findUnique({ where: { id: key }, select: { id: true, name: true } });
  return r ? { role: "STAFF" as const, staffRoleId: r.id, label: r.name } : null;
}

const createSchema = z.object({
  name: z.string().trim().min(2, "اكتبي الاسم"),
  phone: z.string().trim().min(1, "اكتبي رقم الهاتف"),
  role,
  password,
});

function apiErrorMessage(error: unknown): string {
  if (error instanceof APIError) {
    if (error.status === "FORBIDDEN" || error.status === "UNAUTHORIZED") return "ليست لديك صلاحية لهذه العملية.";
    return "تعذّر تنفيذ العملية. حاولي مرة أخرى.";
  }
  throw error;
}

const userName = async (id: string) => {
  const u = await prisma.user.findUnique({
    where: { id },
    select: { name: true, role: true, staffRoleId: true, staffRole: { select: { name: true } } },
  });
  if (!u) return { name: "—", key: null as string | null, label: "—" };
  const key = u.role === "OWNER" ? "OWNER" : u.staffRoleId;
  return { name: u.name, key, label: u.role === "OWNER" ? OWNER_LABEL : (u.staffRole?.name ?? "بلا دور") };
};

export async function createUser(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requirePermission({ user: ["create"] });
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const phoneNumber = normalizePhone(parsed.data.phone);
  if (!phoneNumber) return { error: "رقم الهاتف غير صحيح. مثال: 0912345678" };
  if (await prisma.user.findUnique({ where: { phoneNumber } })) {
    return { error: "يوجد مستخدم بهذا الرقم." };
  }
  const chosen = await resolveRole(parsed.data.role);
  if (!chosen) return { error: "اختاري الدور" };

  try {
    await auth.api.createUser({
      body: {
        name: parsed.data.name,
        email: internalEmailForPhone(phoneNumber),
        password: parsed.data.password,
        role: chosen.role,
        data: { phoneNumber },
      },
      headers: await headers(),
    });
    // كلمة السر من المالك ← تغيّرها المستخدمة عند أول دخول (D-200)
    await prisma.user.update({
      where: { phoneNumber },
      data: { staffRoleId: chosen.staffRoleId, mustChangePassword: true },
    });
  } catch (error) {
    return { error: apiErrorMessage(error) };
  }

  await recordAudit({
    type: "USER_CREATED",
    actorId: session.user.id,
    title: `إضافة مستخدم · ${parsed.data.name}`,
    detail: `${chosen.label} · ${phoneNumber}`,
    href: "/admin/users",
  });
  revalidatePath("/admin/users");
  return { success: `تمت إضافة ${parsed.data.name}. عند أول دخول تختار كلمة سر خاصة بها.` };
}

const userId = z.string().min(1);

/** لا يستطيع المالك إيقاف حسابه أو تغيير دوره — حتى لا يُغلق النظام على نفسه. */
async function requireOtherUser(targetId: string) {
  const session = await requirePermission({ user: ["ban", "set-role"] });
  if (session.user.id === targetId) return { session, error: "لا يمكنك تعديل حسابك من هنا." };
  return { session, error: undefined };
}

export async function setBanned(formData: FormData): Promise<void> {
  const id = userId.parse(formData.get("userId"));
  const banned = formData.get("banned") === "true";
  const { session, error } = await requireOtherUser(id);
  if (error) return;

  const target = await userName(id);
  const h = await headers();
  if (banned) {
    // الإيقاف ينهي جلسات المستخدم فوراً
    await auth.api.banUser({ body: { userId: id, banReason: "أوقفه المالك" }, headers: h });
  } else {
    await auth.api.unbanUser({ body: { userId: id }, headers: h });
  }
  await recordAudit({
    type: banned ? "USER_BANNED" : "USER_UNBANNED",
    actorId: session.user.id,
    title: `${banned ? "إيقاف" : "إعادة تفعيل"} حساب · ${target.name}`,
    detail: target.label,
    href: "/admin/users",
  });
  revalidatePath("/admin/users");
}

export async function setRole(formData: FormData): Promise<void> {
  const id = userId.parse(formData.get("userId"));
  const parsed = role.safeParse(formData.get("role"));
  const { session, error } = await requireOtherUser(id);
  if (error || !parsed.success) return;
  const chosen = await resolveRole(parsed.data);
  if (!chosen) return;

  const target = await userName(id);
  if (target.key === parsed.data) return;
  // الدور يُقرأ مع كل طلب: التغيير يسري فوراً دون إنهاء الجلسة
  await prisma.user.update({ where: { id }, data: { role: chosen.role, staffRoleId: chosen.staffRoleId } });
  await recordAudit({
    type: "USER_ROLE",
    actorId: session.user.id,
    title: `تغيير الدور · ${target.name}`,
    detail: `${target.label} ← ${chosen.label}`,
    href: "/admin/users",
    changes: [{ field: "الدور", before: target.label, after: chosen.label }],
  });
  revalidatePath("/admin/users");
  revalidatePath("/admin/roles");
}

export async function resetPassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requirePermission({ user: ["set-password"] });
  const id = userId.safeParse(formData.get("userId"));
  const newPassword = password.safeParse(formData.get("password"));
  if (!id.success) return { error: "مستخدم غير معروف." };
  if (!newPassword.success) return { error: newPassword.error.issues[0]?.message };

  try {
    const h = await headers();
    await auth.api.setUserPassword({ body: { userId: id.data, newPassword: newPassword.data }, headers: h });
    if (id.data !== session.user.id) {
      await prisma.user.update({ where: { id: id.data }, data: { mustChangePassword: true } });
    }
    // كلمة سر جديدة ← إنهاء الجلسات القديمة على كل الأجهزة
    await auth.api.revokeUserSessions({ body: { userId: id.data }, headers: h });
  } catch (error) {
    return { error: apiErrorMessage(error) };
  }
  const target = await userName(id.data);
  await recordAudit({
    type: "USER_PASSWORD",
    actorId: session.user.id,
    title: `تغيير كلمة السر · ${target.name}`,
    detail: "أُنهيت جلساته على كل الأجهزة؛ تغيّرها عند أول دخول",
    href: "/admin/users",
  });
  return { success: "تم تغيير كلمة السر. عند الدخول بها تُطلب كلمة سر جديدة خاصة بها." };
}

/**
 * إلغاء التحقق بخطوتين لمستخدمة ضاع جوالها ورموزها (D-198) — للمالك فقط ولغيره؛ تُفعّله من جديد من «الأمان».
 * تُنهى جلساتها أيضاً: من يحمل جوالها الضائع لا يبقى داخلاً.
 */
export async function resetTwoFactor(formData: FormData): Promise<void> {
  const id = userId.parse(formData.get("userId"));
  const { session, error } = await requireOtherUser(id);
  if (error) return;
  await prisma.$transaction([
    prisma.twoFactor.deleteMany({ where: { userId: id } }),
    prisma.verification.deleteMany({ where: { identifier: { startsWith: "trust-device-" }, value: id } }),
    prisma.user.update({ where: { id }, data: { twoFactorEnabled: false } }),
    prisma.session.deleteMany({ where: { userId: id } }),
  ]);
  const target = await userName(id);
  await recordAudit({
    type: "TWO_FACTOR_RESET",
    actorId: session.user.id,
    title: `إلغاء التحقق بخطوتين · ${target.name}`,
    detail: "أُنهيت جلساتها؛ تُفعّله من جديد من «الأمان»",
    href: "/admin/users",
  });
  revalidatePath("/admin/users");
}

/** إخراج مستخدمة من كل أجهزتها (D-200) — جوال ضاع أو جهاز مشترك؛ كلمة السر لا تتغير. */
export async function signOutEverywhere(formData: FormData): Promise<void> {
  const id = userId.parse(formData.get("userId"));
  const { session, error } = await requireOtherUser(id);
  if (error) return;
  const { count } = await prisma.session.deleteMany({ where: { userId: id } });
  const target = await userName(id);
  await recordAudit({
    type: "SESSIONS_REVOKED",
    actorId: session.user.id,
    title: `إخراج من كل الأجهزة · ${target.name}`,
    detail: `${count} جهاز`,
    href: "/admin/users",
  });
  revalidatePath("/admin/users");
}
