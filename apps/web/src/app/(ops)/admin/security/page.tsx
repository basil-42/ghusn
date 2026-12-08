import type { Metadata } from "next";
import { prisma } from "@ghusn/db";
import { PageHeader } from "@/components/admin/page-header";
import { requireSession } from "@/lib/auth/session";
import { TwoFactorPanel } from "./two-factor-panel";

export const metadata: Metadata = { title: "الأمان | غصن" };

/** أمان الحساب لكل مستخدم بنفسه (D-198): التحقق بخطوتين ورموز الاسترداد. */
export default async function SecurityPage() {
  const { user } = await requireSession();
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { twoFactorEnabled: true } });
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        title="الأمان"
        description="التحقق بخطوتين: بعد كلمة السر يُطلب رمز من تطبيق على جوالك، فلا تكفي كلمة السر وحدها لمن عرفها."
      />
      <TwoFactorPanel enabled={row.twoFactorEnabled} isOwner={user.role === "OWNER"} />
    </div>
  );
}
