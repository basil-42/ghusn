import { dec } from "@ghusn/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ABC_NOTES, AbcBadge } from "@/components/admin/abc-badge";
import { ChangeBadge } from "@/components/admin/change-badge";
import { PageHeader } from "@/components/admin/page-header";
import { PeriodPicker } from "@/components/admin/period-picker";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth/session";
import { daysLabel, formatAmount, formatDaysAgo, formatMargin } from "@/lib/format";
import { STOCK_UNIT_LABELS } from "@/lib/catalog";
import { productReport } from "@/lib/product-report";
import { compareLabel, periodLine, readDayRangePeriod } from "@/lib/report-period";
import { getInsightsSettings } from "@/lib/settings";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "تقرير المنتج | غصن" };

const usd = (v: string) => `${formatAmount(v)} $`;
const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;
const qty = (v: string) => formatAmount(v, dec(v).isInteger() ? 0 : 2);

function Kpi({
  label,
  value,
  sub,
  badge,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  badge?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <b className="flex items-center gap-2 text-xl tabular-nums">{value}</b>
      {badge ? <span>{badge}</span> : null}
      {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
    </Card>
  );
}

/** تقرير منتج واحد (D-182): المبيعات والربح والمرتجع وأصنافه وأيام التغطية — للمالك والمديرة. */
export default async function ProductReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ report: ["read"], cost: ["read"] });
  const { id } = await params;
  const { period } = await readDayRangePeriod(await searchParams, "90", "prev");
  const [r, settings] = await Promise.all([productReport(id, period, period.compare), getInsightsSettings()]);
  if (!r) notFound();
  const line = periodLine(period);
  const vs = compareLabel(period);
  const p = r.prev;

  return (
    <div className="print-report flex flex-col gap-6">
      <PrintHeader
        title={`تقرير المنتج — ${r.name}`}
        period={vs ? `${line} · ${vs}` : line}
        issuedBy={session.user.name}
      />
      <PageHeader
        title={r.name}
        back={{ href: `/admin/products/${r.id}`, label: "المنتج" }}
        description={`${r.category}${r.archived ? " · مؤرشف" : ""} — المبيعات والربح والمخزون في الفترة.`}
        actions={<PrintButton />}
      />
      <PeriodPicker
        path={`/admin/reports/products/${r.id}`}
        period={period}
        units={["month", "quarter", "year", "custom"]}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="المباع (صافي)"
          value={`${qty(r.totals.qty)} ${STOCK_UNIT_LABELS[r.unit]}`}
          badge={p ? <ChangeBadge current={r.totals.qty} previous={p.qty} title={`السابقة: ${qty(p.qty)}`} /> : null}
          sub={`${sdg(r.totals.revenueSdg)} · ${qty(r.perDay)} يومياً`}
        />
        <Kpi
          label="مجمل الربح"
          value={<bdi dir="ltr">{usd(r.totals.profitUsd)}</bdi>}
          badge={p ? <ChangeBadge current={r.totals.profitUsd} previous={p.profitUsd} /> : null}
          sub={
            r.totals.margin
              ? `هامش ${formatMargin(r.totals.margin)}${p?.margin ? ` (كان ${formatMargin(p.margin)})` : ""}`
              : undefined
          }
        />
        <Kpi
          label="المرتجع"
          value={<bdi dir="ltr">{qty(r.totals.returnedQty)}</bdi>}
          sub={r.returnRate ? `${formatMargin(r.returnRate)} من المباع` : "لا مرتجعات"}
        />
        <Kpi
          label="تصنيف ABC"
          value={
            r.abc ? (
              <>
                <AbcBadge cls={r.abc.cls} />
                <span>#{r.abc.rank}</span>
              </>
            ) : (
              "—"
            )
          }
          sub={r.abc ? `من ${r.abc.of} منتجاً — ${ABC_NOTES[r.abc.cls]}` : "لم يُبع في هذه الفترة."}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الأصناف</CardTitle>
          <CardDescription>
            «يكفي» = الرصيد ÷ معدل البيع اليومي في الفترة — بالأحمر إن قلّ عن مدة وصول الشحنة (
            {daysLabel(settings.leadTimeDays)}).
          </CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm tabular-nums">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                {["الصنف", "مباع", "الإيراد", "الربح", "الهامش", "الرصيد", "يكفي"].map((h, i) => (
                  <th key={h} className={cn("px-3 py-2.5 font-semibold", i === 0 ? "text-start" : "text-end")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {r.variants.map((v) => {
                const short = v.cover !== null && dec(v.cover).lt(settings.leadTimeDays);
                return (
                  <tr key={v.id} className={cn(!v.isActive && "text-muted-foreground")}>
                    <td className="px-3 py-2.5">
                      <Link href={`/admin/stock/${v.id}`} className="font-semibold underline-offset-4 hover:underline">
                        {v.label}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{v.sku}</span>
                    </td>
                    <td className="px-3 py-2.5 text-end">{qty(v.qty)}</td>
                    <td className="px-3 py-2.5 text-end">{formatAmount(v.revenueSdg, 0)}</td>
                    <td className="px-3 py-2.5 text-end">
                      <bdi dir="ltr">{usd(v.profitUsd)}</bdi>
                    </td>
                    <td className="px-3 py-2.5 text-end">{v.margin ? formatMargin(v.margin) : "—"}</td>
                    <td className={cn("px-3 py-2.5 text-end", dec(v.stock).lt(0) && "text-danger")}>{qty(v.stock)}</td>
                    <td className={cn("px-3 py-2.5 text-end whitespace-nowrap", short && "font-bold text-danger")}>
                      {v.cover === null ? "—" : v.cover === "0" ? "نفد" : daysLabel(v.cover)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>آخر الحركات</CardTitle>
          <CardDescription>كارت الصنف الكامل من اسم الصنف أعلاه.</CardDescription>
        </CardHeader>
        {r.movements.length ? (
          <ul className="flex flex-col divide-y divide-border text-sm">
            {r.movements.map((m) => (
              <li key={m.id} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0">
                  {m.kind}
                  {m.variant !== "—" ? ` · ${m.variant}` : ""}
                  {m.ref ? (
                    <>
                      {" · "}
                      {m.ref.href ? (
                        <Link href={m.ref.href} className="underline-offset-4 hover:underline">
                          {m.ref.label}
                        </Link>
                      ) : (
                        m.ref.label
                      )}
                    </>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-baseline gap-3 tabular-nums">
                  <b className={cn(dec(m.qty).lt(0) ? "text-danger" : "text-sage")}>
                    <bdi dir="ltr">{dec(m.qty).gt(0) ? `+${qty(m.qty)}` : qty(m.qty)}</bdi>
                  </b>
                  <span className="text-xs text-muted-foreground">{formatDaysAgo(m.at)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">لا حركات بعد.</p>
        )}
      </Card>
    </div>
  );
}
