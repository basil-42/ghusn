import { addDays, shopDay, shopDayStart, shopMonthRange } from "@ghusn/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth/session";
import { formatAmount, formatDateTime, formatMonthKey } from "@/lib/format";
import { rangeLabel } from "@/lib/report-period";
import { MOVEMENT_LABELS, listWallets, walletStatement, type MovementKind } from "@/lib/wallets";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
import { voidAdjustmentAction } from "../actions";
import { AdjustmentForm, OpeningForm, ToggleWalletForm } from "../forms";
import { PageHeader } from "@/components/admin/page-header";

export const metadata: Metadata = { title: "كشف علبة | غصن" };

const LINKS: Partial<Record<MovementKind, (id: string) => string>> = {
  SALE: (id) => `/pos/receipt/${id}`,
  REFUND: (id) => `/pos/returns/${id}`,
  SHIPMENT_COST: (id) => `/admin/shipments/${id}`,
  SUPPLIER_PAYMENT: (id) => `/admin/suppliers/${id}`,
  CAPITAL: () => "/admin/wallets#money-in",
  ORDER: (id) => `/admin/orders/${id}`,
  ORDER_REFUND: (id) => `/admin/orders/${id}`,
  SHIFT_DIFF: (id) => `/pos/shift?closed=${id}`,
  SHIFT_OPEN_DIFF: (id) => `/pos/shift?closed=${id}`,
};

export default async function WalletPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ kind?: string; month?: string; from?: string; to?: string }>;
}) {
  await requirePermission({ wallet: ["update"] });
  const { id } = await params;
  const q = await searchParams;
  const wallet = (await listWallets()).find((w) => w.id === id);
  if (!wallet) notFound();
  // فلتر من التدفق النقدي (D-127): نوع حركة و/أو شهر
  const kind = q.kind && q.kind in MOVEMENT_LABELS ? (q.kind as MovementKind) : undefined;
  const month = q.month && /^\d{4}-\d{2}$/.test(q.month) ? q.month : undefined;
  // أو فترة بأيام المحل من التدفق النقدي بأي فترة (D-182)
  const days =
    !month && q.from && q.to && DAY.test(q.from) && DAY.test(q.to) && q.from <= q.to
      ? { from: q.from, to: q.to }
      : null;
  const range = month
    ? shopMonthRange(month)
    : days
      ? { start: shopDayStart(days.from), end: shopDayStart(addDays(days.to, 1)) }
      : undefined;
  const filtered = Boolean(kind || range);
  const rows = await walletStatement(id, 200, { kind, range });
  const today = shopDay(new Date());
  const decimals = wallet.currencyCode === "SDG" ? 0 : 2;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={wallet.name}
        back={{ href: "/admin/wallets", label: "المال" }}
        description={
          <>
            الرصيد{" "}
            <bdi
              dir="ltr"
              className={`text-xl font-bold text-foreground tabular-nums ${wallet.balance.startsWith("-") ? "text-destructive" : ""}`}
            >
              {formatAmount(wallet.balance, decimals)} {wallet.symbol}
            </bdi>
            {wallet.balanceUsd && wallet.currencyCode !== "USD" ? (
              <>
                {" "}
                <bdi dir="ltr">≈ {formatAmount(wallet.balanceUsd)} $</bdi> بسعر اليوم
              </>
            ) : null}
          </>
        }
      />

      {wallet.isActive ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>الرصيد الافتتاحي (جرد)</CardTitle>
              <CardDescription>
                المبلغ الموجود فعلاً في لحظة الجرد. ما قبلها لا يُحسب، وكل حركة بعدها تُضاف أو تُخصم.
              </CardDescription>
            </CardHeader>
            {wallet.opening ? (
              <p className="text-sm">
                <bdi dir="ltr" className="font-bold tabular-nums">
                  {formatAmount(wallet.opening.amount, decimals)} {wallet.symbol}
                </bdi>{" "}
                في {formatDateTime(wallet.opening.at)} — لتغييره ألغه من الكشف أدناه ثم أدخل الجديد.
              </p>
            ) : (
              <OpeningForm walletId={wallet.id} symbol={wallet.symbol} today={today} />
            )}
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>تسوية</CardTitle>
              <CardDescription>فرق جرد أو رسوم أو خطأ قديم — بسبب مكتوب ويظهر في الكشف.</CardDescription>
            </CardHeader>
            <AdjustmentForm walletId={wallet.id} symbol={wallet.symbol} today={today} />
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>كشف الحساب</CardTitle>
          <CardDescription>
            {filtered ? (
              <>
                مفلتر:{" "}
                {[
                  kind ? MOVEMENT_LABELS[kind] : null,
                  month ? formatMonthKey(month) : days ? rangeLabel(days.from, days.to) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                —{" "}
                <Link href={`/admin/wallets/${wallet.id}`} className="font-semibold underline underline-offset-4">
                  كل الحركات
                </Link>
              </>
            ) : (
              "أحدث 200 حركة، والرصيد بعد كل حركة."
            )}
          </CardDescription>
        </CardHeader>
        {rows.length === 0 ? (
          <p className="text-muted-foreground">لا حركات.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border text-start">
                  <th className="p-2 text-start font-semibold">التاريخ</th>
                  <th className="p-2 text-start font-semibold">الحركة</th>
                  <th className="p-2 text-end font-semibold">المبلغ</th>
                  <th className="p-2 text-end font-semibold">الرصيد</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const link = LINKS[r.kind]?.(r.refId);
                  const label = [MOVEMENT_LABELS[r.kind], r.ref, r.note].filter(Boolean).join(" · ");
                  return (
                    <tr key={r.rowId} className="border-b border-border last:border-0 align-top">
                      <td className="whitespace-nowrap p-2">{formatDateTime(r.at)}</td>
                      <td className="p-2">
                        {link ? (
                          <Link href={link} prefetch={false} className="underline">
                            {label}
                          </Link>
                        ) : (
                          label
                        )}
                        {r.kind === "OPENING" || r.kind === "MANUAL" ? (
                          <form action={voidAdjustmentAction} className="mt-1 flex gap-1">
                            <input type="hidden" name="id" value={r.refId} />
                            <input
                              name="reason"
                              placeholder="سبب الإلغاء"
                              aria-label="سبب الإلغاء"
                              className="min-h-9 w-28 rounded-lg border border-input bg-card px-2 text-xs"
                            />
                            <Button type="submit" size="sm" variant="ghost" className="text-destructive">
                              إلغاء
                            </Button>
                          </form>
                        ) : null}
                      </td>
                      <td
                        dir="ltr"
                        className={`p-2 text-end tabular-nums ${r.amount.startsWith("-") ? "text-destructive" : "text-primary"}`}
                      >
                        {formatAmount(r.amount, decimals)}
                      </td>
                      <td dir="ltr" className="p-2 text-end font-semibold tabular-nums">
                        {formatAmount(r.balance, decimals)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ToggleWalletForm id={wallet.id} isActive={wallet.isActive} />
    </div>
  );
}
