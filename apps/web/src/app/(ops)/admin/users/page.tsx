import { prisma } from "@ghusn/db";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { OWNER_LABEL } from "@/lib/auth/permissions";
import { listRoles } from "@/lib/staff-roles";
import { requirePermission } from "@/lib/auth/session";
import { setBanned, setRole } from "./actions";
import { CreateUserForm, ResetPasswordForm } from "./forms";
import { PageHeader } from "@/components/admin/page-header";

export default async function UsersPage() {
  const session = await requirePermission({ user: ["list"] });
  const [users, roles] = await Promise.all([
    prisma.user.findMany({
      orderBy: [{ banned: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, phoneNumber: true, role: true, staffRoleId: true, banned: true },
    }),
    listRoles(),
  ]);
  // الأدوار المخصّصة (D-194): «OWNER» أو معرّف الدور
  const options = [
    { value: "OWNER", label: OWNER_LABEL, description: "كل الصلاحيات" },
    ...roles.map((r) => ({ value: r.id, label: r.name, description: r.description ?? "" })),
  ];
  const keyOf = (u: { role: string; staffRoleId: string | null }) =>
    u.role === "OWNER" ? "OWNER" : (u.staffRoleId ?? "");
  const labelOf = (key: string) => options.find((o) => o.value === key)?.label ?? "بلا دور";

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="المستخدمون"
        description="حسابات الفريق: الدخول برقم الجوال وكلمة المرور، والدور يحدد ما يراه كل حساب ويفعله."
        actions={
          <Button asChild variant="outline">
            <Link href="/admin/roles">الأدوار والصلاحيات</Link>
          </Button>
        }
      />

      <section className="rounded-2xl border border-line bg-white p-6">
        <h2 className="mb-4 text-lg font-bold">إضافة مستخدم</h2>
        <CreateUserForm roles={options} />
      </section>

      <section className="flex flex-col gap-3">
        {users.map((u) => {
          const isSelf = u.id === session.user.id;
          return (
            <article
              key={u.id}
              className={`flex flex-col gap-4 rounded-2xl border border-line bg-white p-5 ${u.banned ? "opacity-60" : ""}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold">
                    {u.name} {isSelf ? <span className="text-sm font-normal text-sage">(أنت)</span> : null}
                  </p>
                  <p dir="ltr" className="text-end text-sm tabular-nums text-sage">
                    {u.phoneNumber ?? "—"}
                  </p>
                </div>
                <span className="rounded-full bg-ivory px-3 py-1 text-sm font-semibold">
                  {labelOf(keyOf(u))}
                  {u.banned ? " · موقوف" : ""}
                </span>
              </div>

              {isSelf ? null : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <form action={setRole} className="flex min-w-0 gap-2">
                    <input type="hidden" name="userId" value={u.id} />
                    <select
                      name="role"
                      defaultValue={keyOf(u)}
                      aria-label="الدور"
                      className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-white px-3"
                    >
                      {keyOf(u) ? null : <option value="">بلا دور</option>}
                      {options.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" variant="outline">
                      تغيير
                    </Button>
                  </form>
                  <ResetPasswordForm userId={u.id} />
                  <form action={setBanned} className="min-w-0">
                    <input type="hidden" name="userId" value={u.id} />
                    <input type="hidden" name="banned" value={String(!u.banned)} />
                    <Button type="submit" variant="outline" className="w-full">
                      {u.banned ? "إعادة تفعيل" : "إيقاف الحساب"}
                    </Button>
                  </form>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
