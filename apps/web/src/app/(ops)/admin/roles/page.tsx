import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, Lock, Plus } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { OWNER_LABEL } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { listRoles } from "@/lib/staff-roles";
import { prisma } from "@ghusn/db";

export const metadata: Metadata = { title: "الأدوار | غصن" };

/** الأدوار (D-194): «المالك» ثابت، والباقي يُنشئه المالك ويسمّيه ويختار صلاحياته. */
export default async function RolesPage() {
  await requirePermission({ user: ["set-role"] });
  const [roles, owners] = await Promise.all([listRoles(), prisma.user.count({ where: { role: "OWNER" } })]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="الأدوار"
        description="كل دور اسم وصلاحيات وحدود تختارينها، ثم تعطينه للمستخدمين. التعديل يسري فوراً على من يحمله."
        actions={
          <Button asChild>
            <Link href="/admin/roles/new">
              <Plus aria-hidden /> إنشاء دور
            </Link>
          </Button>
        }
      />
      <ul className="flex flex-col gap-2">
        <li className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3">
          <span className="min-w-0">
            <b className="flex items-center gap-2">
              {OWNER_LABEL}
              <span className="flex items-center gap-1 rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground">
                <Lock aria-hidden className="size-3" /> ثابت
              </span>
            </b>
            <span className="text-sm text-muted-foreground">كل الصلاحيات، ولا يُعدَّل ولا يُحذف</span>
          </span>
          <span className="shrink-0 rounded-full bg-muted px-3 py-0.5 text-sm font-bold tabular-nums">{owners}</span>
        </li>
        {roles.map((r) => (
          <li key={r.id}>
            <Link
              href={`/admin/roles/${r.id}`}
              className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 hover:border-forest"
            >
              <span className="min-w-0">
                <b className="block">{r.name}</b>
                {r.description ? <span className="text-sm text-muted-foreground">{r.description}</span> : null}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span
                  className="rounded-full bg-muted px-3 py-0.5 text-sm font-bold tabular-nums"
                  title="عدد المستخدمين"
                >
                  {r.users}
                </span>
                <ChevronLeft aria-hidden className="size-4 text-muted-foreground ltr:rotate-180" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">الرقم بجانب كل دور: عدد المستخدمين عليه.</p>
    </div>
  );
}
