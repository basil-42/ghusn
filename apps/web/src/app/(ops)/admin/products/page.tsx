import { prisma } from "@ghusn/db";
import { matchRanges, searchTerms, variantLabel } from "@ghusn/core";
import { Package, Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { EmptyState } from "@/components/admin/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AutoSubmitSelect } from "@/components/admin/auto-submit-select";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import {
  PRODUCT_SORTS,
  PRODUCT_STATUS_FILTERS,
  READINESS_LABELS,
  listCategories,
  listProducts,
  productReadiness,
  productStatusCounts,
  suggestProductNames,
  type ProductSort,
  type ProductStatusFilter,
} from "@/lib/catalog";
import { formatAmount, formatRelative } from "@/lib/format";
import { RestoreProductForm } from "./restore-product-form";
import { InlinePrice, PickCard, PickProvider } from "./pick-list";
import { imageUrl } from "@/lib/product-images";
import { PageHeader } from "@/components/admin/page-header";
import { redirect } from "next/navigation";
import { findBarcodeOwner, findSharedBarcode } from "@/lib/barcode-lookup";
import { cleanScan } from "@/lib/scanner-input";
import { ProductSearchScan } from "./search-scan";
import { LiveSearch } from "@/components/admin/live-search";
import { Highlight } from "@/components/admin/highlight";

export const metadata: Metadata = { title: "المنتجات | غصن" };

type SearchParams = Promise<{
  q?: string;
  category?: string;
  page?: string;
  incomplete?: string;
  status?: string;
  sort?: string;
  view?: string;
  go?: string;
}>;

const STATUS_LABELS: Record<ProductStatusFilter, string> = {
  out: "نفد",
  low: "كمية قليلة",
  noprice: "بلا سعر",
  web: "ظاهر في المتجر",
  hidden: "مخفي من المتجر",
  incomplete: "ناقص للمتجر",
};
const STATUS_DOT: Partial<Record<ProductStatusFilter, string>> = {
  out: "bg-danger",
  low: "bg-gold",
  noprice: "bg-sand",
};
const SORT_LABELS: Record<ProductSort, string> = {
  new: "الأحدث",
  name: "الاسم",
  stock: "الأقل كمية",
  sales: "الأكثر مبيعاً (30 يوماً)",
};
const sdg = (v: string) => formatAmount(v, 0);

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requirePermission({ product: ["read"] });
  const params = await searchParams;
  const { q = "", category = "", page: pageParam } = params;
  const archived = params.view === "archived";
  // الرابط القديم ?incomplete=1 (D-106) يبقى يعمل
  const statusParam = params.incomplete === "1" ? "incomplete" : params.status;
  const status = PRODUCT_STATUS_FILTERS.find((s) => s === statusParam);
  const sort = PRODUCT_SORTS.find((s) => s === params.sort) ?? "new";
  // قارئ الباركود في البحث (D-179): باركود مسجّل يفتح منتجه مباشرة (والمكرر بين ألوان يفتح منتجه)
  const code = cleanScan(q);
  const looksLikeBarcode = /^[A-Za-z0-9-]{4,32}$/.test(code);
  // يفتح المنتج فقط بعد Enter (قارئ الباركود يضغطه وحده) — البحث الفوري أثناء الكتابة لا يقفز لصفحة (D-202)
  if (looksLikeBarcode && (await searchParams).go === "1") {
    const [owner, shared] = await Promise.all([findBarcodeOwner(code), findSharedBarcode(code)]);
    const target = owner?.productId ?? shared?.productId;
    if (target) redirect(`/admin/products/${target}`);
  }
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const [categories, { items, pages }, counts] = await Promise.all([
    listCategories(),
    listProducts({ q, categoryId: category || undefined, status, sort, archived, page }),
    productStatusCounts({ q, categoryId: category || undefined }),
  ]);
  const terms = searchTerms(q);
  // «هل تقصدين؟» (D-202): فقط حين لا نتيجة لبحث نصي
  const suggestions = items.length === 0 && q && !/^\d+$/.test(code) ? await suggestProductNames(q) : [];
  const canCreate = roleCan(session.user.role, { product: ["create"] });
  const canRestore = roleCan(session.user.role, { product: ["delete"] });
  const canSeeStock = roleCan(session.user.role, { stock: ["read"] });
  const canHide = roleCan(session.user.role, { product: ["update"] });
  const canPrice = roleCan(session.user.role, { price: ["approve"] });
  // من أرشف ومتى (سجل التدقيق)
  const archivedBy = archived
    ? new Map(
        (
          await prisma.auditEvent.findMany({
            where: { type: "PRODUCT_ARCHIVED", href: { in: items.map((p) => `/admin/products/${p.id}`) } },
            orderBy: { createdAt: "asc" },
            select: { href: true, createdAt: true, actor: { select: { name: true } } },
          })
        ).map((e) => [e.href, e]),
      )
    : null;
  const href = (over: { status?: string | null; page?: number; view?: string | null }) => {
    const next = {
      q,
      category,
      sort: sort === "new" ? "" : sort,
      status: over.status === undefined ? (status ?? "") : (over.status ?? ""),
      view: over.view === undefined ? (archived ? "archived" : "") : (over.view ?? ""),
      page: over.page && over.page > 1 ? String(over.page) : "",
    };
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]).toString();
    return `/admin/products${qs ? `?${qs}` : ""}`;
  };
  const pageHref = (p: number) => href({ page: p });
  const needsAction = counts.out + counts.noprice;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="المنتجات"
        description={`${counts.all.toLocaleString("en-US")} منتج${needsAction ? ` · ${needsAction.toLocaleString("en-US")} يحتاج تصرفاً` : ""}`}
        actions={
          canCreate ? (
            <Button asChild>
              <Link href="/admin/products/new">
                <Plus aria-hidden /> إضافة منتج
              </Link>
            </Button>
          ) : null
        }
      />

      <nav aria-label="النشطة والمؤرشفة" className="flex gap-5 border-b border-border text-sm font-semibold">
        {[
          { label: "النشطة", n: counts.all, on: !archived, to: href({ view: null, status: null, page: 1 }) },
          {
            label: "المؤرشفة",
            n: counts.archived,
            on: archived,
            to: href({ view: "archived", status: null, page: 1 }),
          },
        ].map((t) => (
          <Link
            key={t.label}
            href={t.to}
            aria-current={t.on ? "page" : undefined}
            className={`-mb-px flex min-h-11 items-center gap-2 border-b-[3px] px-1 ${t.on ? "border-forest text-forest" : "border-transparent text-muted-foreground hover:text-forest"}`}
          >
            {t.label}
            <span className="rounded-full bg-muted px-2 text-xs tabular-nums">{t.n.toLocaleString("en-US")}</span>
          </Link>
        ))}
      </nav>

      <form className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_12rem_12rem]" role="search">
        <div className="col-span-2 flex gap-2 sm:col-span-1">
          <LiveSearch initial={q} />
          <ProductSearchScan canCreate={canCreate} />
        </div>
        {status ? <input type="hidden" name="status" value={status} /> : null}
        {archived ? <input type="hidden" name="view" value="archived" /> : null}
        <AutoSubmitSelect name="category" defaultValue={category} aria-label="القسم">
          <option value="">كل الأقسام</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nameAr}
            </option>
          ))}
        </AutoSubmitSelect>
        {archived ? (
          <span className="hidden sm:block" />
        ) : (
          <AutoSubmitSelect name="sort" defaultValue={sort} aria-label="الترتيب">
            {PRODUCT_SORTS.filter((s) => s !== "stock" || canSeeStock).map((s) => (
              <option key={s} value={s}>
                ترتيب: {SORT_LABELS[s]}
              </option>
            ))}
          </AutoSubmitSelect>
        )}
      </form>

      {archived ? null : (
        <div className="flex flex-wrap gap-2" aria-label="الحالة">
          {[null, ...PRODUCT_STATUS_FILTERS.filter((f) => canSeeStock || (f !== "out" && f !== "low"))].map((f) => {
            const on = (status ?? null) === f;
            const n = f ? counts[f] : counts.all;
            if (f && !n && !on) return null;
            return (
              <Link
                key={f ?? "all"}
                href={href({ status: on && f ? null : f, page: 1 })}
                aria-pressed={on}
                className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm ${on ? "border-forest bg-forest text-ivory" : "border-border bg-card hover:border-sage"}`}
              >
                {f && STATUS_DOT[f] ? <span aria-hidden className={`size-2 rounded-full ${STATUS_DOT[f]}`} /> : null}
                {f ? STATUS_LABELS[f] : "الكل"}
                <b className="tabular-nums">{n.toLocaleString("en-US")}</b>
              </Link>
            );
          })}
        </div>
      )}

      {suggestions.length ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-gold/60 bg-gold/10 px-4 py-3">
          <span>
            لا نتائج لـ «{q}». هل تقصدين:{" "}
            <Link href={`/admin/products/${suggestions[0]!.id}`} className="font-bold underline underline-offset-4">
              {suggestions[0]!.name}
            </Link>
            ؟
          </span>
          {suggestions.length > 1 ? (
            <span className="text-sm text-muted-foreground">
              وأيضاً:{" "}
              {suggestions.slice(1).map((sg, i) => (
                <span key={sg.id}>
                  {i ? "، " : ""}
                  <Link href={`/admin/products/${sg.id}`} className="underline underline-offset-4">
                    {sg.name}
                  </Link>
                </span>
              ))}
            </span>
          ) : null}
        </div>
      ) : null}

      {items.length === 0 ? (
        archived ? (
          <EmptyState icon={Package} title="لا منتجات مؤرشفة." hint="المنتج المؤرشف يظهر هنا ويمكن استرجاعه." />
        ) : status === "incomplete" && !q && !category ? (
          <EmptyState
            icon={Package}
            title="كل منتجات المتجر مكتملة."
            hint="لا منتج ظاهر في المتجر ينقصه صورة أو سعر أو وصف."
          />
        ) : q || category || status ? (
          <EmptyState
            icon={Search}
            title="لا توجد نتائج مطابقة."
            hint={
              canCreate && /^\d{6,}$/.test(code)
                ? `الباركود ${code} غير مسجّل لأي منتج.`
                : "جرّبي كلمة أخرى أو جزءاً من الاسم أو الباركود، أو أزيلي الفلتر."
            }
            action={
              canCreate && /^\d{6,}$/.test(code)
                ? { href: `/admin/products/new?barcode=${encodeURIComponent(code)}`, label: "إضافة منتج بهذا الباركود" }
                : { href: "/admin/products", label: "عرض كل المنتجات" }
            }
          />
        ) : (
          <EmptyState
            icon={Package}
            title="لا توجد منتجات بعد."
            hint="أضيفي المنتجات يدوياً، أو استوردي شحنة من ملف Excel فتُنشأ منتجاتها تلقائياً."
            action={canCreate ? { href: "/admin/products/new", label: "إضافة أول منتج" } : null}
          />
        )
      ) : (
        <ListWrap archived={archived} canHide={canHide} canPrice={canPrice}>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {items.map((p) => {
              const first = p.variants[0];
              const main = p.images[0];
              const missing = archived ? null : productReadiness(p);
              const live = p.variants.filter((v) => v.isActive);
              const { min, max } = p.price;
              const out = canSeeStock && p.stockState === "OUT";
              const archivedInfo = archivedBy?.get(`/admin/products/${p.id}`);
              const body = (
                <>
                  <div className="flex items-start gap-3">
                    {main ? (
                      <Image
                        src={imageUrl(main.key, "thumb")}
                        alt=""
                        width={56}
                        height={56}
                        unoptimized
                        className="size-14 shrink-0 rounded-lg border border-border object-cover"
                      />
                    ) : (
                      <div className="size-14 shrink-0 rounded-lg border border-dashed border-border bg-muted" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-bold">
                            <Highlight text={p.nameAr} ranges={matchRanges(p.nameAr, terms)} />
                          </p>
                          <p className="text-sm text-muted-foreground">{p.category.nameAr}</p>
                        </div>
                        {p.type === "STOCK" ? (
                          live.length === 1 && !archived ? (
                            // متغير واحد: يُعدَّل السعر من البطاقة لمن يملك اعتماد الأسعار (D-209)
                            <InlinePrice variantId={live[0]?.id ?? null} priceSdg={min ?? null} />
                          ) : min ? (
                            <span className="shrink-0 font-bold whitespace-nowrap tabular-nums">
                              {min === max ? `${sdg(min)} ج.س` : `${sdg(min)} – ${sdg(max ?? min)}`}
                            </span>
                          ) : (
                            <span className="shrink-0 text-sm text-muted-foreground">بلا سعر</span>
                          )
                        ) : null}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm">
                        {canSeeStock && p.stockQty !== null ? (
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${out ? "text-danger" : p.stockState === "LOW" ? "text-warning" : ""}`}
                          >
                            <span
                              aria-hidden
                              className={`size-2 rounded-full ${out ? "bg-danger" : p.stockState === "LOW" ? "bg-gold" : "bg-sage"}`}
                            />
                            {out ? "نفد" : `${formatAmount(p.stockQty, 0)}${p.stockState === "LOW" ? " · قليل" : ""}`}
                          </span>
                        ) : null}
                        {p.type === "MATERIAL" ? <Badge>مادة تغليف</Badge> : null}
                        {!archived && !p.isActive ? <Badge variant="warning">غير نشط</Badge> : null}
                        {!archived && p.type === "STOCK" ? (
                          p.isWebVisible ? (
                            <Badge variant="success">في المتجر</Badge>
                          ) : (
                            <Badge>مخفي من المتجر</Badge>
                          )
                        ) : null}
                        {p.type === "STOCK" && p.price.missing && min ? (
                          <Badge variant="warning">متغير بلا سعر</Badge>
                        ) : null}
                        {!archived && out && p.isWebVisible ? (
                          <Badge variant="destructive">يظهر «نفد حالياً»</Badge>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  {live.length > 1 ? (
                    <p className="text-sm text-muted-foreground">
                      {live.length} متغيرات:{" "}
                      {live
                        .slice(0, 4)
                        .map((v) =>
                          canSeeStock && p.type === "STOCK"
                            ? `${variantLabel(v)} ${formatAmount(v.stockLevel?.qty.toString() ?? "0", 0)}`
                            : variantLabel(v),
                        )
                        .join(" · ")}
                      {live.length > 4 ? "…" : ""}
                    </p>
                  ) : null}
                  {missing?.length ? (
                    <p className="flex flex-wrap items-center gap-1 text-xs">
                      <span className="font-semibold text-warning">ينقصه:</span>
                      {missing.map((k) => (
                        <span key={k} className="rounded-full bg-gold/15 px-2 py-0.5 font-semibold text-warning">
                          {READINESS_LABELS[k]}
                        </span>
                      ))}
                    </p>
                  ) : null}
                  {first ? (
                    <p dir="ltr" className="mt-auto text-end text-sm tabular-nums text-muted-foreground">
                      {first.sku} · {first.barcode}
                    </p>
                  ) : null}
                </>
              );
              return (
                <li key={p.id}>
                  {archived ? (
                    <div className="flex h-full flex-col gap-2 rounded-2xl border border-border bg-card p-4">
                      {body}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                        <span className="text-xs text-muted-foreground">
                          أُرشف {p.deletedAt ? formatRelative(p.deletedAt) : ""}
                          {archivedInfo?.actor ? ` · ${archivedInfo.actor.name}` : ""}
                        </span>
                        {canRestore ? <RestoreProductForm productId={p.id} name={p.nameAr} /> : null}
                      </div>
                    </div>
                  ) : (
                    <PickCard
                      id={p.id}
                      href={`/admin/products/${p.id}`}
                      name={p.nameAr}
                      className={`flex h-full w-full flex-col gap-2 rounded-2xl border bg-card p-4 transition-colors hover:border-sage ${out ? "border-danger/40" : "border-border"}`}
                    >
                      {body}
                    </PickCard>
                  )}
                </li>
              );
            })}
          </ul>
        </ListWrap>
      )}

      {pages > 1 ? (
        <nav aria-label="الصفحات" className="flex items-center justify-center gap-3">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={pageHref(page - 1)}>السابق</Link>
            </Button>
          ) : null}
          <span className="text-sm tabular-nums">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={pageHref(page + 1)}>التالي</Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

/** التحديد والإجراءات الجماعية للمنتجات النشطة فقط (D-209) — المؤرشفة لها «استرجاع» في بطاقتها. */
function ListWrap({
  archived,
  canHide,
  canPrice,
  children,
}: {
  archived: boolean;
  canHide: boolean;
  canPrice: boolean;
  children: React.ReactNode;
}) {
  if (archived) return <>{children}</>;
  return (
    <PickProvider canHide={canHide} canPrice={canPrice}>
      {children}
    </PickProvider>
  );
}
