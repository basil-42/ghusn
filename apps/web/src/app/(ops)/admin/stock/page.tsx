import { dec, plainNumber, type StockReviewFlag } from "@ghusn/core";
import { ClipboardCheck, Plus, ScanBarcode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmitSelect } from "@/components/admin/auto-submit-select";
import { ExportLink } from "@/components/admin/export-button";
import { LiveSearch } from "@/components/admin/live-search";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { listCategoryOptions } from "@/lib/catalog";
import { getRateAt } from "@/lib/exchange-rates";
import { formatAmount, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { STOCK_FILTERS, STOCK_SORTS, listStock, type StockFilter, type StockSort } from "@/lib/stock";
import { countPendingFor, pendingByVariant } from "@/lib/stock-adjustments";
import { COUNT_STATUS_LABELS, activeCount } from "@/lib/stock-counts";
import { PageHeader } from "@/components/admin/page-header";

export const metadata: Metadata = { title: "المخزون | غصن" };

const UNIT_LABEL: Record<string, string> = { PIECE: "حبة", METER: "متر", SHEET: "ورقة" };

const FILTER_LABELS: Record<StockFilter, string> = {
  out: "نفد",
  low: "قليل",
  negative: "سالب",
  review: "⚑ تحتاج مراجعة",
};
const SORT_LABELS: Record<StockSort, string> = {
  name: "الاسم",
  value: "القيمة الأعلى",
  qty: "الأقل كمية",
  recent: "آخر حركة",
};
const FLAG_LABELS: Record<StockReviewFlag, string> = {
  LOSS: "يُباع بخسارة",
  LOW_MARGIN: "هامش أقل من الحد الأدنى",
  NO_COST: "رصيد بلا تكلفة",
  ODD_PRICE: "سعر شاذ مقارنة بمتغيراته",
  NEGATIVE: "رصيد سالب — يحتاج عدّاً",
};
const DANGER: ReadonlySet<StockReviewFlag> = new Set(["LOSS", "NEGATIVE"]);
const PRICE_FLAGS: ReadonlySet<StockReviewFlag> = new Set(["LOSS", "LOW_MARGIN", "ODD_PRICE"]);

type Params = Promise<{ q?: string; f?: string; category?: string; sort?: string; page?: string }>;

export default async function StockPage({ searchParams }: { searchParams: Params }) {
  const session = await requirePermission({ stock: ["read"] });
  const params = await searchParams;
  const q = params.q ?? "";
  const category = params.category ?? "";
  const filter = STOCK_FILTERS.find((x) => x === params.f);
  // التكلفة والقيمة للمالك والمديرة فقط — لا تُرسل للموظفة أصلاً
  const withCost = roleCan(session.user.role, { cost: ["read"] });
  const sort = STOCK_SORTS.find((x) => x === params.sort && (x !== "value" || withCost)) ?? "name";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const canAdjust = roleCan(session.user.role, { stock: ["adjust"] });
  const [{ rows, total, pages, counts, summary }, categories, rate, pendingCount, count] = await Promise.all([
    listStock({ query: q, categoryId: category || undefined, filter, sort, page, withCost }),
    listCategoryOptions(),
    withCost ? getRateAt("SDG", new Date()) : null,
    canAdjust ? countPendingFor({ id: session.user.id, role: session.user.role }) : 0,
    canAdjust ? activeCount() : null,
  ]);
  const pending = canAdjust ? await pendingByVariant(rows.map((r) => r.variantId)) : new Map<string, string>();
  const totalValueUsd = summary.totalValueUsd;
  const href = (over: { f?: string | null; page?: number }) => {
    const next = {
      q,
      category,
      sort: sort === "name" ? "" : sort,
      f: over.f === undefined ? (filter ?? "") : (over.f ?? ""),
      page: over.page && over.page > 1 ? String(over.page) : "",
    };
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]).toString();
    return `/admin/stock${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="المخزون"
        description="الرصيد الحالي لكل صنف، والتسويات والجرد."
        actions={
          canAdjust || withCost ? (
            <>
              {withCost ? <ExportLink href="/admin/export/stock" /> : null}
              {canAdjust ? (
                <>
                  <Button asChild variant="outline">
                    <Link href="/admin/stock/adjustments">
                      <ClipboardCheck aria-hidden /> التسويات
                      {pendingCount ? (
                        <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-gold px-1.5 text-xs font-bold text-card">
                          {pendingCount}
                        </span>
                      ) : null}
                    </Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/admin/stock/counts">
                      <ScanBarcode aria-hidden /> الجرد
                    </Link>
                  </Button>
                  <Button asChild>
                    <Link href="/admin/stock/adjustments/new">
                      <Plus aria-hidden /> تسوية جديدة
                    </Link>
                  </Button>
                </>
              ) : null}
            </>
          ) : null
        }
      />

      {count ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-sand bg-card p-4">
          <ScanBarcode aria-hidden className="size-5 text-warning" />
          <span className="flex-1 font-semibold">
            {COUNT_STATUS_LABELS[count.status]} · <bdi dir="ltr">{count.number}</bdi>
          </span>
          <Button asChild size="sm">
            <Link href={count.status === "OPEN" ? `/admin/stock/counts/${count.id}/count` : `/admin/stock/counts`}>
              {count.status === "OPEN" ? "متابعة العد" : "فتح"}
            </Link>
          </Button>
        </div>
      ) : null}

      {/* الملخص للمخزون كله — لا يتغير بالبحث (D-203) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {totalValueUsd !== null ? (
          <div className="rounded-2xl bg-muted px-4 py-3">
            <p className="text-xs text-muted-foreground">قيمة المخزون بالتكلفة</p>
            <p className="text-xl font-bold tabular-nums">
              <bdi dir="ltr">{formatAmount(totalValueUsd)} $</bdi>
            </p>
            {rate ? (
              <p className="text-xs text-muted-foreground tabular-nums">
                ≈ {formatAmount(dec(totalValueUsd).mul(rate).toFixed(0), 0)} ج.س بسعر اليوم
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="rounded-2xl bg-muted px-4 py-3">
          <p className="text-xs text-muted-foreground">أصناف عليها رصيد</p>
          <p className="text-xl font-bold tabular-nums">
            {summary.stockedItems.toLocaleString("en-US")} / {summary.totalItems.toLocaleString("en-US")}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">{formatAmount(summary.pieces, 0)} قطعة</p>
        </div>
        <Link href={href({ f: "out", page: 1 })} className="rounded-2xl bg-muted px-4 py-3 hover:bg-danger/10">
          <p className="text-xs text-muted-foreground">نفد</p>
          <p className={cn("text-xl font-bold tabular-nums", summary.out ? "text-danger" : "")}>{summary.out}</p>
        </Link>
        <Link href={href({ f: "review", page: 1 })} className="rounded-2xl bg-muted px-4 py-3 hover:bg-gold/15">
          <p className="text-xs text-muted-foreground">تحتاج مراجعة</p>
          <p className={cn("text-xl font-bold tabular-nums", summary.review ? "text-warning" : "")}>{summary.review}</p>
          {summary.loss ? <p className="text-xs font-semibold text-danger">{summary.loss} يُباع بخسارة</p> : null}
        </Link>
      </div>

      <form className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_12rem_12rem]" role="search">
        <div className="col-span-2 sm:col-span-1">
          <LiveSearch initial={q} />
        </div>
        {filter ? <input type="hidden" name="f" value={filter} /> : null}
        <AutoSubmitSelect name="category" defaultValue={category} aria-label="القسم">
          <option value="">كل الأقسام</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nameAr}
            </option>
          ))}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="sort" defaultValue={sort} aria-label="الترتيب">
          {STOCK_SORTS.filter((s) => s !== "value" || withCost).map((s) => (
            <option key={s} value={s}>
              ترتيب: {SORT_LABELS[s]}
            </option>
          ))}
        </AutoSubmitSelect>
      </form>

      <nav className="flex flex-wrap gap-2" aria-label="تصفية">
        {[null, ...STOCK_FILTERS].map((f) => {
          const on = (filter ?? null) === f;
          const n = f ? counts[f] : counts.all;
          if (f && !n && !on) return null;
          return (
            <Link
              key={f ?? "all"}
              href={href({ f: on && f ? null : f, page: 1 })}
              aria-pressed={on}
              className={cn(
                "inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm",
                on ? "border-forest bg-forest text-ivory" : "border-border bg-card hover:border-sage",
              )}
            >
              {f === "out" || f === "negative" ? <span aria-hidden className="size-2 rounded-full bg-danger" /> : null}
              {f === "low" ? <span aria-hidden className="size-2 rounded-full bg-gold" /> : null}
              {f ? FILTER_LABELS[f] : "الكل"}
              <b className="tabular-nums">{n.toLocaleString("en-US")}</b>
            </Link>
          );
        })}
      </nav>

      <Card className="p-0">
        {rows.length === 0 ? (
          <p className="p-6 text-center text-muted-foreground">لا توجد أصناف مطابقة.</p>
        ) : (
          <>
            {/* الجوال: بطاقة لكل صنف */}
            <ul className="divide-y divide-border sm:hidden">
              {rows.map((r) => (
                <li
                  key={r.variantId}
                  className={cn("flex flex-col gap-1.5 p-4", r.flags.some((x) => DANGER.has(x)) && "bg-danger/5")}
                >
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/admin/stock/${r.variantId}`} className="min-w-0 font-semibold hover:underline">
                      {r.label}
                    </Link>
                    <Qty r={r} />
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    <bdi dir="ltr">{r.sku}</bdi>
                    {r.priceSdg ? ` · ${formatAmount(r.priceSdg, 0)} ج.س` : " · بلا سعر"}
                    {r.valueUsd && dec(r.valueUsd).gt(0) ? ` · ${formatAmount(r.valueUsd)} $` : ""}
                    {r.lastMovedAt ? ` · آخر حركة ${formatRelative(r.lastMovedAt)}` : ""}
                  </p>
                  <Flags r={r} pending={pending.get(r.variantId)} />
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/admin/stock/${r.variantId}`}>الحركات</Link>
                    </Button>
                    {canAdjust ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/admin/stock/adjustments/new?variant=${r.variantId}`}>تسوية</Link>
                      </Button>
                    ) : null}
                    {r.flags.some((x) => PRICE_FLAGS.has(x)) ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/admin/products/${r.productId}`}>تعديل السعر</Link>
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>المنتج</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>الرصيد</TableHead>
                    <TableHead>السعر</TableHead>
                    {withCost ? (
                      <>
                        <TableHead>متوسط التكلفة $</TableHead>
                        <TableHead>القيمة $</TableHead>
                      </>
                    ) : null}
                    <TableHead>
                      <span className="sr-only">إجراءات</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.variantId} className={cn(r.flags.some((x) => DANGER.has(x)) && "bg-danger/5")}>
                      <TableCell>
                        <Link href={`/admin/stock/${r.variantId}`} className="hover:underline">
                          {r.label}
                        </Link>
                        <Flags r={r} pending={pending.get(r.variantId)} />
                      </TableCell>
                      <TableCell>
                        <bdi dir="ltr" className="text-sm text-muted-foreground">
                          {r.sku}
                        </bdi>
                      </TableCell>
                      <TableCell>
                        <Qty r={r} />
                      </TableCell>
                      <TableCell className="tabular-nums whitespace-nowrap">
                        {r.priceSdg ? (
                          `${formatAmount(r.priceSdg, 0)} ج.س`
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      {withCost ? (
                        <>
                          <TableCell className="tabular-nums">
                            {r.avgCostUsd ? formatAmount(r.avgCostUsd) : ""}
                          </TableCell>
                          <TableCell className="tabular-nums">{r.valueUsd ? formatAmount(r.valueUsd) : ""}</TableCell>
                        </>
                      ) : null}
                      <TableCell>
                        <div className="flex justify-end gap-2">
                          {r.flags.some((x) => PRICE_FLAGS.has(x)) ? (
                            <Button asChild variant="outline" size="sm">
                              <Link href={`/admin/products/${r.productId}`}>تعديل السعر</Link>
                            </Button>
                          ) : null}
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/admin/stock/${r.variantId}`}>الحركات</Link>
                          </Button>
                          {canAdjust ? (
                            <Button asChild variant="outline" size="sm">
                              <Link href={`/admin/stock/adjustments/new?variant=${r.variantId}`}>تسوية</Link>
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>

      <nav
        aria-label="الصفحات"
        className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground"
      >
        <span className="tabular-nums">
          {total
            ? `${((page - 1) * 50 + 1).toLocaleString("en-US")}–${Math.min(page * 50, total).toLocaleString("en-US")} من ${total.toLocaleString("en-US")}`
            : ""}
        </span>
        {pages > 1 ? (
          <span className="flex items-center gap-3">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={href({ page: page - 1 })}>السابق</Link>
              </Button>
            ) : null}
            <span className="tabular-nums">
              {page} / {pages}
            </span>
            {page < pages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={href({ page: page + 1 })}>التالي</Link>
              </Button>
            ) : null}
          </span>
        ) : null}
      </nav>
    </div>
  );
}

type Row = Awaited<ReturnType<typeof listStock>>["rows"][number];

function Qty({ r }: { r: Row }) {
  const tone = r.state === "NEGATIVE" || r.state === "OUT" ? "text-danger" : r.state === "LOW" ? "text-warning" : "";
  const dot = r.state === "NEGATIVE" || r.state === "OUT" ? "bg-danger" : r.state === "LOW" ? "bg-gold" : "bg-sage";
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-semibold whitespace-nowrap tabular-nums", tone)}>
      <span aria-hidden className={cn("size-2 rounded-full", dot)} />
      <bdi dir="ltr">{plainNumber(r.qty)}</bdi> {UNIT_LABEL[r.unit] ?? r.unit}
    </span>
  );
}

function Flags({ r, pending }: { r: Row; pending?: string }) {
  if (!r.flags.length && !pending) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {r.flags.map((f) => (
        <span
          key={f}
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap",
            DANGER.has(f) ? "bg-danger/10 text-danger" : "bg-gold/15 text-warning",
          )}
        >
          {FLAG_LABELS[f]}
        </span>
      ))}
      {pending ? (
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-warning">
          تسوية بانتظار الاعتماد:{" "}
          <bdi dir="ltr">
            {dec(pending).gt(0) ? "+" : ""}
            {dec(pending).toFixed()}
          </bdi>
        </span>
      ) : null}
    </span>
  );
}
