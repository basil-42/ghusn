import { prisma } from "@ghusn/db";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { OWNER_LABEL } from "@/lib/auth/permissions";
import { listRoles } from "@/lib/staff-roles";
import { requirePermission } from "@/lib/auth/session";
import { resetTwoFactor, setBanned, setRole, signOutEverywhere } from "./actions";
import { formatRelative } from "@/lib/format";
import { CreateUserForm, ResetPasswordForm } from "./forms";
import { PageHeader } from "@/components/admin/page-header";

export default async function UsersPage() {
  const session = await requirePermission({ user: ["list"] });
  const [users, roles] = await Promise.all([
    prisma.user.findMany({
      orderBy: [{ banned: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        name: true,
        phoneNumber: true,
        role: true,
        staffRoleId: true,
        banned: true,
        twoFactorEnabled: true,
        mustChangePassword: true,
      },
    }),
    listRoles(),
  ]);
  // آخر دخول وعدد الأجهزة المفتوحة لكل مستخدمة (D-200)
  const [lastLogins, openSessions] = await Promise.all([
    prisma.auditEvent.groupBy({ by: ["actorId"], where: { type: "LOGIN" }, _max: { createdAt: true } }),
    prisma.session.groupBy({ by: ["userId"], where: { expiresAt: { gt: new Date() } }, _count: { _all: true } }),
  ]);
  const lastLogin = new Map(lastLogins.map((l) => [l.actorId, l._max.createdAt]));
  const devices = new Map(openSessions.map((s) => [s.userId, s._count._all]));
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
                  <p className="text-xs text-muted-foreground">
                    {(() => {
                      const at = lastLogin.get(u.id);
                      return at ? `آخر دخول ${formatRelative(at)}` : "لم تدخل بعد";
                    })()}
                    {" · "}
                    {devices.get(u.id) ?? 0} جهاز مفتوح
                  </p>
                </div>
                <span className="flex flex-wrap items-center gap-2">
                  {u.mustChangePassword ? (
                    <span className="rounded-full bg-gold/15 px-3 py-1 text-sm font-semibold text-warning">
                      تنتظر تغيير كلمة السر
                    </span>
                  ) : null}
                  {u.twoFactorEnabled ? (
                    <span className="flex items-center gap-1 rounded-full bg-sage/15 px-3 py-1 text-sm font-semibold text-forest">
                      <ShieldCheck aria-hidden className="size-4" /> تحقق بخطوتين
                    </span>
                  ) : null}
                  <span className="rounded-full bg-ivory px-3 py-1 text-sm font-semibold">
                    {labelOf(keyOf(u))}
                    {u.banned ? " · موقوف" : ""}
                  </span>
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
              {!isSelf && (devices.get(u.id) ?? 0) > 0 ? (
                <form
                  action={signOutEverywhere}
                  className="flex flex-wrap items-center gap-3 border-t border-line pt-3 text-sm"
                >
                  <input type="hidden" name="userId" value={u.id} />
                  <span className="min-w-0 flex-1 text-muted-foreground">
                    جوال ضاع أو جهاز مشترك؟ أخرجيها من كل الأجهزة — تدخل من جديد بنفس كلمة السر.
                  </span>
                  <Button type="submit" variant="outline" size="sm">
                    إخراج من كل الأجهزة
                  </Button>
                </form>
              ) : null}
              {!isSelf && u.twoFactorEnabled ? (
                <form
                  action={resetTwoFactor}
                  className="flex flex-wrap items-center gap-3 border-t border-line pt-3 text-sm"
                >
                  <input type="hidden" name="userId" value={u.id} />
                  <span className="min-w-0 flex-1 text-muted-foreground">
                    ضاع جوالها ورموز الاسترداد؟ ألغي التحقق بخطوتين لتدخل بكلمة السر ثم تفعّله من جديد.
                  </span>
                  <Button type="submit" variant="outline" size="sm">
                    إلغاء التحقق بخطوتين
                  </Button>
                </form>
              ) : null}
            </article>
          );
        })}
      </section>
    </div>
  );
}
