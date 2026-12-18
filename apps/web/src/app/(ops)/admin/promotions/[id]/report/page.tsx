import { shopDayStart } from "@ghusn/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatAmount, formatMargin, formatPercent, formatShortDate } from "@/lib/format";
import { PROMOTION_STATUS_LABELS, promotionReport } from "@/lib/promotions";

export const metadata: Metadata = { title: "تقرير العرض | غصن" };

const date = (d: string) => formatShortDate(shopDayStart(d));

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <b className="text-xl tabular-nums">
        <bdi dir="ltr">{value}</bdi>
      </b>
      {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
    </Card>
  );
}

/** تقرير العرض (D-212): القطع والإيراد وكلفة الخصم والربح بعده، ومقارنة بنفس المدة قبله. */
export default async function PromotionReportPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission({ promotion: ["manage"] });
  const { id } = await params;
  const r = await promotionReport(id);
  if (!r) notFound();
  const canCost = roleCan(session.user.role, { cost: ["read"] });
  const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={r.name}
        back={{ href: "/admin/promotions", label: "العروض" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={r.status === "active" ? "success" : r.status === "scheduled" ? "warning" : "default"}>
              {PROMOTION_STATUS_LABELS[r.status]}
            </Badge>
            {r.percent ? `${r.percent}% · ` : "تغليف مجاني · "}
            {date(r.from)} — {date(r.to)} · على {r.scopeText} · {r.channels}
          </span>
        }
      />
      {r.wrap ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="طلبات بتغليف مجاني" value={String(r.wrap.orders)} />
          <Stat label="قيمة التغليف المُعفى" value={sdg(r.wrap.waivedSdg)} />
        </div>
      ) : r.sales ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="قطع بيعت بالعرض"
              value={formatAmount(r.sales.units, 0)}
              sub={`المحل ${formatAmount(r.sales.shopUnits, 0)} · المتجر ${formatAmount(r.sales.webUnits, 0)}`}
            />
            <Stat
              label={`نفس المدة قبل العرض (${r.days} يوم)`}
              value={formatAmount(r.sales.prevUnits, 0)}
              sub={r.sales.change ? `التغيّر ${formatPercent(r.sales.change)}` : "لا مبيعات قبله للمقارنة"}
            />
            <Stat
              label="كلفة الخصم"
              value={sdg(r.sales.discountSdg)}
              sub={`≈ ${formatAmount(r.sales.discountUsd, 0)} $`}
            />
            {canCost ? (
              <Stat
                label="ربح المحل بعد الخصم"
                value={`${formatAmount(r.sales.shopProfitUsd, 0)} $`}
                sub="بتكلفة لحظة البيع"
              />
            ) : (
              <Stat label="الإيراد بعد العرض" value={sdg(r.sales.revenueSdg)} />
            )}
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[360px] text-sm tabular-nums">
                <thead className="bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 text-start font-semibold">الصنف</th>
                    <th className="px-3 py-2.5 text-end font-semibold">القطع</th>
                    <th className="px-3 py-2.5 text-end font-semibold">خصم العرض</th>
                  </tr>
                </thead>
                <tbody>
                  {r.sales.items.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">
                        لم يُبع شيء بهذا العرض بعد.
                      </td>
                    </tr>
                  ) : (
                    r.sales.items.map((i) => (
                      <tr key={i.label} className="border-t border-border">
                        <td className="px-3 py-2.5">{i.label}</td>
                        <td className="px-3 py-2.5 text-end">{formatAmount(i.units, 0)}</td>
                        <td className="px-3 py-2.5 text-end">{formatAmount(i.discountSdg, 0)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
          {r.covered ? (
            <Card className="overflow-hidden">
              <div className="flex flex-col gap-1 px-4 pt-4 pb-3">
                <h2 className="font-semibold">الأصناف المشمولة ({r.covered.total})</h2>
                <p className="text-sm text-muted-foreground">
                  بأسعار اليوم وتكلفتها الحالية.
                  {r.covered.excluded
                    ? ` ${r.covered.excluded} مستثنى لأن سعره بعد العرض يصير تحت تكلفته — يُباع بسعره العادي.`
                    : ""}
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-sm tabular-nums">
                  <thead className="bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 text-start font-semibold">الصنف</th>
                      <th className="px-3 py-2.5 text-end font-semibold">السعر</th>
                      <th className="px-3 py-2.5 text-end font-semibold">بعد العرض</th>
                      <th className="px-3 py-2.5 text-end font-semibold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.covered.rows.map((c, i) => (
                      <tr key={i} className="border-t border-border">
                        <td className="px-3 py-2.5">{c.label}</td>
                        <td className="px-3 py-2.5 text-end">{formatAmount(c.priceSdg, 0)}</td>
                        <td
                          className={`px-3 py-2.5 text-end font-semibold ${c.state === "excluded" ? "text-muted-foreground line-through" : ""}`}
                        >
                          {formatAmount(c.promoSdg, 0)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-end text-xs font-bold ${c.state === "excluded" ? "text-destructive" : c.state === "low" ? "text-warning" : "text-muted-foreground"}`}
                        >
                          {canCost && c.margin !== null ? `${formatMargin(c.margin)} · ` : ""}
                          {c.state === "excluded" ? "مستثنى" : c.state === "low" ? "هامش منخفض" : "عليه العرض"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {r.covered.total > r.covered.rows.length ? (
                <p className="px-4 py-2 text-xs text-muted-foreground">
                  يظهر أول {r.covered.rows.length} من {r.covered.total}.
                </p>
              ) : null}
            </Card>
          ) : null}
          <p className="text-xs text-muted-foreground">
            طلبات المتجر تُحسب من إنشائها (عدا الملغاة والمحاولات غير المكتملة)، وكلفة خصمها بالدولار بسعر الجنيه اليوم.
          </p>
        </>
      ) : null}
    </div>
  );
}
