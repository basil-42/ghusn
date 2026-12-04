import { dec } from "@ghusn/core";
import { MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChangeBadge } from "@/components/admin/change-badge";
import { ExportLink } from "@/components/admin/export-button";
import { PageHeader } from "@/components/admin/page-header";
import { PeriodPicker } from "@/components/admin/period-picker";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth/session";
import { daysLabel, formatAmount, formatDaysAgo, formatMargin, formatMonthKey } from "@/lib/format";
import { compareLabel, periodHref, periodLine, readReportPeriod } from "@/lib/report-period";
import { siteUrl } from "@/lib/site";
import { customersReport } from "@/lib/store-reports";
import { SegmentBadge } from "../../customers/segment-badge";

export const metadata: Metadata = { title: "تقرير العملاء | غصن" };

const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;

/** رسالة دعوة جاهزة للمنقطع — تُفتح في واتساب المحل ليعدّلها قبل الإرسال (قرار باسل). */
function winBackUrl(phone: string, name: string | null): string {
  const text = [
    `مرحباً${name ? ` ${name}` : ""}،`,
    "نفتقدك في غصن 🌿 وصلتنا هدايا جديدة تستحق المشاهدة.",
    `يسعدنا أن تزورنا في المحل أو تتصفح المتجر: ${siteUrl()}`,
  ].join("\n");
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

function Kpi({ label, value, sub, badge }: { label: string; value: string; sub?: string; badge?: React.ReactNode }) {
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

/**
 * تقرير العملاء (D-183): المشترون في الفترة، الجدد مقابل العائدين، نسبة التكرار، أعلى العملاء، والمنقطعون
 * (اشتروا مرتين على الأقل ولم يشتروا منذ 90 يوماً) بزر واتساب برسالة جاهزة. للمالك والمديرة.
 */
export default async function CustomersReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ report: ["read"], customer: ["value"] });
  const period = await readReportPeriod(await searchParams);
  const r = await customersReport(period, period.compare);
  const line = periodLine(period);
  const vs = compareLabel(period);
  const p = r.prev;
  const pct = (n: number) => (r.buyers ? formatMargin(dec(n).div(r.buyers).toFixed(4)) : "—");
  const maxMonth = Math.max(1, ...r.monthly.map((m) => m.newCount + m.returning));

  return (
    <div className="print-report flex flex-col gap-6">
      <PrintHeader title="تقرير العملاء" period={vs ? `${line} · ${vs}` : line} issuedBy={session.user.name} />
      <PageHeader
        title="العملاء"
        description="من يشتري منا، هل يعودون، ومن انقطع — فواتير المحل التي لها رقم هاتف وطلبات المتجر المسلّمة."
        actions={
          <>
            <ExportLink href={periodHref("/admin/export/customers", period)} />
            <PrintButton />
          </>
        }
      />
      <PeriodPicker path="/admin/reports/customers" period={period} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="اشتروا في الفترة"
          value={String(r.buyers)}
          badge={p ? <ChangeBadge current={String(r.buyers)} previous={String(p.buyers)} /> : null}
          sub={p ? `السابقة ${p.buyers}` : undefined}
        />
        <Kpi label="جدد" value={String(r.newCount)} sub={`${pct(r.newCount)} من المشترين`} />
        <Kpi label="عائدون" value={String(r.returning)} sub={pct(r.returning)} />
        <Kpi
          label="نسبة التكرار"
          value={r.repeatRate ? formatMargin(r.repeatRate) : "—"}
          badge={p?.repeatRate && r.repeatRate ? <ChangeBadge current={r.repeatRate} previous={p.repeatRate} /> : null}
          sub={p?.repeatRate ? `كانت ${formatMargin(p.repeatRate)}` : "اشتروا مرتين أو أكثر"}
        />
      </div>
      {r.anonymousShare && dec(r.anonymousShare).gt(0) ? (
        <p className="-mt-3 text-xs text-muted-foreground">
          {formatMargin(r.anonymousShare)} من فواتير المحل في الفترة ({r.anonymousSales}) بلا رقم هاتف — غير منسوبة
          لعميل، فالأرقام أعلاه أقل من الحقيقة. سجّلي رقم العميل في نقطة البيع كلما أمكن.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>جدد وعائدون</CardTitle>
            <CardDescription>آخر 6 أشهر حتى نهاية الفترة.</CardDescription>
          </CardHeader>
          <div className="flex h-40 items-end gap-2" aria-hidden>
            {r.monthly.map((m) => (
              <div key={m.month} className="flex h-full flex-1 flex-col justify-end gap-0.5">
                <span className="rounded-t-sm bg-sand" style={{ height: `${(m.newCount / maxMonth) * 100}%` }} />
                <span className="bg-forest" style={{ height: `${(m.returning / maxMonth) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="flex gap-2 text-[11px] text-muted-foreground">
            {r.monthly.map((m) => (
              <span key={m.month} className="flex-1 text-center tabular-nums">
                {formatMonthKey(m.month).split(" ")[0]}
                <span className="block">
                  {m.returning} · {m.newCount}
                </span>
              </span>
            ))}
          </div>
          <div className="flex gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-forest" /> عائدون
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-sand" /> جدد
            </span>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>أعلى العملاء</CardTitle>
            <CardDescription>إنفاق الفترة: الفواتير − المرتجعات + الطلبات المسلّمة.</CardDescription>
          </CardHeader>
          {r.top.length ? (
            <ul className="flex flex-col divide-y divide-border text-sm">
              {r.top.map((c) => (
                <li key={c.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <Link
                      href={`/admin/customers/${c.id}`}
                      className="font-semibold underline-offset-4 hover:underline"
                    >
                      {c.name ?? <bdi dir="ltr">{c.phone}</bdi>}
                    </Link>{" "}
                    <SegmentBadge segment={c.segment} />
                    <span className="block text-xs text-muted-foreground">
                      {c.purchases} {c.purchases === 1 ? "شراء" : "مشتريات"} · آخرها {formatDaysAgo(c.lastAt)}
                    </span>
                  </span>
                  <b className="shrink-0 tabular-nums">
                    <bdi dir="ltr">{sdg(c.spendSdg)}</bdi>
                  </b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">لا مشتريات منسوبة لعملاء في هذه الفترة.</p>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>انقطعوا ({r.lapsed.length})</CardTitle>
          <CardDescription>
            اشتروا مرتين على الأقل ولم يشتروا منذ {daysLabel(r.lapsedDays)} — الأعلى إنفاقاً أولاً. زر واتساب يفتح رسالة
            جاهزة تعدّلينها قبل الإرسال. (لا يتأثر بالفترة أعلاه.)
          </CardDescription>
        </CardHeader>
        {r.lapsed.length ? (
          <ul className="flex flex-col divide-y divide-border text-sm">
            {r.lapsed.slice(0, 30).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <Link href={`/admin/customers/${c.id}`} className="font-semibold underline-offset-4 hover:underline">
                    {c.name ?? <bdi dir="ltr">{c.phone}</bdi>}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {c.purchases} مشتريات · {sdg(c.spendSdg)} · آخرها {formatDaysAgo(c.lastAt)}
                  </span>
                </span>
                <a
                  href={winBackUrl(c.phone, c.name)}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-border px-4 text-sm font-semibold text-sage hover:border-primary print:hidden"
                >
                  <MessageCircle aria-hidden className="size-4" /> واتساب
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            لا أحد — كل العملاء المتكررين اشتروا خلال آخر {daysLabel(r.lapsedDays)}.
          </p>
        )}
        {r.lapsed.length > 30 ? (
          <p className="text-xs text-muted-foreground">يظهر أول 30 — القائمة كاملة في ملف Excel.</p>
        ) : null}
      </Card>
    </div>
  );
}
