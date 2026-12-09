import type { Metadata } from "next";
import { prisma } from "@ghusn/db";
import { PageHeader } from "@/components/admin/page-header";
import { requireSession } from "@/lib/auth/session";
import { PasswordForm } from "@/app/(ops)/login/password/password-form";
import { DevicesPanel } from "./devices-panel";
import { listDevices } from "./sessions";
import { TwoFactorPanel } from "./two-factor-panel";

export const metadata: Metadata = { title: "الأمان | غصن" };

/** أمان الحساب لكل مستخدم بنفسه: التحقق بخطوتين ورموز الاسترداد (D-198)، كلمة السر والأجهزة (D-200). */
export default async function SecurityPage() {
  const { user, session } = await requireSession();
  const [row, devices] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { twoFactorEnabled: true } }),
    listDevices(user.id, session.id),
  ]);
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader title="الأمان" description="كلمة السر، والتحقق بخطوتين، والأجهزة التي دخلتِ منها." />
      <TwoFactorPanel enabled={row.twoFactorEnabled} isOwner={user.role === "OWNER"} />
      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5">
        <div>
          <h2 className="font-bold">كلمة السر</h2>
          <p className="mt-1 text-sm text-muted-foreground">8 أحرف على الأقل. بعد التغيير تخرجين من الأجهزة الأخرى.</p>
        </div>
        <PasswordForm />
      </section>
      <DevicesPanel devices={devices} />
    </div>
  );
}
