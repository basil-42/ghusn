import { dec } from "@ghusn/core";
import { Receipt } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChangeBadge } from "@/components/admin/change-badge";
import { PageHeader } from "@/components/admin/page-header";
import { PeriodPicker } from "@/components/admin/period-picker";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { CashierTable } from "@/components/admin/cashier-table";
import { cashierSummary } from "@/lib/cashier-summary";
import { dayClose } from "@/lib/day-close";
import { formatAmount, formatMargin, formatTime } from "@/lib/format";
import { compareLabel, periodHref, periodTitle, readReportPeriod } from "@/lib/report-period";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "إغلاق اليوم | غصن" };

const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;
const usd = (v: string) => `${formatAmount(v)} $`;
const PAY_COLORS: Record<string, string> = {
  CASH: "bg-forest",
  BANKAK: "bg-sage",
  CREDIT: "bg-gold",
  COD: "bg-sand",
};

function Kpi({
  label,
  value,
  sub,
  badge,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <b className="text-xl tabular-nums">
        <bdi dir="ltr">{value}</bdi>
      </b>
      {badge ? <span>{badge}</span> : null}
      {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
    </Card>
  );
}

function Line({
  label,
  value,
  sub,
  tone,
}: {
  label: React.ReactNode;
  value: string;
  sub?: string;
  tone?: "bad" | "good";
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2 text-sm">
      <dt className="min-w-0">{label}</dt>
      <dd className="text-end tabular-nums">
        <bdi dir="ltr" className={cn("font-semibold", tone === "bad" && "text-danger", tone === "good" && "text-sage")}>
          {value}
        </bdi>
        {sub ? <span className="block text-xs text-muted-foreground">{sub}</span> : null}
      </dd>
    </div>
  );
}

/**
 * إغلاق اليوم (D-182): المالك والمديرة يرون الربح، والموظفة نفس الصفحة بلا تكلفة ولا ربح.
 * المقارنة الافتراضية بنفس اليوم من الأسبوع الماضي (الخميس بالخميس).
 */
export default async function DayClosePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ report: ["daily"] });
  const withProfit = roleCan(session.user.role, { report: ["read"], cost: ["read"] });
  const params = await searchParams;
  const period = await readReportPeriod({ ...params, p: "day", from: undefined, to: undefined, month: undefined });
  const [d, cashiers] = await Promise.all([
    dayClose(period, { withProfit, compare: period.compare }),
    cashierSummary({ range: { start: period.start, end: period.end } }),
  ]);
  const title = periodTitle(period);
  const vs = compareLabel(period);
  const prev = d.prev;
  const payTotal = dec(d.payments.totalSdg);
  const drawer = d.shifts.filter((s) => s.differenceSdg !== null);

  return (
    <div className="print-report flex flex-col gap-6">
      <PrintHeader title="إغلاق اليوم" period={vs ? `${title} · ${vs}` : title} issuedBy={session.user.name} />
      <PageHeader
        title="إغلاق اليوم"
        description={
          period.partial
            ? "اليوم لم ينتهِ بعد — الأرقام حتى الآن."
            : "فواتير المحل وطلبات المتجر المسلّمة، والمقبوض بكل طريقة، والورديات."
        }
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={periodHref("/admin/reports/day/print", period)}>
                <Receipt aria-hidden /> إيصال 80mm
              </Link>
            </Button>
            <PrintButton />
          </>
        }
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PeriodPicker path="/admin/reports/day" period={period} units={["day"]} />
        <form action="/admin/reports/day" className="flex items-end gap-2 print:hidden">
          <input type="hidden" name="p" value="day" />
          {period.compareMode !== "prev" ? <input type="hidden" name="cmp" value={period.compareMode} /> : null}
          <input
            type="date"
            name="d"
            defaultValue={period.fromDay}
            aria-label="اليوم"
            className="min-h-11 rounded-xl border border-input bg-card px-3 tabular-nums"
          />
          <button type="submit" className="min-h-11 rounded-xl border border-border bg-card px-4 font-semibold">
            اذهب
          </button>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="صافي المبيعات"
          value={sdg(d.netSalesSdg)}
          badge={
            prev ? (
              <ChangeBadge
                current={d.netSalesSdg}
                previous={prev.netSalesSdg}
                title={`السابق: ${sdg(prev.netSalesSdg)}`}
              />
            ) : null
          }
          sub={prev ? `السابق ${sdg(prev.netSalesSdg)}` : undefined}
        />
        {d.profit ? (
          <Kpi
            label="مجمل الربح"
            value={usd(d.profit.grossProfitUsd)}
            badge={
              prev?.grossProfitUsd ? (
                <ChangeBadge current={d.profit.grossProfitUsd} previous={prev.grossProfitUsd} />
              ) : null
            }
            sub={d.profit.grossMargin ? `هامش ${formatMargin(d.profit.grossMargin)}` : undefined}
          />
        ) : (
          <Kpi
            label="متوسط الفاتورة"
            value={d.avgInvoiceSdg ? sdg(d.avgInvoiceSdg) : "—"}
            badge={prev ? <ChangeBadge current={d.avgInvoiceSdg ?? "0"} previous={prev.avgInvoiceSdg} /> : null}
          />
        )}
        <Kpi
          label="الفواتير"
          value={`${d.salesCount}${d.ordersCount ? ` + ${d.ordersCount} طلب` : ""}`}
          badge={prev ? <ChangeBadge current={String(d.invoices)} previous={String(prev.invoices)} /> : null}
          sub={d.profit && d.avgInvoiceSdg ? `متوسط ${sdg(d.avgInvoiceSdg)}` : undefined}
        />
        <Kpi
          label="المرتجعات"
          value={d.returnsCount ? `${d.returnsCount} · ${sdg(d.refundSdg)}` : "لا شيء"}
          badge={
            prev && d.returnsCount ? (
              <ChangeBadge current={d.refundSdg} previous={prev.refundSdg} lowerIsBetter />
            ) : null
          }
          sub={!dec(d.discountsSdg).isZero() ? `خصومات ممنوحة ${sdg(d.discountsSdg)}` : undefined}
        />
      </div>

      {/* حسب البائعة (D-195): من باع ماذا ومن استلم النقد — فواتير المحل فقط */}
      <Card>
        <CardHeader>
          <CardTitle>حسب البائعة</CardTitle>
          <CardDescription>فواتير المحل اليوم: من باع، وكيف استُلم المال، والخصومات والمرتجعات.</CardDescription>
        </CardHeader>
        <CashierTable data={cashiers} />
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>المقبوض حسب طريقة الدفع</CardTitle>
            <CardDescription>ما دُفع فعلاً اليوم: فواتير المحل ودفعات طلبات المتجر.</CardDescription>
          </CardHeader>
          {d.payments.rows.length ? (
            <>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                {d.payments.rows.map((p) => (
                  <span
                    key={p.key}
                    className={PAY_COLORS[p.key]}
                    style={{ width: `${dec(p.amountSdg).div(payTotal).mul(100).toFixed(2)}%` }}
                  />
                ))}
              </div>
              <dl className="divide-y divide-border">
                {d.payments.rows.map((p) => (
                  <Line
                    key={p.key}
                    label={
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden className={cn("size-2.5 rounded-sm", PAY_COLORS[p.key])} />
                        {p.label}
                      </span>
                    }
                    value={sdg(p.amountSdg)}
                    sub={p.share ? formatMargin(p.share) : undefined}
                  />
                ))}
                {d.payments.refunds.map((r) => (
                  <Line key={r.key} label={`مردود ${r.label}`} value={`− ${sdg(r.amountSdg)}`} tone="bad" />
                ))}
                <Line label={<b>الإجمالي المقبوض</b>} value={sdg(d.payments.totalSdg)} />
              </dl>
            </>
          ) : (
            <p className="text-muted-foreground">لم يُقبض شيء.</p>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>الورديات</CardTitle>
            <CardDescription>المعدود − المتوقع عند الإغلاق.</CardDescription>
          </CardHeader>
          {d.shifts.length ? (
            <dl className="divide-y divide-border">
              {d.shifts.map((s) => {
                const diff = s.differenceSdg === null ? null : dec(s.differenceSdg);
                return (
                  <Line
                    key={s.id}
                    label={
                      <span className="flex flex-col">
                        <span className="font-semibold">{s.userName}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {formatTime(s.openedAt)} – {s.closedAt ? formatTime(s.closedAt) : "مفتوحة"} · {s.salesCount}{" "}
                          فاتورة · {sdg(s.totalSdg)}
                        </span>
                      </span>
                    }
                    value={
                      diff === null
                        ? "—"
                        : diff.isZero()
                          ? "مطابق"
                          : `${diff.lt(0) ? "عجز" : "زيادة"} ${sdg(diff.abs().toFixed(0))}`
                    }
                    tone={diff === null ? undefined : diff.isZero() ? "good" : "bad"}
                    sub={
                      s.countedCashSdg !== null
                        ? `المتوقع ${sdg(s.expectedCashSdg)} · المعدود ${sdg(s.countedCashSdg)}`
                        : `المتوقع حتى الآن ${sdg(s.expectedCashSdg)}`
                    }
                  />
                );
              })}
            </dl>
          ) : (
            <p className="text-muted-foreground">لا ورديات في هذا اليوم.</p>
          )}
          {drawer.length && drawer.every((s) => dec(s.differenceSdg!).isZero()) ? (
            <p className="text-sm font-semibold text-sage">كل الورديات المغلقة مطابقة.</p>
          ) : null}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>مصاريف اليوم</CardTitle>
            {d.profit ? <CardDescription>بالدولار: {usd(d.profit.expensesUsd)}</CardDescription> : null}
          </CardHeader>
          {d.expenses.length ? (
            <dl className="divide-y divide-border">
              {d.expenses.map((e) => (
                <Line
                  key={e.id}
                  label={
                    <span className="flex flex-col">
                      {e.category}
                      {e.note || e.by ? (
                        <span className="text-xs text-muted-foreground">
                          {[e.note, e.by].filter(Boolean).join(" · ")}
                        </span>
                      ) : null}
                    </span>
                  }
                  value={`${formatAmount(e.amount, e.currencyCode === "SDG" ? 0 : 2)} ${e.currencyCode === "SDG" ? "ج.س" : e.currencyCode}`}
                />
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground">لا مصاريف.</p>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>الأكثر مبيعاً اليوم</CardTitle>
          </CardHeader>
          {d.top.length ? (
            <dl className="divide-y divide-border">
              {d.top.map((t) => (
                <Line key={t.label} label={t.label} value={`× ${t.qty}`} sub={sdg(t.sdg)} />
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground">لا مبيعات.</p>
          )}
        </Card>
      </div>

      {d.profit ? (
        <p className="text-xs text-muted-foreground">
          صافي ربح اليوم بعد المصاريف: <bdi dir="ltr">{usd(d.profit.netProfitUsd)}</bdi> — المصاريف الكبيرة (إيجار،
          رواتب) تجعل يوماً واحداً يبدو خاسراً؛ للصورة الكاملة افتحي{" "}
          <Link href="/admin/reports" className="font-semibold underline">
            الأرباح والخسائر
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}
