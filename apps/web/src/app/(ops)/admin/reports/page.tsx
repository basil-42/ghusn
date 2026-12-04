import { dec, type AdjustmentReason } from "@ghusn/core";
import type { Metadata } from "next";
import Link from "next/link";
import { ChangeBadge } from "@/components/admin/change-badge";
import { ExportLink } from "@/components/admin/export-button";
import { PeriodPicker } from "@/components/admin/period-picker";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth/session";
import { formatAmount, formatMargin } from "@/lib/format";
import { compareLabel, periodHref, periodLine, readReportPeriod } from "@/lib/report-period";
import { periodReport } from "@/lib/reports";
import { REASON_LABELS } from "@/lib/stock-adjustments";
import { PageHeader } from "@/components/admin/page-header";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";

export const metadata: Metadata = { title: "الأرباح والخسائر | غصن" };

const usd = (v: string) => `${formatAmount(v)} $`;
const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;
/** خسارة موجبة تُعرض «−»، والمكسب «+». */
const signedUsd = (v: string) => `${dec(v).gt(0) ? "−" : dec(v).lt(0) ? "+" : ""} ${usd(dec(v).abs().toFixed(2))}`;

/** مقارنة بند: القيمة الحالية والسابقة (بالدولار)، والزيادة سيئة في المصاريف والمرتجعات. */
type Cmp = { now: string; prev: string | undefined; lowerIsBetter?: boolean };

function Row({
  label,
  value,
  sub,
  strong,
  cmp,
}: {
  label: string;
  value: string;
  sub?: string;
  strong?: boolean;
  cmp?: Cmp;
}) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-2 ${strong ? "text-lg font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd className="text-end tabular-nums">
        <span className="inline-flex flex-wrap items-baseline justify-end gap-2">
          {cmp ? (
            <ChangeBadge
              current={cmp.now}
              previous={cmp.prev}
              lowerIsBetter={cmp.lowerIsBetter}
              title={cmp.prev !== undefined ? `السابقة: ${usd(cmp.prev)}` : undefined}
            />
          ) : null}
          <bdi dir="ltr">{value}</bdi>
        </span>
        {sub ? <span className="block text-xs font-normal text-muted-foreground">{sub}</span> : null}
      </dd>
    </div>
  );
}

type Params = Record<string, string | string[] | undefined>;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const session = await requirePermission({ report: ["read"] });
  const period = await readReportPeriod(await searchParams);
  const [r, p] = await Promise.all([
    periodReport(period),
    period.compare ? periodReport(period.compare) : Promise.resolve(null),
  ]);
  const loss = dec(r.netProfitUsd).lt(0);
  const c = (key: keyof typeof r, lowerIsBetter = false): Cmp | undefined =>
    p ? { now: String(r[key]), prev: String(p[key]), lowerIsBetter } : undefined;
  const line = periodLine(period);
  const vs = compareLabel(period);

  return (
    <div className="print-report flex flex-col gap-6">
      <PrintHeader title="الأرباح والخسائر" period={vs ? `${line} · ${vs}` : line} issuedBy={session.user.name} />
      <PageHeader
        title="الأرباح والخسائر"
        description="الربح بالدولار (عملة الأساس)، والمبالغ الفعلية بالجنيه بجانبه للمعلومة."
        actions={
          <>
            <ExportLink href={periodHref("/admin/export/report", period)} />
            <PrintButton />
          </>
        }
      />
      <PeriodPicker path="/admin/reports" period={period} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>الربح والخسارة</CardTitle>
          </CardHeader>
          <dl className="divide-y divide-border">
            <Row
              label={`المبيعات (${r.salesCount} فاتورة${r.ordersCount ? ` + ${r.ordersCount} طلب متجر` : ""})`}
              value={usd(r.revenueUsd)}
              cmp={c("revenueUsd")}
              sub={r.ordersCount ? `${sdg(r.salesSdg)} + المتجر ${sdg(r.ordersSdg)}` : sdg(r.salesSdg)}
            />
            <Row
              label={`المرتجعات (${r.returnsCount})`}
              value={`− ${usd(r.refundUsd)}`}
              sub={sdg(r.refundSdg)}
              cmp={c("refundUsd", true)}
            />
            <Row
              label="صافي المبيعات"
              value={usd(r.netRevenueUsd)}
              sub={sdg(r.netSalesSdg)}
              strong
              cmp={c("netRevenueUsd")}
            />
            <Row
              label="تكلفة البضاعة المباعة"
              value={`− ${usd(r.netCogsUsd)}`}
              sub={`بعد ما عاد للمخزون ${usd(r.restockCostUsd)}`}
            />
            <Row
              label="مجمل الربح"
              value={usd(r.grossProfitUsd)}
              sub={
                r.grossMargin
                  ? `هامش ${formatMargin(r.grossMargin)}${p?.grossMargin ? ` (كان ${formatMargin(p.grossMargin)})` : ""}`
                  : undefined
              }
              strong
              cmp={c("grossProfitUsd")}
            />
            <Row
              label="المصاريف"
              value={`− ${usd(r.expensesUsd)}`}
              cmp={c("expensesUsd", true)}
              sub={r.expensesByCurrency
                .map((x) => `${formatAmount(x.amount, x.currencyCode === "SDG" ? 0 : 2)} ${x.currencyCode}`)
                .join(" + ")}
            />
            {!dec(r.stockLossUsd).isZero() ? (
              <Row
                label={dec(r.stockLossUsd).gt(0) ? "خسائر المخزون" : "مكسب المخزون (صافي)"}
                value={`${dec(r.stockLossUsd).gt(0) ? "−" : "+"} ${usd(dec(r.stockLossUsd).abs().toFixed(2))}`}
                sub="تسويات المخزون، وتكلفة متأخرة لوحدات بيعت، وبنود شحنات لم تصل"
              />
            ) : null}
            {!dec(r.cashDifferenceUsd).isZero() ? (
              <Row
                label={dec(r.cashDifferenceUsd).lt(0) ? "عجز الصندوق (صافي)" : "زيادة الصندوق (صافي)"}
                value={`${dec(r.cashDifferenceUsd).lt(0) ? "−" : "+"} ${usd(dec(r.cashDifferenceUsd).abs().toFixed(2))}`}
                sub={`فروقات عدّ الورديات ${sdg(dec(r.cashDifferenceSdg).abs().toFixed(0))}`}
              />
            ) : null}
            <div
              className={`flex items-baseline justify-between gap-3 py-3 text-2xl font-bold ${loss ? "text-destructive" : ""}`}
            >
              <dt>{loss ? "صافي الخسارة" : "صافي الربح"}</dt>
              <dd className="inline-flex flex-wrap items-baseline justify-end gap-2 tabular-nums">
                {p ? (
                  <ChangeBadge
                    current={r.netProfitUsd}
                    previous={p.netProfitUsd}
                    title={`السابقة: ${usd(p.netProfitUsd)}`}
                  />
                ) : null}
                <bdi dir="ltr">{usd(r.netProfitUsd)}</bdi>
              </dd>
            </div>
          </dl>
          {p ? (
            <p className="text-xs text-muted-foreground">
              الفترة السابقة: صافي المبيعات {usd(p.netRevenueUsd)} · مجمل الربح {usd(p.grossProfitUsd)} · صافي الربح{" "}
              <bdi dir="ltr">{usd(p.netProfitUsd)}</bdi>
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            الخصومات الممنوحة: {sdg(r.discountsSdg)}. التالف من المرتجعات: {usd(r.damagedCostUsd)} (ضمن التكلفة). فروقات
            العملة على حسابات الموردين تُضاف في تقرير لاحق.
          </p>
        </Card>

        <div className="flex flex-col gap-6">
          {r.adjustmentsByReason.length ? (
            <Card>
              <CardHeader>
                <CardTitle>خسائر المخزون</CardTitle>
                <CardDescription>
                  بمتوسط التكلفة لحظة اعتماد التسوية (D-111)
                  {dec(r.netCogsUsd).gt(0)
                    ? ` · ${formatMargin(dec(r.stockLossUsd).div(r.netCogsUsd).toString())} من تكلفة المبيعات`
                    : ""}
                </CardDescription>
              </CardHeader>
              <dl className="divide-y divide-border">
                {r.adjustmentsByReason.map((a) => (
                  <Row
                    key={a.reason}
                    label={`${REASON_LABELS[a.reason as AdjustmentReason] ?? a.reason} (${a.count})`}
                    value={signedUsd(a.usd)}
                  />
                ))}
                {!dec(r.stockLossUsd).minus(r.adjustmentsUsd).isZero() ? (
                  <Row
                    label="الشحنات والتكاليف المتأخرة"
                    value={signedUsd(dec(r.stockLossUsd).minus(r.adjustmentsUsd).toFixed(2))}
                  />
                ) : null}
                <Row label="الإجمالي" value={signedUsd(r.stockLossUsd)} strong />
              </dl>
              {r.adjustmentsByUser.length ? (
                <p className="text-sm text-muted-foreground">
                  حسب من سجّلت (دون الجرد):{" "}
                  {r.adjustmentsByUser.map((u) => `${u.name} ${signedUsd(u.usd)} (${u.count})`).join(" · ")}
                </p>
              ) : null}
              <Link href="/admin/stock/adjustments" className="text-sm font-semibold underline">
                سجل التسويات
              </Link>
            </Card>
          ) : null}

          {r.cashDifferenceByCashier.length ? (
            <Card>
              <CardHeader>
                <CardTitle>فروقات الصندوق حسب الموظفة</CardTitle>
                <CardDescription>
                  الورديات التي اختلف فيها المعدود عن المتوقع — لمتابعة النمط المتكرر (D-87).
                </CardDescription>
              </CardHeader>
              <dl className="divide-y divide-border">
                {r.cashDifferenceByCashier.map((c) => (
                  <Row
                    key={c.name}
                    label={`${c.name} (${c.shifts} وردية)`}
                    value={usd(c.usd)}
                    sub={`عجز ${sdg(c.shortSdg)} · زيادة ${sdg(c.overSdg)}`}
                  />
                ))}
              </dl>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>المصاريف حسب القسم</CardTitle>
            </CardHeader>
            {r.expensesByCategory.length ? (
              <dl className="divide-y divide-border">
                {r.expensesByCategory.map((c) => (
                  <Row
                    key={c.name}
                    label={c.name}
                    value={usd(c.usd)}
                    sub={c.original
                      .map((x) => `${formatAmount(x.amount, x.currencyCode === "SDG" ? 0 : 2)} ${x.currencyCode}`)
                      .join(" + ")}
                  />
                ))}
              </dl>
            ) : (
              <p className="text-muted-foreground">لا مصاريف.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
