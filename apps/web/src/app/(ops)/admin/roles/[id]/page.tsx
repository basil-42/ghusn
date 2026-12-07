import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { requirePermission } from "@/lib/auth/session";
import { listExpenseCategories } from "@/lib/expenses";
import { getRole } from "@/lib/staff-roles";
import { DeleteRoleForm, RoleForm } from "../role-form";

export const metadata: Metadata = { title: "الدور | غصن" };

export default async function RolePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission({ user: ["set-role"] });
  const { id } = await params;
  const [role, categories] = await Promise.all([getRole(id), listExpenseCategories({ includeInactive: true })]);
  if (!role) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={role.name} description={`${role.users} مستخدم يحملون هذا الدور — التعديل يسري عليهم فوراً.`} />
      <RoleForm
        initial={{ ...role, description: role.description ?? "" }}
        copyFrom={[]}
        categories={categories
          .filter((c) => c.isActive || role.expenseCategoryIds.includes(c.id))
          .map((c) => ({ id: c.id, name: c.name }))}
      />
      <DeleteRoleForm id={role.id} name={role.name} users={role.users} />
    </div>
  );
}
