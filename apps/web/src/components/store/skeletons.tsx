import { useTranslations } from "next-intl";

/**
 * هياكل التحميل في المتجر (D-167): تظهر فوراً عند الانتقال (loading.tsx) بنفس مقاسات الصفحة الحقيقية،
 * فلا تقفز الصفحة حين تمتلئ. الرأس والتذييل خارجها (في القالب) فلا يختفيان. للقارئ الآلي: «جارٍ التحميل».
 */

function Skel({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skel rounded-lg ${className}`} />;
}

function Busy({ children, className }: { children: React.ReactNode; className: string }) {
  const t = useTranslations("nav");
  return (
    <div role="status" aria-busy="true" data-skeleton className={className}>
      <span className="sr-only">{t("loading")}</span>
      {children}
    </div>
  );
}

/** بطاقة منتج: نفس الإطار والصورة المربعة والسطرين والسعر وزر «+» */
export function ProductCardSkeleton() {
  return (
    <div className="flex w-full flex-col overflow-hidden rounded-xl border border-line bg-card">
      <Skel className="aspect-square rounded-none" />
      <div className="flex flex-1 flex-col gap-2 p-3">
        <Skel className="h-3 w-1/3" />
        <Skel className="h-4 w-11/12" />
        <Skel className="h-4 w-2/3" />
        <div className="mt-auto flex items-end justify-between gap-2 pt-1.5">
          <Skel className="h-4 w-1/2" />
          <Skel className="size-11 shrink-0 rounded-[9px]" />
        </div>
      </div>
    </div>
  );
}

export function ProductGridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 lg:gap-3.5 xl:grid-cols-5">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex">
          <ProductCardSkeleton />
        </li>
      ))}
    </ul>
  );
}

/** القسم والمناسبة و«كل المنتجات» والبحث (نفس قالب ProductListing) */
export function ListingSkeleton({ banner = true }: { banner?: boolean }) {
  return (
    <Busy className={`mx-auto flex max-w-[1240px] flex-col gap-6 px-4 md:px-6 ${banner ? "pt-6 pb-10" : "py-10"}`}>
      {banner ? <Skel className="h-4 w-56" /> : null}
      {banner ? (
        // صفحة المناسبة (D-170): الغلاف فوق العنوان على الجوال، وبجانبه في بطاقة على الكمبيوتر
        <div className="flex flex-col gap-6 md:grid md:grid-cols-2 md:items-center md:gap-8 md:rounded-2xl md:border md:border-line md:bg-card md:p-4">
          <Skel className="order-first aspect-[2/1] rounded-[14px] md:order-last md:rounded-xl" />
          <div className="flex flex-col gap-4 md:ps-4">
            <div className="flex flex-col gap-2">
              <Skel className="h-9 w-48" />
              <Skel className="h-4 w-64 max-w-full" />
              <Skel className="h-4 w-24" />
            </div>
            <div className="flex gap-1">
              <Skel className="h-11 w-24 rounded-full" />
              <Skel className="h-11 w-28 rounded-full" />
              <Skel className="h-11 w-28 rounded-full" />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-2">
            <Skel className="h-9 w-48" />
            <Skel className="h-4 w-24" />
          </div>
          <div className="flex gap-1">
            <Skel className="h-11 w-24 rounded-full" />
            <Skel className="h-11 w-28 rounded-full" />
            <Skel className="h-11 w-28 rounded-full" />
          </div>
        </div>
      )}
      <ProductGridSkeleton />
    </Busy>
  );
}

/** الرئيسية: البانر وبطاقتا الجانب، ثم الأقسام، ثم المنتجات */
export function HomeSkeleton() {
  return (
    <Busy className="mx-auto flex max-w-[1240px] flex-col gap-10 px-4 pt-5 pb-4 md:px-6">
      <section className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Skel className="aspect-[4/5] max-h-[560px] w-full rounded-[14px] md:aspect-auto md:h-[360px]" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 lg:grid-rows-2">
          <Skel className="h-24 rounded-[14px] lg:h-auto" />
          <Skel className="h-24 rounded-[14px] lg:h-auto" />
        </div>
      </section>
      <section className="flex flex-col gap-4">
        <Skel className="h-7 w-40" />
        <div className="flex gap-3 overflow-hidden lg:grid lg:grid-cols-8">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex w-[76px] shrink-0 flex-col items-center gap-2 lg:w-auto">
              <Skel className="size-[68px] rounded-full lg:size-[84px]" />
              <Skel className="h-3 w-14" />
            </div>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-4">
        <Skel className="h-7 w-40" />
        <ProductGridSkeleton count={5} />
      </section>
    </Busy>
  );
}

/** صفحة المنتج: المعرض (مربع + صور صغيرة) ثم الاسم والسعر والخيارات والزر */
export function ProductSkeleton() {
  return (
    <Busy className="mx-auto flex max-w-[1240px] flex-col gap-6 px-4 py-8 md:px-6">
      <Skel className="h-4 w-56" />
      <div className="grid gap-6 md:grid-cols-[55fr_45fr] md:gap-8 lg:gap-12">
        <div className="flex min-w-0 flex-col gap-3">
          <Skel className="aspect-square w-full rounded-2xl" />
          <div className="flex gap-2">
            <Skel className="size-16 rounded-lg" />
            <Skel className="size-16 rounded-lg" />
            <Skel className="size-16 rounded-lg" />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Skel className="h-4 w-24" />
            <Skel className="h-9 w-4/5" />
            <Skel className="h-7 w-36" />
          </div>
          <div className="flex gap-2">
            <Skel className="h-11 w-24 rounded-full" />
            <Skel className="h-11 w-24 rounded-full" />
          </div>
          <Skel className="h-12 w-full rounded-xl" />
          <Skel className="h-12 w-full rounded-xl" />
          <Skel className="h-32 w-full rounded-2xl" />
        </div>
      </div>
    </Busy>
  );
}

/** صفحة عامة (السلة، التتبع، عن غصن…): عنوان وكتل نص — بلا أسعار قبل حسابها من الخادم */
export function PageSkeleton() {
  return (
    <Busy className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-10">
      <Skel className="h-10 w-52" />
      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-3">
          <Skel className="h-24 w-full rounded-2xl" />
          <Skel className="h-24 w-full rounded-2xl" />
          <Skel className="h-24 w-full rounded-2xl" />
        </div>
        <Skel className="h-56 w-full rounded-2xl" />
      </div>
    </Busy>
  );
}
