import { expandRoleItems, ROLE_GROUP_LABELS, ROLE_ITEMS } from "@ghusn/core";
import { Prisma, prisma } from "@ghusn/db";
import { reloadRoles } from "./auth/roles";

/** إدارة الأدوار المخصّصة (D-194) — للمالك فقط؛ الفحص في الإجراءات. */
export class RoleError extends Error {}

export interface RoleInput {
  id: string | null;
  name: string;
  description: string | null;
  items: string[];
  maxDiscountPercent: number;
  expenseLimitSdg: number;
  expenseCategoryIds: string[];
}

export interface RoleSummary {
  id: string;
  name: string;
  description: string | null;
  users: number;
}

export async function listRoles(): Promise<RoleSummary[]> {
  const rows = await prisma.staffRole.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, description: true, _count: { select: { users: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, description: r.description, users: r._count.users }));
}

export async function getRole(id: string) {
  const r = await prisma.staffRole.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    items: r.items,
    maxDiscountPercent: r.maxDiscountPercent.toNumber(),
    expenseLimitSdg: r.expenseLimitSdg,
    expenseCategoryIds: r.expenseCategoryIds,
    users: r._count.users,
  };
}
export type RoleDetail = NonNullable<Awaited<ReturnType<typeof getRole>>>;

/** ما تغيّر في البنود — لسجل التدقيق ونافذة التأكيد. */
export function itemsDiff(before: readonly string[], after: readonly string[]) {
  const fmt = (k: string) => {
    const item = ROLE_ITEMS.find((i) => i.key === k);
    return item ? `${ROLE_GROUP_LABELS[item.group]}: ${item.label}` : k;
  };
  return {
    added: after.filter((k) => !before.includes(k)).map(fmt),
    removed: before.filter((k) => !after.includes(k)).map(fmt),
  };
}

/** حفظ دور: البنود تُكمَّل بما تحتاجه، والأقسام تُحصر في الموجودة. يعيد تحميل الأدوار فوراً. */
export async function saveRole(input: RoleInput): Promise<{ id: string; before: RoleDetail | null; items: string[] }> {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 40) throw new RoleError("اكتبي اسم الدور (2 إلى 40 حرفاً).");
  if (name === "المالك") throw new RoleError("«المالك» اسم محجوز.");
  if (!(input.maxDiscountPercent >= 0 && input.maxDiscountPercent <= 100)) {
    throw new RoleError("أقصى خصم بين 0 و100.");
  }
  if (!Number.isInteger(input.expenseLimitSdg) || input.expenseLimitSdg < 0 || input.expenseLimitSdg > 100_000_000) {
    throw new RoleError("حد المصروف رقم صحيح بالجنيه.");
  }
  const items = expandRoleItems(input.items);
  const categories = await prisma.expenseCategory.findMany({
    where: { id: { in: input.expenseCategoryIds } },
    select: { id: true },
  });
  const data = {
    name,
    description: input.description?.trim() || null,
    items,
    maxDiscountPercent: new Prisma.Decimal(input.maxDiscountPercent),
    expenseLimitSdg: input.expenseLimitSdg,
    expenseCategoryIds: categories.map((c) => c.id),
  };
  const before = input.id ? await getRole(input.id) : null;
  if (input.id && !before) throw new RoleError("الدور غير موجود.");
  try {
    const row = input.id
      ? await prisma.staffRole.update({ where: { id: input.id }, data, select: { id: true } })
      : await prisma.staffRole.create({ data, select: { id: true } });
    await reloadRoles();
    return { id: row.id, before, items };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new RoleError("يوجد دور بهذا الاسم.");
    }
    throw e;
  }
}

/** حذف دور بلا مستخدمين (وحتى الموقوفين — نقلهم أولاً). */
export async function deleteRole(id: string): Promise<{ name: string }> {
  const role = await getRole(id);
  if (!role) throw new RoleError("الدور غير موجود.");
  if (role.users > 0) {
    throw new RoleError(`لا يمكن الحذف: ${role.users} مستخدم يحملون هذا الدور. انقليهم لدور آخر أولاً.`);
  }
  await prisma.staffRole.delete({ where: { id } });
  await reloadRoles();
  return { name: role.name };
}
