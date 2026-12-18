import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProductListing, parseSort } from "@/components/store/product-listing";
import type { Locale } from "@/i18n/routing";
import { formatAmount } from "@/lib/format";
import { onlineOffersSummary } from "@/lib/promotions";
import { alternates } from "@/lib/site";
import { listStoreProducts } from "@/lib/storefront";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "offers" });
  return { title: t("title"), description: t("subtitle"), alternates: alternates(locale, "/offers") };
}

const dayLabel = (day: string, locale: string) =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-SD-u-nu-latn", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));

/** صفحة «العروض» (D-212): كل ما عليه عرض في المتجر الآن، وأسماء العروض ونهاياتها، والتغليف المجاني. */
export default async function OffersPage({ params, searchParams }: Props) {
  const { locale: l } = await params;
  const locale = l as Locale;
  setRequestLocale(locale);
  const sort = parseSort((await searchParams).sort);
  const [t, products, summary] = await Promise.all([
    getTranslations("offers"),
    listStoreProducts(locale, { onSale: true, sort }),
    onlineOffersSummary(locale),
  ]);
  const amount = (v: string) => (locale === "ar" ? `${formatAmount(v, 0)} ج.س` : `SDG ${formatAmount(v, 0)}`);
  return (
    <ProductListing
      cover={null}
      title={t("title")}
      subtitle={t("subtitle")}
      pathname="/offers"
      sort={sort}
      products={products}
      empty={t("empty")}
      countKey="gifts"
      headingExtra={
        summary.promos.length || summary.freeWrap ? (
          <ul className="flex flex-wrap gap-2">
            {summary.promos.map((p, i) => (
              <li key={i} className="rounded-full bg-danger px-3 py-1 text-sm font-semibold text-white">
                {p.name} −{p.percent}% · {t("until", { date: dayLabel(p.endsDay, locale) })}
              </li>
            ))}
            {summary.freeWrap ? (
              <li className="rounded-full bg-forest px-3 py-1 text-sm font-semibold text-ivory">
                {t("freeWrap", { amount: amount(summary.freeWrap.minTotalSdg) })}
              </li>
            ) : null}
          </ul>
        ) : null
      }
    />
  );
}
