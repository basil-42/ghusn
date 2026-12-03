/**
 * هياكل التحميل في الإدارة ونقطة البيع (D-181): تظهر فوراً عند الضغط على رابط (loading.tsx) داخل إطار
 * الإدارة، فالقائمة والشريط العلوي يبقيان والمحتوى يظهر بأشكاله حتى تصل الصفحة. `data-skeleton` يُبقي
 * الشريط الذهبي (NavProgress) حتى يختفي الهيكل.
 */

function Skel({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skel rounded-lg ${className}`} />;
}

function Busy({ children, className = "flex flex-col gap-6" }: { children: React.ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" data-skeleton className={className}>
      <span className="sr-only">جارٍ التحميل</span>
      {children}
    </div>
  );
}

/** عنوان الصفحة ووصفها وزر جانبي (PageHeader) */
function HeaderSkel({ action = true }: { action?: boolean }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-2">
        <Skel className="h-8 w-44" />
        <Skel className="h-4 w-64 max-w-full" />
      </div>
      {action ? <Skel className="h-11 w-32 rounded-xl" /> : null}
    </div>
  );
}

/** قائمة أو جدول: بحث وتصفية، ثم صفوف (المنتجات، الطلبات، المخزون، المبيعات…) */
export function ListSkeleton() {
  return (
    <Busy>
      <HeaderSkel />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_14rem_auto]">
        <Skel className="h-11 w-full rounded-xl" />
        <Skel className="hidden h-11 w-full rounded-xl sm:block" />
        <Skel className="hidden h-11 w-24 rounded-xl sm:block" />
      </div>
      <div className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 p-4">
            <Skel className="size-12 shrink-0 rounded-lg" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skel className="h-4 w-2/3" />
              <Skel className="h-3 w-1/3" />
            </div>
            <Skel className="h-4 w-16" />
          </div>
        ))}
      </div>
    </Busy>
  );
}

/** صفحة تفاصيل أو نموذج: بطاقات حقول (منتج، طلب، شحنة، عميل، إضافة…) */
export function DetailSkeleton() {
  return (
    <Busy>
      <HeaderSkel />
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
        <Skel className="h-5 w-32" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skel className="h-4 w-24" />
              <Skel className="h-11 w-full rounded-xl" />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
        <Skel className="h-5 w-40" />
        <Skel className="h-16 w-full rounded-xl" />
        <Skel className="h-16 w-full rounded-xl" />
      </div>
    </Busy>
  );
}

/** الرئيسية والتقارير: بطاقات أرقام ورسم */
export function DashboardSkeleton() {
  return (
    <Busy>
      <HeaderSkel action={false} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <Skel className="h-3 w-20" />
            <Skel className="h-7 w-28" />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
        <Skel className="h-5 w-36" />
        <Skel className="h-48 w-full rounded-xl" />
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Skel className="h-40 w-full rounded-2xl" />
        <Skel className="h-40 w-full rounded-2xl" />
      </div>
    </Busy>
  );
}

/** نقطة البيع: خانة المسح والسلة والدفع */
export function PosSkeleton() {
  return (
    <Busy className="flex flex-col gap-4">
      <Skel className="h-14 w-full rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-3">
          <Skel className="h-24 w-full rounded-2xl" />
          <Skel className="h-24 w-full rounded-2xl" />
        </div>
        <Skel className="h-72 w-full rounded-2xl" />
      </div>
    </Busy>
  );
}
