import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { requirePermission } from "@/lib/auth/session";
import { listExpenseCategories } from "@/lib/expenses";
import { getPosSettings } from "@/lib/settings";
import { getRole, listRoles } from "@/lib/staff-roles";
import { RoleForm } from "../role-form";

export const metadata: Metadata = { title: "دور جديد | غصن" };

export default async function NewRolePage() {
  await requirePermission({ user: ["set-role"] });
  const [roles, categories, pos] = await Promise.all([listRoles(), listExpenseCategories(), getPosSettings()]);
  const copyFrom = (await Promise.all(roles.map((r) => getRole(r.id)))).flatMap((r) =>
    r ? [{ ...r, description: r.description ?? "" }] : [],
  );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="دور جديد" description="ابدئي من الصفر أو انسخي دوراً موجوداً وعدّليه." />
      <RoleForm
        initial={{
          id: null,
          name: "",
          description: "",
          items: [],
          maxDiscountPercent: pos.maxDiscountPercent,
          expenseLimitSdg: pos.staffExpenseLimitSdg,
          expenseCategoryIds: [],
          users: 0,
        }}
        copyFrom={copyFrom}
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
      />
    </div>
  );
}
