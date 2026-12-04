import { dec, durationParts, LATE_ORDER_HOURS } from "@ghusn/core";
import type { Metadata } from "next";
import Link from "next/link";
import { ChangeBadge } from "@/components/admin/change-badge";
import { PageHeader } from "@/components/admin/page-header";
import { PeriodPicker } from "@/components/admin/period-picker";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth/session";
import { formatMargin } from "@/lib/format";
import { ORDER_STATUS_LABELS, UNPAID_CANCEL_REASON } from "@/lib/orders";
import { compareLabel, periodLine, readReportPeriod } from "@/lib/report-period";
import { ordersReport } from "@/lib/store-reports";

export const metadata: Metadata = { title: "الطلبات والتوصيل | غصن" };

const UNIT = { minute: "دقيقة", hour: "ساعة", day: "يوم" } as const;
const duration = (h: number | null) => {
  if (h === null) return "—";
  const d = durationParts(h);
  return `${d.value} ${UNIT[d.unit]}`;
};

function Kpi({ label, value, sub, badge }: { label: string; value: string; sub?: string; badge?: React.ReactNode }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <b className="text-xl tabular-nums">{value}</b>
      {badge ? <span>{badge}</span> : null}
      {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
    </Card>
  );
}

/**
 * الطلبات والتوصيل (D-183): الطلبات التي أُنشئت في الفترة — المسار، وسيط الأوقات، أسباب الإلغاء، وحجوزات
 * بنكك المنتهية؛ و«المتأخرة الآن» (مفتوحة أكثر من 48 ساعة) مستقلة عن الفترة.
 */
export default async function OrdersReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ report: ["read"], order: ["read"] });
  const period = await readReportPeriod(await searchParams);
  const [r, p] = await Promise.all([
    ordersReport(period),
    period.compare ? ordersReport(period.compare) : Promise.resolve(null),
  ]);
  const line = periodLine(period);
  const vs = compareLabel(period);
  const steps = [
    { label: "أُنشئ", n: r.created, tone: "bg-sand text-forest" },
    { label: "تأكد", n: r.confirmed, tone: "bg-sage text-ivory" },
    { label: "سُلّم", n: r.delivered, tone: "bg-forest text-ivory" },
  ];

  return (
    <div className="print-report flex flex-col gap-6">
      <PrintHeader title="الطلبات والتوصيل" period={vs ? `${line} · ${vs}` : line} issuedBy={session.user.name} />
      <PageHeader
        title="الطلبات والتوصيل"
        description="طلبات المتجر التي أُنشئت في الفترة: كم وصل، وكم استغرق، وأين نخسر الطلب."
        actions={<PrintButton />}
      />
      <PeriodPicker path="/admin/reports/orders" period={period} />

      {r.late.length ? (
        <Card className="border-danger/40 bg-danger/5">
          <CardHeader>
            <CardTitle className="text-danger">متأخرة الآن ({r.late.length})</CardTitle>
            <CardDescription>طلبات مفتوحة مضى على إنشائها أكثر من {LATE_ORDER_HOURS} ساعة.</CardDescription>
          </CardHeader>
          <ul className="flex flex-col divide-y divide-border text-sm">
            {r.late.map((o) => (
              <li key={o.id} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0">
                  <Link href={`/admin/orders/${o.id}`} className="font-semibold underline-offset-4 hover:underline">
                    <bdi dir="ltr">{o.number}</bdi>
                  </Link>{" "}
                  · {o.customerName}
                  <span className="block text-xs text-muted-foreground">{ORDER_STATUS_LABELS[o.status]}</span>
                </span>
                <span className="shrink-0 font-semibold text-danger tabular-nums">منذ {duration(o.ageHours)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>مسار الطلبات</CardTitle>
            <CardDescription>
              {r.cancelled} أُلغي{r.cancelRate ? ` (${formatMargin(r.cancelRate)})` : ""} · {r.open} ما زال مفتوحاً
            </CardDescription>
          </CardHeader>
          {r.created ? (
            <div className="flex flex-col gap-2">
              {steps.map((st, i) => (
                <div key={st.label} className="flex items-center gap-3">
                  <div
                    className={`flex h-9 min-w-16 items-center rounded-lg px-3 text-sm font-bold whitespace-nowrap ${st.tone}`}
                    style={{ width: `${Math.max(18, (st.n / r.created) * 100)}%` }}
                  >
                    {st.label} {st.n}
                  </div>
                  {i > 0 && (steps[i - 1]?.n ?? 0) - st.n > 0 ? (
                    <span className="text-xs font-semibold whitespace-nowrap text-danger">
                      −{(steps[i - 1]?.n ?? 0) - st.n}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground">لا طلبات في هذه الفترة.</p>
          )}
        </Card>

        <div className="grid grid-cols-2 content-start gap-3">
          <Kpi
            label="حتى بدء التجهيز"
            value={duration(r.toPrepareHours)}
            badge={
              p && r.toPrepareHours !== null && p.toPrepareHours !== null ? (
                <ChangeBadge current={String(r.toPrepareHours)} previous={String(p.toPrepareHours)} lowerIsBetter />
              ) : null
            }
            sub="الوسيط من إنشاء الطلب"
          />
          <Kpi
            label="حتى التسليم"
            value={duration(r.toDeliverHours)}
            badge={
              p && r.toDeliverHours !== null && p.toDeliverHours !== null ? (
                <ChangeBadge current={String(r.toDeliverHours)} previous={String(p.toDeliverHours)} lowerIsBetter />
              ) : null
            }
            sub="الوسيط من إنشاء الطلب"
          />
          <Kpi
            label="الطلبات"
            value={String(r.created)}
            badge={p ? <ChangeBadge current={String(r.created)} previous={String(p.created)} /> : null}
            sub={p ? `السابقة ${p.created}` : undefined}
          />
          <Kpi
            label="بنكك انتهت مهلته"
            value={r.bankak.total ? `${r.bankak.expired} من ${r.bankak.total}` : "—"}
            sub={r.bankak.total ? formatMargin(dec(r.bankak.expired).div(r.bankak.total).toFixed(4)) : "لا طلبات بنكك"}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>أسباب الإلغاء</CardTitle>
          <CardDescription>
            للمبالغ المستردّة والإلغاء بعد الدفع:{" "}
            <Link href="/admin/reports/discounts?view=cancellations" className="font-semibold underline">
              تقرير إلغاءات المتجر
            </Link>
            .
          </CardDescription>
        </CardHeader>
        {r.reasons.length ? (
          <ul className="flex flex-col divide-y divide-border text-sm">
            {r.reasons.map((x) => (
              <li key={x.reason} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0">{x.reason}</span>
                <span className="shrink-0 tabular-nums">
                  {x.count} <span className="text-xs text-muted-foreground">{formatMargin(x.share)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">لا إلغاءات.</p>
        )}
        {r.dominantReason ? (
          <p className="rounded-xl bg-gold/10 p-3 text-sm font-semibold text-warning">
            أكثر من نصف الإلغاءات سببها «{r.dominantReason.reason}» ({r.dominantReason.count}).
            {r.dominantReason.reason === UNPAID_CANCEL_REASON ? " ربما مهلة بنكك قصيرة، أو يحتاج العميل تذكيراً." : ""}
          </p>
        ) : null}
      </Card>
      <p className="text-xs text-muted-foreground">
        الطلب المحسوب هنا بتاريخ إنشائه (لا تسليمه)، لذا قد يختلف عدد «سُلّم» قليلاً عن تقرير المحل والمتجر الذي يحسب
        بتاريخ التسليم.
      </p>
    </div>
  );
}
