import type { Metadata } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Analytics } from "@/components/store/analytics";
import { HoldBanner } from "@/components/store/hold-banner";
import { StoreFooter } from "@/components/store/footer";
import { CheckoutAware } from "@/components/store/checkout-aware";
import { CheckoutFooter, CheckoutHeader } from "@/components/store/checkout-chrome";
import { StoreHeader } from "@/components/store/header";
import { NavProgress } from "@/components/store/nav-progress";
import { routing } from "@/i18n/routing";
import { fontVariables } from "@/lib/fonts";
import { analyticsConfig } from "@/lib/analytics";
import { alternates, siteUrl } from "@/lib/site";
import "../globals.css";

// كل صفحات المتجر تُعرض عند الطلب (D-166): الرأس والتذييل يقرآن الضبط والمواسم من القاعدة، فالبناء الثابت
// كان يجمّدها على قيم وقت البناء، والبناء على الخادم (Docker) لا يصل إلى القاعدة أصلاً
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    title: { default: t("title"), template: locale === "ar" ? "%s | غصن" : "%s | GHUSN" },
    description: t("description"),
    metadataBase: new URL(siteUrl()),
    alternates: alternates(locale, "/"),
    // «إضافة للشاشة الرئيسية» من المتجر تفتح المتجر لا نقطة البيع (D-153)
    manifest: "/store.webmanifest",
    openGraph: {
      siteName: locale === "ar" ? "غصن" : "GHUSN",
      locale: locale === "ar" ? "ar_SD" : "en_US",
      type: "website",
      images: ["/og-default.png"],
    },
  };
}

/** قالب المتجر: الاتجاه والخطوط حسب اللغة (عربي RTL افتراضياً، إنجليزي LTR). */
export default async function StoreLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  // القياس في المتجر فقط — لا في لوحة التحكم ولا نقطة البيع (D-108)
  const analytics = analyticsConfig();
  return (
    <html lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className={fontVariables}>
      <body className="flex min-h-screen flex-col font-sans antialiased">
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <NextIntlClientProvider>
          <HoldBanner locale={locale} />
          <CheckoutAware checkout={<CheckoutHeader />}>
            <StoreHeader />
          </CheckoutAware>
          <main className="flex-1">{children}</main>
          <CheckoutAware checkout={<CheckoutFooter />}>
            <StoreFooter />
          </CheckoutAware>
        </NextIntlClientProvider>
        {analytics ? <Analytics src={analytics.src} websiteId={analytics.websiteId} /> : null}
      </body>
    </html>
  );
}
