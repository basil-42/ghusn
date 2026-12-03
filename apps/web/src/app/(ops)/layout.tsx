import type { Metadata } from "next";
import { Suspense } from "react";
import { DevServiceWorkerCleanup } from "@/components/dev-sw-cleanup";
import { NavProgress } from "@/components/store/nav-progress";
import { FlashToast, Toaster } from "@/components/ui/toast";
import { fontVariables } from "@/lib/fonts";
import "../globals.css";

export const metadata: Metadata = {
  title: "غصن | GHUSN",
  description: "هدايا تُصنع لتُذكر",
  robots: { index: false, follow: false },
  // تطبيق التشغيل (نقطة البيع والإدارة) — المتجر له أيقونته الخاصة (D-153)
  manifest: "/pos.webmanifest",
};

/** قالب التشغيل (الإدارة، نقطة البيع، الدخول، الطباعة): عربي دائماً. المتجر له قالبه في [locale]. */
export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={fontVariables}>
      <body className="font-sans antialiased">
        {/* الشريط الذهبي عند التنقل، كالمتجر (D-181) */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <DevServiceWorkerCleanup />
        {children}
        <Toaster />
        <Suspense fallback={null}>
          <FlashToast />
        </Suspense>
      </body>
    </html>
  );
}
