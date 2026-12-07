import { prisma } from "@ghusn/db";
import { getPosSettings } from "../settings";
import { getRoleDef } from "./role-store";
import { accessKey, loadRoles } from "./roles";

/**
 * حدود الدور (D-194): أقصى خصم، وحد المصروف وأقسامه. المالك: حد الخصم من إعدادات نقطة البيع،
 * وبلا حد مصروف. بلا دور: لا خصم ولا مصاريف.
 */
export async function discountLimitFor(key: string | null | undefined): Promise<number> {
  if (key === "OWNER") return (await getPosSettings()).maxDiscountPercent;
  await loadRoles();
  return (key && getRoleDef(key)?.maxDiscountPercent) || 0;
}

/** حدود المصروف لمن لا يملك «إدارة كل المصاريف». */
export async function expenseRulesFor(
  key: string | null | undefined,
): Promise<{ limitSdg: number; categoryIds: string[] }> {
  await loadRoles();
  const def = key ? getRoleDef(key) : undefined;
  return { limitSdg: def?.expenseLimitSdg ?? 0, categoryIds: def?.expenseCategoryIds ?? [] };
}

/** مفتاح الوصول لمستخدم من قاعدة البيانات (للعمليات التي تصل بمعرّف المستخدم فقط، مثل مزامنة البيع). */
export async function accessKeyOf(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, staffRoleId: true } });
  return user ? accessKey(user) : "NONE";
}
