import { dec, reportPeriodParams } from "@ghusn/core";
import type { Metadata } from "next";
import Link from "next/link";
import { AbcBadge } from "@/components/admin/abc-badge";
import { ExportLink } from "@/components/admin/export-button";
import { PageHeader } from "@/components/admin/page-header";
import { PeriodPicker } from "@/components/admin/period-picker";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";
import { ChipNav } from "@/components/admin/report-bits";
import { Card } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth/session";
import { formatAmount, formatMargin } from "@/lib/format";
import { abcReport } from "@/lib/product-report";
import { periodLine, readDayRangePeriod } from "@/lib/report-period";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "تحليل ABC | غصن" };

const CLASSES = ["A", "B", "C"] as const;
const BAR: Record<(typeof CLASSES)[number], string> = { A: "bg-forest", B: "bg-gold", C: "bg-sand" };
const usd = (v: string) => `${formatAmount(v)} $`;

function query(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  return `?${q.toString()}`;
}

/**
 * تحليل ABC (D-182): كل المنتجات مرتبة حسب مجمل الربح في الفترة — A حتى 80% من الربح، B حتى 95%،
 * والباقي C. الافتراضي آخر 90 يوماً. للمالك والمديرة (فيه التكلفة).
 */
export default async function AbcPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ report: ["read"], cost: ["read"] });
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const { period, range } = await readDayRangePeriod(params, "90");
  const cls = CLASSES.find((c) => c === one(params.cls));
  const cat = one(params.cat);
  const r = await abcReport(range, cat);
  const rows = cls ? r.rows.filter((x) => x.cls === cls) : r.rows;
  const pp = reportPeriodParams(period);
  const line = periodLine(period);
  const a = r.summary.find((s) => s.cls === "A");

  return (
    <div className="print-report flex flex-col gap-6">
      <PrintHeader title="تحليل ABC" period={line} issuedBy={session.user.name} />
      <PageHeader
        title="من أين يأتي الربح؟"
        description="تحليل ABC: المنتجات مرتبة حسب مجمل الربح — A تجلب 80% من الربح، B التالية حتى 95%، وC الباقي."
        actions={
          <>
            <ExportLink href={`/admin/export/abc${query(pp)}`} />
            <PrintButton />
          </>
        }
      />
      <PeriodPicker
        path="/admin/reports/abc"
        period={period}
        keep={{ cls, cat }}
        units={["month", "quarter", "year", "custom"]}
        compare={false}
      />

      {r.total ? (
        <Card className="flex flex-col gap-3 p-5">
          <div className="flex h-4 overflow-hidden rounded-full bg-muted" aria-hidden>
            {r.summary.map((s) =>
              s.share && dec(s.share).gt(0) ? (
                <span key={s.cls} className={BAR[s.cls]} style={{ width: `${dec(s.share).mul(100).toFixed(2)}%` }} />
              ) : null,
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {r.summary.map((s) => (
              <div key={s.cls} className="flex items-center gap-3">
                <AbcBadge cls={s.cls} />
                <span className="text-sm">
                  <b>{s.count}</b> منتجاً · <bdi dir="ltr">{usd(s.profitUsd)}</bdi>
                  {s.share ? <span className="text-muted-foreground"> ({formatMargin(s.share)})</span> : null}
                </span>
              </div>
            ))}
          </div>
          {a && a.count && a.share ? (
            <p className="font-semibold">
              {formatMargin(dec(a.count).div(r.total).toFixed(4))} من المنتجات المباعة ({a.count} من {r.total}) تجلب{" "}
              {formatMargin(a.share)} من الربح.
            </p>
          ) : null}
        </Card>
      ) : null}

      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <ChipNav
          label="الصنف"
          items={[
            { href: query({ ...pp, cat }), label: "الكل", active: !cls },
            ...CLASSES.map((c) => ({ href: query({ ...pp, cat, cls: c }), label: c, active: cls === c })),
          ]}
        />
        {r.categories.length > 1 ? (
          <form className="flex items-end gap-2">
            {Object.entries(pp).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            {cls ? <input type="hidden" name="cls" value={cls} /> : null}
            <select
              name="cat"
              defaultValue={cat ?? ""}
              aria-label="القسم"
              className="min-h-11 rounded-xl border border-input bg-card px-3"
            >
              <option value="">كل الأقسام</option>
              {r.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button type="submit" className="min-h-11 rounded-xl border border-border bg-card px-4 font-semibold">
              عرض
            </button>
          </form>
        ) : null}
      </div>

      <Card className="p-0">
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm tabular-nums">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  {["", "#", "المنتج", "مباع", "الإيراد $", "مجمل الربح", "الهامش", "تراكمي"].map((h, i) => (
                    <th key={i} className={cn("px-3 py-2.5 font-semibold", i < 3 ? "text-start" : "text-end")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((x) => (
                  <tr key={x.productId}>
                    <td className="px-3 py-2">
                      <AbcBadge cls={x.cls} />
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{x.rank}</td>
                    <td className="px-3 py-2">
                      <Link
                        href={`/admin/reports/products/${x.productId}${query(pp)}`}
                        className="font-semibold underline-offset-4 hover:underline"
                      >
                        {x.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{x.category}</span>
                    </td>
                    <td className="px-3 py-2 text-end">{formatAmount(x.qty, dec(x.qty).isInteger() ? 0 : 2)}</td>
                    <td className="px-3 py-2 text-end">{formatAmount(x.revenueUsd)}</td>
                    <td className={cn("px-3 py-2 text-end font-semibold", dec(x.profitUsd).lt(0) && "text-danger")}>
                      <bdi dir="ltr">{usd(x.profitUsd)}</bdi>
                    </td>
                    <td className="px-3 py-2 text-end">{x.margin ? formatMargin(x.margin) : "—"}</td>
                    <td className="px-3 py-2 text-end text-muted-foreground">{formatMargin(x.cumulative)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-8 text-center text-muted-foreground">لا مبيعات في هذه الفترة.</p>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">
        المنتجات التي لم تُبع إطلاقاً في الفترة لا تظهر هنا — تجدينها في{" "}
        <Link href="/admin/insights?tab=dead" className="font-semibold underline">
          الراكد
        </Link>
        . المنتج الخاسر (ربح سالب) يبقى C دائماً.
      </p>
    </div>
  );
}
