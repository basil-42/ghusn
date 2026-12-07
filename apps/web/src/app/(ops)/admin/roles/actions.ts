"use server";

import { toLatinDigits } from "@ghusn/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { flash } from "@/lib/flash";
import { RoleError, deleteRole, itemsDiff, saveRole } from "@/lib/staff-roles";

export type RoleFormState = { error?: string };

const num = (v: FormDataEntryValue | null) => Number(toLatinDigits(String(v ?? "")).replace(/[%٪\s,٬]/g, ""));

/** حفظ دور (D-194) — للمالك وحده (إدارة المستخدمين). */
export async function saveRoleAction(_prev: RoleFormState, formData: FormData): Promise<RoleFormState> {
  const session = await requirePermission({ user: ["set-role"] });
  let saved;
  try {
    saved = await saveRole({
      id: String(formData.get("id") ?? "") || null,
      name: String(formData.get("name") ?? ""),
      description: String(formData.get("description") ?? "") || null,
      items: formData.getAll("items").map(String),
      maxDiscountPercent: num(formData.get("maxDiscountPercent")),
      expenseLimitSdg: num(formData.get("expenseLimitSdg")),
      expenseCategoryIds: formData.getAll("expenseCategoryIds").map(String),
    });
  } catch (e) {
    if (e instanceof RoleError) return { error: e.message };
    throw e;
  }
  const name = String(formData.get("name") ?? "").trim();
  const { added, removed } = itemsDiff(saved.before?.items ?? [], saved.items);
  const changes = [
    ...(saved.before && saved.before.name !== name ? [{ field: "الاسم", before: saved.before.name, after: name }] : []),
    ...(added.length ? [{ field: "أُضيف", before: "", after: added.join("، ") }] : []),
    ...(removed.length ? [{ field: "أُزيل", before: removed.join("، "), after: "" }] : []),
    ...(saved.before && saved.before.maxDiscountPercent !== num(formData.get("maxDiscountPercent"))
      ? [
          {
            field: "أقصى خصم",
            before: `${saved.before.maxDiscountPercent}%`,
            after: `${num(formData.get("maxDiscountPercent"))}%`,
          },
        ]
      : []),
    ...(saved.before && saved.before.expenseLimitSdg !== num(formData.get("expenseLimitSdg"))
      ? [
          {
            field: "حد المصروف",
            before: String(saved.before.expenseLimitSdg),
            after: String(num(formData.get("expenseLimitSdg"))),
          },
        ]
      : []),
  ];
  await recordAudit({
    type: saved.before ? "ROLE_UPDATED" : "ROLE_CREATED",
    actorId: session.user.id,
    title: `${saved.before ? "تعديل" : "إنشاء"} دور · ${name}`,
    detail: saved.before ? `يسري على ${saved.before.users} مستخدم` : `${saved.items.length} صلاحية`,
    href: `/admin/roles/${saved.id}`,
    changes,
  });
  revalidatePath("/admin", "layout");
  await flash(saved.before ? `حُفظ دور «${name}» ويسري فوراً.` : `أُنشئ دور «${name}».`);
  redirect("/admin/roles");
}

export async function deleteRoleAction(_prev: RoleFormState, formData: FormData): Promise<RoleFormState> {
  const session = await requirePermission({ user: ["set-role"] });
  let name: string;
  try {
    ({ name } = await deleteRole(String(formData.get("id") ?? "")));
  } catch (e) {
    if (e instanceof RoleError) return { error: e.message };
    throw e;
  }
  await recordAudit({
    type: "ROLE_DELETED",
    actorId: session.user.id,
    title: `حذف دور · ${name}`,
    href: "/admin/roles",
  });
  revalidatePath("/admin", "layout");
  await flash(`حُذف دور «${name}».`);
  redirect("/admin/roles");
}
