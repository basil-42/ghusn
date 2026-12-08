import { LayoutDashboard, LogOut } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { logout } from "@/app/(ops)/login/actions";
import { NotificationBell } from "@/components/admin/notification-bell";
import { Button } from "@/components/ui/button";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { RegisterServiceWorker } from "@/lib/pos-offline/register-sw";
import { PosNav } from "./pos-nav";

export const metadata: Metadata = { title: "نقطة البيع | غصن" };

/** نقطة البيع بشاشة كاملة (بلا قائمة الإدارة) — للجوال والتابلت في المحل. */
export default async function PosLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requirePermission({ pos: ["sell"] });
  return (
    <div className="flex min-h-screen flex-col bg-background print:bg-white">
      <RegisterServiceWorker />
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2 sm:gap-3 sm:px-4 print:hidden">
        <Link href="/pos" aria-label="نقطة البيع" className="shrink-0">
          <Image src="/brand/logo-ar-mark-forest.svg" alt="غصن" width={88} height={45} loading="eager" />
        </Link>
        <div className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
          <span className="hidden truncate text-sm sm:inline">{user.name}</span>
          {/* كمبيوتر المحل يعمل على نقطة البيع غالباً — التنبيه هنا أهم مكان (D-109) */}
          {roleCan(user.role, { order: ["read"] }) ? <NotificationBell /> : null}
          <PosNav />
          {/* الرئيسية متاحة للجميع وتعرض ما تسمح به الصلاحيات — حتى دور «البيع فقط» يرجع منها (D-196) */}
          <Button asChild variant="ghost" size="sm" aria-label="لوحة الإدارة">
            <Link href="/admin">
              <LayoutDashboard aria-hidden />
            </Link>
          </Button>
          <form action={logout}>
            <Button variant="ghost" size="sm" type="submit" aria-label="خروج">
              <LogOut aria-hidden />
            </Button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-4 print:p-0">{children}</main>
    </div>
  );
}
