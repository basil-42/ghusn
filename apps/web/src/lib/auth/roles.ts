import { roleItemsToPermissions } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { clearRoleDefs, loadedSignature, setRoleDefs, type RoleDef } from "./role-store";

/** مفتاح الوصول للمستخدم (D-194): «OWNER» للمالك، أو معرّف دوره المخصّص، أو «NONE» بلا صلاحيات. */
export function accessKey(user: { role?: string | null; staffRoleId?: string | null }): string {
  if (user.role === "OWNER") return "OWNER";
  return user.staffRoleId ?? "NONE";
}

/**
 * يحمّل الأدوار المخصّصة للذاكرة، ويعيد تحميلها إن تغيّرت (بصمة: العدد + آخر تعديل — استعلام صغير واحد).
 * آمن للاستدعاء مع كل طلب.
 */
export async function loadRoles(): Promise<void> {
  const agg = await prisma.staffRole.aggregate({ _count: { _all: true }, _max: { updatedAt: true } });
  const signature = `${agg._count._all}:${agg._max.updatedAt?.getTime() ?? 0}`;
  if (loadedSignature() === signature) return;
  const rows = await prisma.staffRole.findMany({ orderBy: { createdAt: "asc" } });
  setRoleDefs(
    rows.map((r): RoleDef => ({
      id: r.id,
      name: r.name,
      description: r.description,
      items: r.items,
      permissions: roleItemsToPermissions(r.items),
      maxDiscountPercent: r.maxDiscountPercent.toNumber(),
      expenseLimitSdg: r.expenseLimitSdg,
      expenseCategoryIds: r.expenseCategoryIds,
    })),
    signature,
  );
}

/** بعد حفظ دور أو حذفه في هذا الطلب. */
export async function reloadRoles(): Promise<void> {
  clearRoleDefs();
  await loadRoles();
}
