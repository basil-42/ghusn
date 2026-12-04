import { dec } from "@ghusn/core";
import type { Metadata } from "next";
import Link from "next/link";
import { ExportLink } from "@/components/admin/export-button";
import { PageHeader } from "@/components/admin/page-header";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";
import { ChipNav } from "@/components/admin/report-bits";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth/session";
import { daysLabel, formatAmount, formatMargin, formatRate, formatShortDate } from "@/lib/format";
import { stockReport } from "@/lib/stock-report";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "تقرير المخزون | غصن" };

const usd = (v: string) => `${formatAmount(v)} $`;
const qty = (v: string) => formatAmount(v, dec(v).isInteger() ? 0 : 2);
const BUCKET_TONES: Record<string, string> = {
  "0-30": "bg-sage",
  "31-90": "bg-sand",
  "91-180": "bg-gold",
  "180+": "bg-danger",
};

/** «صنف واحد»، «صنفان»، «5 أصناف»، «23 صنفاً». */
function items(n: number): string {
  if (n === 1) return "صنف واحد";
  if (n === 2) return "صنفان";
  if (n >= 3 && n <= 10) return `${n} أصناف`;
  return `${n} صنفاً`;
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "bad" }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <b className={cn("text-xl tabular-nums", tone === "bad" && "text-danger")}>
        {/[\u0600-\u06FF]/.test(value) ? value : <bdi dir="ltr">{value}</bdi>}
      </b>
      {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
    </Card>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="font-display text-xl font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * تقرير المخزون (D-184): القيمة والربح الكامن، العمر والصلاحية القريبة، الدوران وأيام التغطية، وأثر سعر الصرف.
 * للمالك والمديرة (`report: read` + `cost: read`). الأرقام «الآن» — لا فترة.
 */
export default async function StockReportPage({ searchParams }: { searchParams: Promise<{ by?: string }> }) {
  const session = await requirePermission({ report: ["read"], cost: ["read"] });
  const { by } = await searchParams;
  const bySupplier = by === "supplier";
  const r = await stockReport();
  const t = r.value.total;
  const a = r.aging;
  const tv = r.turnover;

  return (
    <div className="print-report flex flex-col gap-8">
      <PrintHeader
        title="تقرير المخزون"
        period={`الآن — ${formatShortDate(new Date())}`}
        issuedBy={session.user.name}
      />
      <PageHeader
        title="المخزون"
        description={
          <>
            كم يساوي ما على الرفوف، وكم عمره، وكم يدور — الآن.
            {r.rate ? (
              <>
                {" "}
                سعر الجنيه{" "}
                <bdi dir="ltr" className="tabular-nums">
                  {formatRate(r.rate)}
                </bdi>
                .
              </>
            ) : null}
          </>
        }
        actions={
          <>
            <ExportLink href="/admin/export/stock-report" />
            <PrintButton />
          </>
        }
      />

      <Section id="value" title="قيمة المخزون">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="بالتكلفة" value={usd(t.costUsd)} sub={`${qty(t.qty)} قطعة`} />
          <Kpi label="بسعر البيع" value={t.saleUsd ? usd(t.saleUsd) : "—"} sub={`${formatAmount(t.saleSdg, 0)} ج.س`} />
          <Kpi
            label="الربح الكامن"
            value={t.latentUsd ? usd(t.latentUsd) : "—"}
            sub={t.latentMargin ? `هامش ${formatMargin(t.latentMargin)} — لو بيع كله بسعره الحالي` : undefined}
          />
          <Kpi
            label="غير مسعّرة"
            value={items(r.value.unpricedCount)}
            sub={`${usd(r.value.unpricedCostUsd)} بالتكلفة — خارج الربح الكامن`}
            tone={r.value.unpricedCount ? "bad" : undefined}
          />
        </div>
        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
            <h3 className="font-bold">{bySupplier ? "حسب المورد" : "حسب القسم"}</h3>
            <ChipNav
              label="التوزيع"
              items={[
                { href: "/admin/reports/stock", label: "حسب القسم", active: !bySupplier },
                { href: "/admin/reports/stock?by=supplier", label: "حسب المورد", active: bySupplier },
              ]}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm tabular-nums">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  {(bySupplier
                    ? ["المورد", "قطع", "بالتكلفة", "الحصة"]
                    : ["القسم", "قطع", "بالتكلفة", "بسعر البيع", "الربح الكامن", "الحصة"]
                  ).map((h, i) => (
                    <th key={h} className={cn("px-3 py-2.5 font-semibold", i === 0 ? "text-start" : "text-end")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bySupplier
                  ? r.value.bySupplier.map((s) => (
                      <tr key={s.key}>
                        <td className="px-3 py-2.5 font-semibold">{s.label}</td>
                        <td className="px-3 py-2.5 text-end">{qty(s.qty)}</td>
                        <td className="px-3 py-2.5 text-end">{usd(s.costUsd)}</td>
                        <td className="px-3 py-2.5 text-end">{s.share ? formatMargin(s.share) : "—"}</td>
                      </tr>
                    ))
                  : r.value.byCategory.map((c) => (
                      <tr key={c.key}>
                        <td className="px-3 py-2.5 font-semibold">{c.label}</td>
                        <td className="px-3 py-2.5 text-end">{qty(c.qty)}</td>
                        <td className="px-3 py-2.5 text-end">{usd(c.costUsd)}</td>
                        <td className="px-3 py-2.5 text-end">{c.saleUsd ? usd(c.saleUsd) : "—"}</td>
                        <td className="px-3 py-2.5 text-end">
                          {c.latentUsd ? usd(c.latentUsd) : "—"}
                          {c.latentMargin ? (
                            <span className="block text-xs text-muted-foreground">{formatMargin(c.latentMargin)}</span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-end">{c.share ? formatMargin(c.share) : "—"}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
          {bySupplier ? (
            <p className="px-5 pb-4 text-xs text-muted-foreground">
              بتكلفة وصول دفعات الشحنات المتبقية؛ «رصيد افتتاحي / تسوية» ما دخل المخزون بلا شحنة.
            </p>
          ) : null}
        </Card>
      </Section>

      <Section id="aging" title="عمر المخزون">
        <Card>
          <CardHeader>
            <CardTitle>بالتكلفة، منذ استلام كل دفعة</CardTitle>
          </CardHeader>
          <div className="flex h-4 overflow-hidden rounded-full bg-muted" aria-hidden>
            {a.buckets.map((b) =>
              b.share && dec(b.share).gt(0) ? (
                <span
                  key={b.key}
                  className={BUCKET_TONES[b.key]}
                  style={{ width: `${dec(b.share).mul(100).toFixed(2)}%` }}
                />
              ) : null,
            )}
          </div>
          <dl className="divide-y divide-border text-sm">
            {a.buckets.map((b) => (
              <div key={b.key} className="flex items-baseline justify-between gap-3 py-2">
                <dt className="inline-flex items-center gap-2">
                  <span aria-hidden className={cn("size-2.5 rounded-sm", BUCKET_TONES[b.key])} />
                  {b.label}
                </dt>
                <dd
                  className={cn(
                    "tabular-nums font-semibold",
                    b.key === "180+" && dec(b.costUsd).gt(0) && "text-danger",
                  )}
                >
                  <bdi dir="ltr">{usd(b.costUsd)}</bdi>{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {b.share ? formatMargin(b.share) : ""}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        {a.expiring.length ? (
          <Card className="border-danger/40 bg-danger/5">
            <CardHeader>
              <CardTitle className="text-danger">
                تنتهي صلاحيتها خلال {daysLabel(a.expiryDays)} ({a.expiring.length} دفعة · {usd(a.expiringCostUsd)})
              </CardTitle>
              <CardDescription>بيعيها أولاً أو اعرضيها — المنتهية فعلاً معها.</CardDescription>
            </CardHeader>
            <ul className="flex flex-col divide-y divide-border text-sm">
              {a.expiring.map((e) => (
                <li key={e.id} className="flex items-baseline justify-between gap-3 py-2">
                  <Link
                    href={`/admin/stock/${e.variantId}`}
                    className="min-w-0 font-semibold underline-offset-4 hover:underline"
                  >
                    {e.label}
                  </Link>
                  <span className="shrink-0 tabular-nums">
                    {qty(e.qty)} · <span className="font-semibold">{formatShortDate(e.expiresAt)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>الأقدم — أكثر من 180 يوماً</CardTitle>
            <CardDescription>
              مرشّحة لعرض خاص أو تغليف ضمن هدية. ما لم يُبع منه مؤخراً تجدينه أيضاً في{" "}
              <Link href="/admin/insights?tab=dead" className="font-semibold underline">
                الراكد
              </Link>
              .
            </CardDescription>
          </CardHeader>
          {a.oldest.length ? (
            <ul className="flex flex-col divide-y divide-border text-sm">
              {a.oldest.map((o) => (
                <li key={o.variantId} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <Link
                      href={`/admin/stock/${o.variantId}`}
                      className="font-semibold underline-offset-4 hover:underline"
                    >
                      {o.label}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      وصل {formatShortDate(o.receivedAt)} · {qty(o.qty)} قطعة
                    </span>
                  </span>
                  <b className="shrink-0 tabular-nums">
                    <bdi dir="ltr">{usd(o.costUsd)}</bdi>
                  </b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">لا شيء — كل المخزون أحدث من 180 يوماً.</p>
          )}
        </Card>
      </Section>

      <Section id="turnover" title="الدوران وأيام التغطية">
        <div className="grid grid-cols-2 gap-3">
          <Kpi
            label="يدور"
            value={tv.total.turnover ? `${tv.total.turnover} مرة/سنة` : "—"}
            sub={`بتكلفة مباع آخر ${daysLabel(tv.windowDays)}`}
          />
          <Kpi label="يكفي" value={tv.total.cover ? daysLabel(tv.total.cover) : "—"} sub="بمعدل البيع الحالي" />
        </div>
        <Card className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm tabular-nums">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  {["القسم", "المخزون", `مباع ${tv.windowDays} يوماً`, "يدور/سنة", "يكفي"].map((h, i) => (
                    <th key={h} className={cn("px-3 py-2.5 font-semibold", i === 0 ? "text-start" : "text-end")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tv.rows.map((x) => (
                  <tr key={x.key}>
                    <td className="px-3 py-2.5 font-semibold">{x.label}</td>
                    <td className="px-3 py-2.5 text-end">{usd(x.stockUsd)}</td>
                    <td className="px-3 py-2.5 text-end">{usd(x.cogsUsd)}</td>
                    <td className="px-3 py-2.5 text-end">{x.turnover ?? "—"}</td>
                    <td
                      className={cn(
                        "px-3 py-2.5 text-end whitespace-nowrap",
                        x.flag === "reorder" && "font-bold text-danger",
                        (x.flag === "overstock" || x.flag === "unsold") && "font-bold text-warning",
                      )}
                    >
                      {x.flag === "unsold" ? "لم يُبع" : x.cover ? daysLabel(x.cover) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-xs text-muted-foreground">
            <span className="font-semibold text-danger">الأحمر</span> يكفي أقل من مدة وصول الشحنة (
            {daysLabel(tv.leadDays)}) — اطلبي. <span className="font-semibold text-warning">الذهبي</span> يكفي أكثر من{" "}
            {daysLabel(tv.overstockDays)} أو لم يُبع منه شيء — لا تشتري منه الآن.
          </p>
        </Card>
      </Section>

      <Section id="fx" title="أثر سعر الصرف">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            label="سعر الجنيه"
            value={r.fx.rate ? formatRate(r.fx.rate) : "—"}
            sub={
              r.fx.change
                ? `${dec(r.fx.change).gt(0) ? "↑" : "↓"} ${formatMargin(dec(r.fx.change).abs().toFixed(4))} في 30 يوماً`
                : "لا سعر قبل 30 يوماً للمقارنة"
            }
            tone={r.fx.change && dec(r.fx.change).gt("0.02") ? "bad" : undefined}
          />
          <Kpi
            label="تحت حد الهامش"
            value={items(r.fx.lowCount)}
            sub={`مخزونها ${usd(r.fx.lowStockCostUsd)} بالتكلفة`}
            tone={r.fx.lowCount ? "bad" : undefined}
          />
          <Kpi label="الربح الكامن بالأسعار الحالية" value={r.fx.latentUsd ? usd(r.fx.latentUsd) : "—"} />
          <Kpi
            label="يُسترد باعتماد المقترح"
            value={`+ ${usd(r.fx.recoverUsd)}`}
            sub="على المخزون الحالي، بسعر الجنيه اليوم"
          />
        </div>
        {r.fx.lowCount ? (
          <Button asChild className="self-start">
            <Link href="/admin/pricing">راجعي الأسعار ({r.fx.lowCount})</Link>
          </Button>
        ) : null}
        <p className="text-xs text-muted-foreground">لا يتغير أي سعر تلقائياً — القرار في صفحة «مراجعة الأسعار».</p>
      </Section>
    </div>
  );
}
