import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { StoreProductCard, StoreSort } from "@/lib/storefront";
import { ProductCard } from "./product-card";

export const SORTS: { value: StoreSort; key: "sortNewest" | "sortPriceAsc" | "sortPriceDesc" }[] = [
  { value: "newest", key: "sortNewest" },
  { value: "price-asc", key: "sortPriceAsc" },
  { value: "price-desc", key: "sortPriceDesc" },
];

export const parseSort = (s: unknown): StoreSort => SORTS.find((x) => x.value === s)?.value ?? "newest";

/** قائمة منتجات بترتيب (القسم، المناسبة، نتائج البحث). query تُحفظ مع الترتيب (مثل q للبحث). */
export async function ProductListing({
  title,
  subtitle,
  pathname,
  query = {},
  sort,
  products,
  empty,
  cover = null,
  action = null,
  countKey = "products",
  breadcrumb = null,
  headingExtra = null,
  footer = null,
}: {
  /** كلمة العدد: «منتج» للأقسام والبحث، و«هدية» للمناسبات كما في الرئيسية (D-171) */
  countKey?: "products" | "gifts";
  /** مسار التنقل فوق الصفحة */
  breadcrumb?: React.ReactNode;
  /** عنصر إضافي تحت أزرار الترتيب (زر المناسبة الخاص) */
  headingExtra?: React.ReactNode;
  /** ما بعد شبكة المنتجات («أكمل هديتك»، «مناسبات أخرى») */
  footer?: React.ReactNode;
  /** زر بجانب العنوان (المشاركة في صفحة المناسبة) */
  action?: React.ReactNode;
  /** غلاف 2:1 (صفحة المناسبة، D-102): 1200px، و2000px للشاشات الحادة (D-169). */
  cover?: { src: string; wide: string } | null;
  title: string;
  subtitle?: string | null;
  pathname: string;
  query?: Record<string, string>;
  sort: StoreSort;
  products: StoreProductCard[];
  empty: string;
}) {
  const t = await getTranslations("category");

  // العنوان والعدد وأزرار الترتيب؛ داخل بطاقة الغلاف تُرصّ عمودياً بجانب الصورة
  const heading = (inCover: boolean) => (
    <header className={inCover ? "flex flex-col gap-4 md:ps-4" : "flex flex-wrap items-end justify-between gap-3"}>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-4xl font-bold">{title}</h1>
          {action}
        </div>
        {subtitle ? <p className="max-w-2xl text-muted-foreground">{subtitle}</p> : null}
        <p className="text-muted-foreground">{t(countKey, { count: products.length })}</p>
      </div>
      {products.length > 1 ? (
        <nav aria-label={t("sort")} className="flex flex-wrap gap-1">
          {SORTS.map((x) => (
            <Link
              key={x.value}
              href={{ pathname, query: x.value === "newest" ? query : { ...query, sort: x.value } }}
              aria-current={x.value === sort ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                x.value === sort ? "border-forest bg-forest text-ivory" : "border-line bg-card hover:bg-muted"
              }`}
            >
              {t(x.key)}
            </Link>
          ))}
        </nav>
      ) : null}
      {headingExtra ? <div className={inCover ? "" : "w-full"}>{headingExtra}</div> : null}
    </header>
  );

  return (
    <div className={`mx-auto flex max-w-[1240px] flex-col gap-6 px-4 md:px-6 ${breadcrumb ? "pt-6 pb-10" : "py-10"}`}>
      {breadcrumb}
      {cover ? (
        // الغلاف (D-170): على الجوال صورة كاملة 2:1 فوق العنوان؛ على الكمبيوتر بطاقة واحدة — العنوان والوصف
        // والترتيب في نصف، والصورة كاملة 2:1 في النصف الآخر (بدل غلاف بعرض الصفحة كان كبيراً جداً، D-169)
        <section className="flex flex-col gap-6 md:grid md:grid-cols-2 md:items-center md:gap-8 md:rounded-2xl md:border md:border-line md:bg-card md:p-4">
          <div className="relative order-first aspect-[2/1] overflow-hidden rounded-[14px] bg-muted md:order-last md:rounded-xl">
            {/* eslint-disable-next-line @next/next/no-img-element -- WebP جاهزة بمقاسين من /media (srcSet) */}
            <img
              src={cover.src}
              srcSet={`${cover.src} 1200w, ${cover.wide} 2000w`}
              sizes="(min-width: 1240px) 580px, (min-width: 768px) 50vw, calc(100vw - 32px)"
              alt=""
              fetchPriority="high"
              className="absolute inset-0 size-full object-cover"
            />
          </div>
          {heading(true)}
        </section>
      ) : (
        heading(false)
      )}
      {products.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:gap-3.5 lg:grid-cols-4 xl:grid-cols-5">
          {products.map((p) => (
            <li key={p.id} className="flex">
              <ProductCard product={p} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-line bg-card p-6 text-muted-foreground">{empty}</p>
      )}
      {footer}
    </div>
  );
}
