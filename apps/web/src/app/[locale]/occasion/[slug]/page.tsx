import type { Metadata } from "next";
import { Gift, MessageCircle } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { CircleRow } from "@/components/store/circle-row";
import { ProductListing, parseSort } from "@/components/store/product-listing";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { ShareButton } from "@/components/store/share-button";
import { getReceiptSettings } from "@/lib/settings";
import { alternates, localePath, siteUrl, whatsappLink } from "@/lib/site";
import { getOccasionShareInfo, getStoreOccasion, listStoreOccasions, listStoreProducts } from "@/lib/storefront";
import { listStoreWrapTiers } from "@/lib/wrapping";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const [occasion, share] = await Promise.all([
    getStoreOccasion(locale as Locale, slug),
    getOccasionShareInfo(locale as Locale, slug),
  ]);
  if (!occasion || !share) return {};
  // بطاقة المعاينة (D-126): الغلاف والاسم بهوية غصن
  const image = {
    url: `/api/v1/og/occasion/${share.slug}?locale=${locale}&v=${share.version}`,
    width: 1200,
    height: 630,
    alt: occasion.name,
  };
  const description = occasion.description ?? undefined;
  return {
    title: occasion.name,
    description,
    alternates: alternates(locale, `/occasion/${slug}`),
    openGraph: { title: occasion.name, description, images: [image] },
    twitter: { card: "summary_large_image", title: occasion.name, description, images: [image.url] },
  };
}

/**
 * صفحة مناسبة (D-92): منتجاتها المتاحة بترتيب. D-171: مسار التنقل، العدد بـ«هدية»، زر واتساب خاص
 * اختياري، و«أكمل هديتك» و«مناسبات أخرى» بعد المنتجات.
 */
export default async function OccasionPage({ params, searchParams }: Props) {
  const { locale: l, slug } = await params;
  const locale = l as Locale;
  setRequestLocale(locale);
  const occasion = await getStoreOccasion(locale, slug);
  if (!occasion) notFound();
  const sort = parseSort((await searchParams).sort);
  const [t, ts, products, occasions, wraps, receipt] = await Promise.all([
    getTranslations("occasion"),
    getTranslations("share"),
    listStoreProducts(locale, { occasionSlug: slug, sort }),
    listStoreOccasions(locale),
    listStoreWrapTiers(locale),
    getReceiptSettings(),
  ]);
  const others = occasions.filter((o) => o.slug !== slug);
  const ctaHref = occasion.cta ? whatsappLink(receipt.whatsapp, occasion.cta.message) : null;
  const pageUrl = `${siteUrl()}${localePath(locale, `/occasion/${slug}`)}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: t("home"), item: `${siteUrl()}${localePath(locale, "/")}` },
      { "@type": "ListItem", position: 2, name: occasion.name, item: pageUrl },
    ],
  };

  return (
    <ProductListing
      cover={occasion.coverUrl ? { src: occasion.coverUrl, wide: occasion.coverWideUrl ?? occasion.coverUrl } : null}
      title={occasion.name}
      subtitle={occasion.description}
      pathname={`/occasion/${slug}`}
      sort={sort}
      products={products}
      empty={t("empty")}
      countKey="gifts"
      breadcrumb={
        <>
          <script
            type="application/ld+json"
            // نص من قاعدة البيانات: «<» يُهرَّب حتى لا يُغلق الوسم
            dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
          />
          <nav aria-label={t("breadcrumb")} className="text-sm text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <Link href="/" className="transition-colors hover:text-gold">
                  {t("home")}
                </Link>
              </li>
              <li aria-hidden>›</li>
              <li>
                {/* تحميل كامل حتى يصل المتصفح إلى قسم المناسبات في الرئيسية (التنقل الداخلي يسبق ظهوره) */}
                <a href={`${localePath(locale, "/")}#occasions`} className="transition-colors hover:text-gold">
                  {t("occasions")}
                </a>
              </li>
              <li aria-hidden>›</li>
              <li aria-current="page" className="font-semibold text-foreground">
                {occasion.name}
              </li>
            </ol>
          </nav>
        </>
      }
      headingExtra={
        occasion.cta && ctaHref ? (
          <a
            href={ctaHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-forest bg-card px-5 font-semibold text-forest hover:bg-muted md:inline-flex"
          >
            <MessageCircle aria-hidden className="size-5" />
            {occasion.cta.label}
          </a>
        ) : null
      }
      footer={
        <>
          {wraps.length ? (
            <section className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl bg-forest px-5 py-5 text-ivory md:flex-nowrap md:px-7">
              <span
                aria-hidden
                className="flex size-12 shrink-0 items-center justify-center rounded-full bg-ivory/10 text-sand"
              >
                <Gift className="size-6" strokeWidth={1.8} />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h2 className="font-display text-2xl font-bold">{t("completeTitle")}</h2>
                <p className="text-sm text-ivory/85">{t("completeText")}</p>
              </div>
              <Link
                href="/gift"
                className="flex min-h-11 w-full items-center justify-center rounded-[10px] bg-ivory px-6 text-sm font-bold text-forest hover:bg-sand md:w-auto"
              >
                {t("completeCta")}
              </Link>
            </section>
          ) : null}
          <div className="mt-4">
            <CircleRow title={t("others")} items={others.map((o) => ({ ...o, href: `/occasion/${o.slug}` }))} />
          </div>
        </>
      }
      action={
        <ShareButton
          url={pageUrl}
          title={occasion.name}
          kind="occasion"
          labels={{
            share: ts("share"),
            whatsapp: ts("whatsapp"),
            copy: ts("copy"),
            copied: ts("copied"),
            facebook: ts("facebook"),
          }}
        />
      }
    />
  );
}
