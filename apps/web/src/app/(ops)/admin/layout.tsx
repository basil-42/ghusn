import { storeHref } from "@/lib/hosts";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { prisma } from "@ghusn/db";
import { cookies } from "next/headers";
import Link from "next/link";
import { PushPrompt } from "@/components/admin/push-prompt";
import { HideOn } from "@/components/admin/hide-on";
import { AdminShell } from "@/components/admin/shell";
import { NAV_COOKIE, navFor, quickActionsFor } from "@/lib/admin-nav";
import { roleCan, roleLabel as labelOf } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { isSellingRateStale } from "@/lib/exchange-rates";
import { pushConfig } from "@/lib/push";
import { RegisterServiceWorker } from "@/lib/pos-offline/register-sw";

/** إطار الإدارة (D-119): القائمة المجمّعة الثابتة والشريط العلوي — كل رابط حسب صلاحية الدور (D-62). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireSession();
  const roleLabel = labelOf(user.role);
  const [rateMissing, jar, owner2fa] = await Promise.all([
    roleCan(user.role, { exchangeRate: ["update"] }) ? isSellingRateStale() : false,
    cookies(),
    // تذكير المالك حتى يفعّل التحقق بخطوتين (D-198)
    user.role === "OWNER"
      ? prisma.user
          .findUnique({ where: { id: user.id }, select: { twoFactorEnabled: true } })
          .then((u) => !!u?.twoFactorEnabled)
      : true,
  ]);

  return (
    <>
      {/* نفس عامل نقطة البيع (النطاق /) — وفي التطوير يزيل أي نسخة قديمة */}
      <RegisterServiceWorker />
      <AdminShell
        nav={navFor(user.role)}
        quick={quickActionsFor(user.role)}
        user={{ name: user.name, roleLabel }}
        initialCollapsed={jar.get(NAV_COOKIE)?.value === "collapsed"}
        storeUrl={storeHref()}
        notice={
          <>
            <PushPrompt publicKey={pushConfig()?.publicKey ?? null} />
            {owner2fa ? null : (
              <HideOn paths={["/admin/security"]}>
                <Link
                  href="/admin/security"
                  className="flex items-center gap-2 border-b border-gold/40 bg-gold/10 px-4 py-3 text-sm font-semibold text-warning md:px-8"
                >
                  <ShieldAlert aria-hidden className="size-4 shrink-0" />
                  احمِ حسابك: فعّل التحقق بخطوتين — دقيقتان فقط
                </Link>
              </HideOn>
            )}
            {rateMissing ? (
              // في الرئيسية يظهر شارةً ضمن «يحتاج إجراء» (D-136)
              <HideOn paths={["/admin"]}>
                <Link
                  href="/admin/exchange-rates"
                  className="flex items-center gap-2 border-b border-gold/40 bg-gold/10 px-4 py-3 text-sm font-semibold text-warning md:px-8"
                >
                  <AlertTriangle aria-hidden className="size-4 shrink-0" />
                  لم يُدخل سعر الجنيه لليوم بعد — اضغطي هنا لإدخاله
                </Link>
              </HideOn>
            ) : null}
          </>
        }
      >
        {children}
      </AdminShell>
    </>
  );
}
