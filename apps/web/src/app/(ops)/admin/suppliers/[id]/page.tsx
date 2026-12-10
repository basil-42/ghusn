import { dec, reportPeriodParams, shopDay } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { PeriodPicker } from "@/components/admin/period-picker";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatAmount, formatDateTime, formatShortDate } from "@/lib/format";
import { periodLine, readReportPeriod, type ReportPeriod } from "@/lib/report-period";
import { safeStatus } from "@/lib/shifts";
import { COUNTRIES, ENTRY_LABELS, getSupplierStatement } from "@/lib/suppliers";
import { cn } from "@/lib/utils";
import { walletPicks } from "@/lib/wallets";
import { BalanceBadge } from "../balance";
import { EditSupplierForm, PaymentForm, VoidEntryForm } from "../forms";

export const metadata: Metadata = { title: "مورد | غصن" };

const STATEMENT_UNITS = [
  ["all", "الكل"],
  ["month", "شهر"],
  ["quarter", "ربع"],
  ["year", "سنة"],
  ["custom", "من – إلى"],
] as const;

export default async function SupplierPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ supplier: ["read"] });
  const { id } = await params;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  // الكشف كاملاً افتراضياً، أو لفترة (D-204)
  const period: ReportPeriod | null =
    one(sp.p) && one(sp.p) !== "all" ? await readReportPeriod(sp, { compare: "none" }) : null;
  const showVoided = one(sp.voided) === "1";
  const data = await getSupplierStatement(
    id,
    period ? { start: period.start, end: period.periodEnd } : { start: null, end: null },
    showVoided,
  );
  if (!data) notFound();
  const { supplier, lines } = data;
  const cur = supplier.currency;
  const role = session.user.role;
  const canPay = roleCan(role, { supplierPayment: ["create"] });
  const canVoid = roleCan(role, { supplierPayment: ["void"] });
  // أرصدة المحافظ للمالك فقط (D-86): تظهر في النموذج ويُمنع الدفع فوقها (D-132)
  const wallets = canPay ? await walletPicks(roleCan(role, { wallet: ["update"] })) : [];
  const [safe, currencies] = canPay
    ? await Promise.all([
        safeStatus(),
        prisma.currency.findMany({ where: { isActive: true }, select: { code: true }, orderBy: { code: "asc" } }),
      ])
    : [null, []];
  const amount = (v: string) => formatAmount(v, cur.decimals);
  const money = (v: string) => `${amount(v)} ${cur.symbol}`;
  const owedLabel = (v: string) => (dec(v).gt(0) ? "علينا للمورد" : dec(v).lt(0) ? "لنا عند المورد" : "لا رصيد");

  const path = `/admin/suppliers/${supplier.id}`;
  const voidedParam = showVoided ? "1" : undefined;
  const unitHref = (u: string) => {
    if (u === "all") return voidedParam ? `${path}?voided=1` : path;
    const q = new URLSearchParams({ p: u });
    if (u === "custom") {
      q.set("from", period?.fromDay ?? shopDay(new Date()).slice(0, 8) + "01");
      q.set("to", period?.toDay ?? shopDay(new Date()));
    } else if (period && period.unit !== "custom") q.set("d", period.anchor);
    if (voidedParam) q.set("voided", "1");
    return `${path}?${q.toString()}`;
  };
  const activeUnit = period?.unit ?? "all";
  const voidedHref = (() => {
    const q = new URLSearchParams(period ? reportPeriodParams(period) : {});
    if (!showVoided) q.set("voided", "1");
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  })();
  const fromLabel = period ? formatShortDate(period.start) : null;
  const closeAt = period && !period.partial ? new Date(period.periodEnd.getTime() - 1) : new Date();
  const periodText = period ? periodLine(period) : "كل الحركات";

  return (
    <div className="print-report flex flex-col gap-6">
      <PrintHeader title={`كشف حساب مورد — ${supplier.name}`} period={`${periodText} · بـ${cur.nameAr}`} />
      <PageHeader
        title={supplier.name}
        back={{ href: "/admin/suppliers", label: "الموردون" }}
        description={
          <>
            {COUNTRIES[supplier.country] ?? supplier.country} · حساب بـ {cur.nameAr}
            {supplier.phone ? (
              <>
                {" · "}
                <bdi dir="ltr">{supplier.phone}</bdi>
              </>
            ) : null}
          </>
        }
        actions={
          <>
            <BalanceBadge balance={data.balance} symbol={cur.symbol} decimals={cur.decimals} />
            <PrintButton />
          </>
        }
      />

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:hidden">
        <Card className="gap-1">
          <CardDescription>الرصيد بالدولار (بسعر يوم الشراء)</CardDescription>
          <p dir="ltr" className="text-end text-2xl font-bold tabular-nums">
            {formatAmount(data.balanceUsd)} $
          </p>
        </Card>
        <Card className="gap-1">
          <CardDescription>فروقات عملة محققة</CardDescription>
          <p dir="ltr" className="text-end text-2xl font-bold tabular-nums">
            {formatAmount(data.realizedFxUsd)} $
          </p>
          <p className="text-xs text-muted-foreground">
            {dec(data.realizedFxUsd).gt(0) ? "ربح" : dec(data.realizedFxUsd).lt(0) ? "خسارة" : "لا فرق"} من سداد بسعر
            صرف غير سعر الشراء
          </p>
        </Card>
      </section>

      {canPay ? (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle>تسجيل دفعة</CardTitle>
            <CardDescription>
              تُحوَّل للدولار بسعر صرف عملة الدفع في تاريخه. من الخزنة: على الوردية المفتوحة.
            </CardDescription>
          </CardHeader>
          <PaymentForm
            supplierId={supplier.id}
            supplierCurrency={cur.code}
            today={shopDay(new Date())}
            wallets={wallets}
            safe={safe ?? { cashWalletId: null, shift: null }}
            allowOutside={roleCan(role, { supplierPayment: ["outside"] })}
            currencies={currencies.map((c) => c.code)}
          />
        </Card>
      ) : null}

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <h2 className="text-lg font-bold">كشف الحساب</h2>
          <Link
            href={voidedHref}
            aria-pressed={showVoided}
            className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-semibold hover:border-primary"
          >
            <span
              aria-hidden
              className={cn(
                "grid size-5 place-items-center rounded border-2",
                showVoided ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground",
              )}
            >
              {showVoided ? "✓" : ""}
            </span>
            إظهار الملغاة
          </Link>
        </div>

        <div className="flex flex-col gap-3 print:hidden">
          <nav aria-label="فترة الكشف" className="flex flex-wrap gap-2">
            {STATEMENT_UNITS.map(([u, label]) => (
              <Link
                key={u}
                href={unitHref(u)}
                aria-current={activeUnit === u ? "true" : undefined}
                className={cn(
                  "flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold whitespace-nowrap",
                  activeUnit === u
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card hover:border-primary",
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
          {period ? (
            <PeriodPicker
              path={path}
              period={period}
              units={[period.unit]}
              compare={false}
              keep={{ voided: voidedParam }}
            />
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="gap-1 p-4">
            <span className="text-sm text-muted-foreground">
              {period ? `رصيد أول الفترة (${fromLabel})` : "رصيد أول الحساب"}
            </span>
            <b dir="ltr" className="text-end text-xl tabular-nums">
              {amount(data.opening)}
            </b>
          </Card>
          <Card className="gap-1 p-4">
            <span className="text-sm text-muted-foreground">علينا خلال الفترة · {data.debitCount}</span>
            <b dir="ltr" className="text-end text-xl tabular-nums">
              {amount(data.debitTotal)}
            </b>
          </Card>
          <Card className="gap-1 p-4">
            <span className="text-sm text-muted-foreground">دفعنا خلال الفترة · {data.creditCount}</span>
            <b dir="ltr" className="text-end text-xl text-forest tabular-nums">
              {amount(data.creditTotal)}
            </b>
          </Card>
          <Card className="gap-1 border-gold/50 bg-gold/10 p-4">
            <span className="text-sm text-muted-foreground">الرصيد الختامي ({formatShortDate(closeAt)})</span>
            <b dir="ltr" className="text-end text-xl tabular-nums">
              {money(data.closing)}
            </b>
            <span className="text-xs text-muted-foreground">{owedLabel(data.closing)}</span>
          </Card>
        </div>

        {data.openDebts.length > 0 || dec(data.unappliedCredit).gt(0) ? (
          <Card className="gap-2 p-4 print:hidden">
            <b>{data.openDebts.length > 0 ? "عليها متبقٍ" : "دفعة مقدّمة"}</b>
            {data.openDebts.length > 0 ? (
              <ul className="flex flex-col">
                {data.openDebts.map((d) => (
                  <li
                    key={d.id}
                    className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-0"
                  >
                    {d.shipment ? (
                      <Link
                        href={`/admin/shipments/${d.shipment.id}`}
                        className="font-semibold underline-offset-4 hover:underline"
                      >
                        <bdi dir="ltr">{d.shipment.number}</bdi>
                      </Link>
                    ) : (
                      <span>{ENTRY_LABELS[d.kind]}</span>
                    )}
                    <span dir="ltr" className="tabular-nums">
                      {money(d.remaining)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {dec(data.unappliedCredit).gt(0) ? (
              <p className="text-sm">
                دفعنا أكثر مما علينا بـ <bdi dir="ltr">{money(data.unappliedCredit)}</bdi> — تُخصم من الشحنة القادمة.
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">الدفعات تُوزَّع على الشحنات من الأقدم أولاً.</p>
          </Card>
        ) : null}

        {lines.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border p-6 text-center text-muted-foreground">
            {period ? "لا توجد حركات في هذه الفترة." : "لا توجد حركات بعد."}
          </p>
        ) : (
          <>
            {/* الحاسوب والطباعة: جدول محاسبي */}
            <div className="hidden overflow-x-auto rounded-2xl border border-border bg-card sm:block print:block print:border-0">
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-start font-semibold">التاريخ</th>
                    <th className="px-3 py-2 text-start font-semibold">البيان</th>
                    <th className="px-3 py-2 text-left font-semibold">علينا</th>
                    <th className="px-3 py-2 text-left font-semibold">دفعنا</th>
                    <th className="px-3 py-2 text-left font-semibold">الرصيد</th>
                    {canVoid ? <th className="w-24 px-3 py-2 print:hidden" aria-label="إجراء" /> : null}
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-muted/60 font-semibold">
                    <td className="px-3 py-2 whitespace-nowrap">{fromLabel ?? ""}</td>
                    <td className="px-3 py-2">{period ? "رصيد أول الفترة" : "رصيد أول الحساب"}</td>
                    <td />
                    <td />
                    <td dir="ltr" className="px-3 py-2 text-left tabular-nums">
                      {amount(data.opening)}
                    </td>
                    {canVoid ? <td className="print:hidden" /> : null}
                  </tr>
                  {lines.map((l) => (
                    <tr
                      key={l.id}
                      className={cn(
                        "border-t border-border align-top",
                        l.voided && "text-muted-foreground print:hidden",
                      )}
                    >
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatShortDate(l.occurredAt)}</td>
                      <td className="px-3 py-2">
                        <Describe line={l} />
                      </td>
                      <td dir="ltr" className={cn("px-3 py-2 text-left tabular-nums", l.voided && "line-through")}>
                        {l.debit ? amount(l.debit) : ""}
                      </td>
                      <td
                        dir="ltr"
                        className={cn("px-3 py-2 text-left text-forest tabular-nums", l.voided && "line-through")}
                      >
                        {l.credit ? amount(l.credit) : ""}
                      </td>
                      <td dir="ltr" className="px-3 py-2 text-left font-semibold tabular-nums">
                        {l.balance ? amount(l.balance) : "—"}
                      </td>
                      {canVoid ? (
                        <td className="px-3 py-1 print:hidden">
                          {!l.voided && l.kind !== "PURCHASE" ? (
                            <VoidEntryForm supplierId={supplier.id} entryId={l.id} />
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                  <tr className="border-t-2 border-foreground/40 bg-muted/60 font-bold">
                    <td className="px-3 py-2 whitespace-nowrap">{formatShortDate(closeAt)}</td>
                    <td className="px-3 py-2">الرصيد الختامي</td>
                    <td dir="ltr" className="px-3 py-2 text-left tabular-nums">
                      {amount(data.debitTotal)}
                    </td>
                    <td dir="ltr" className="px-3 py-2 text-left text-forest tabular-nums">
                      {amount(data.creditTotal)}
                    </td>
                    <td dir="ltr" className="px-3 py-2 text-left tabular-nums">
                      {money(data.closing)}
                    </td>
                    {canVoid ? <td className="print:hidden" /> : null}
                  </tr>
                </tbody>
              </table>
            </div>

            {/* الجوال: سطر لكل حركة */}
            <ul className="flex flex-col gap-2 sm:hidden print:hidden">
              {lines.map((l) => (
                <li
                  key={l.id}
                  className={cn(
                    "flex flex-col gap-2 rounded-2xl border border-border bg-card p-3",
                    l.voided && "opacity-60",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs text-muted-foreground">{formatShortDate(l.occurredAt)}</span>
                      <Describe line={l} />
                    </div>
                    <div className="text-end">
                      <b
                        dir="ltr"
                        className={cn("block tabular-nums", l.credit && "text-forest", l.voided && "line-through")}
                      >
                        {l.debit ? `+ ${amount(l.debit)}` : `− ${amount(l.credit ?? "0")}`}
                      </b>
                      <span className="text-xs text-muted-foreground">{l.debit ? "علينا" : "دفعنا"}</span>
                    </div>
                  </div>
                  {!l.voided ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-sm">
                      <span>
                        الرصيد بعدها:{" "}
                        <bdi dir="ltr" className="font-semibold tabular-nums">
                          {l.balance ? money(l.balance) : "—"}
                        </bdi>
                      </span>
                      {canVoid && l.kind !== "PURCHASE" ? (
                        <VoidEntryForm supplierId={supplier.id} entryId={l.id} />
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="hidden justify-between gap-8 pt-10 text-sm print:flex">
          <span className="flex-1 border-t border-foreground pt-2">توقيع غصن</span>
          <span className="flex-1 border-t border-foreground pt-2">توقيع المورد بالمطابقة</span>
        </div>
      </section>

      {roleCan(role, { supplier: ["update"] }) ? (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle>بيانات المورد</CardTitle>
          </CardHeader>
          <EditSupplierForm
            supplier={{
              id: supplier.id,
              name: supplier.name,
              country: supplier.country,
              phone: supplier.phone,
              notes: supplier.notes,
              isActive: supplier.isActive,
            }}
            countries={Object.entries(COUNTRIES).map(([value, label]) => ({ value, label }))}
          />
        </Card>
      ) : null}
    </div>
  );
}

type Line = NonNullable<Awaited<ReturnType<typeof getSupplierStatement>>>["lines"][number];

/** البيان: الشحنة برقمها، والدفعة بمصدرها ومرجعها. الأسماء والملاحظات الداخلية لا تُطبع. */
function Describe({ line: l }: { line: Line }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className={cn("font-semibold", l.voided && "line-through")}>
        {l.shipment ? (
          <>
            شحنة{" "}
            <Link href={`/admin/shipments/${l.shipment.id}`} className="underline-offset-4 hover:underline">
              <bdi dir="ltr">{l.shipment.number}</bdi>
            </Link>
          </>
        ) : (
          ENTRY_LABELS[l.kind]
        )}
        {l.walletName ? <span className="print:hidden">{` — من ${l.walletName}`}</span> : null}
        {l.reference ? (
          <>
            {" · "}
            <bdi dir="ltr">{l.reference}</bdi>
          </>
        ) : null}
      </span>
      <span className="text-xs text-muted-foreground print:hidden">
        {[
          l.shipment ? `${l.shipment.lineCount} بند` : null,
          l.paidAmount && l.paidCurrencyCode ? `دُفع ${formatAmount(l.paidAmount)} ${l.paidCurrencyCode}` : null,
          l.createdBy,
          l.realizedFxUsd ? `فرق عملة ${formatAmount(l.realizedFxUsd)} $` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {l.note ? <span className="text-xs print:hidden">{l.note}</span> : null}
      {l.voided ? (
        <span className="text-xs text-destructive">
          ملغاة {formatDateTime(l.voided.at)}
          {l.voided.by ? ` · ${l.voided.by}` : ""} — {l.voided.reason}
        </span>
      ) : null}
    </div>
  );
}
