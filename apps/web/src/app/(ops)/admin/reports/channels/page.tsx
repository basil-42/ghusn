import { dec } from "@ghusn/core";
import type { Metadata } from "next";
import { ChangeBadge } from "@/components/admin/change-badge";
import { PageHeader } from "@/components/admin/page-header";
import { PeriodPicker } from "@/components/admin/period-picker";
import { PrintButton } from "@/components/admin/print-button";
import { PrintHeader } from "@/components/admin/print-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth/session";
import { formatAmount, formatMargin } from "@/lib/format";
import { CITY_LABELS } from "@/lib/orders";
import { compareLabel, periodLine, readReportPeriod } from "@/lib/report-period";
import { channelsReport, type ChannelsReport } from "@/lib/store-reports";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "المحل والمتجر | غصن" };

const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;
const usd = (v: string) => `${formatAmount(v)} $`;
const FULFILLMENT: Record<string, string> = { DELIVERY: "توصيل", PICKUP: "استلام من المحل" };
const CHANNELS: Record<string, string> = { WEB: "الموقع", WHATSAPP: "واتساب", POS: "من المحل" };

type Channel = ChannelsReport["shop"];

function ChannelCard({
  title,
  c,
  prev,
  tone,
  unit,
}: {
  title: string;
  c: Channel;
  prev?: Channel;
  tone: string;
  unit: string;
}) {
  return (
    <Card className="flex flex-col gap-2 p-5">
      <div className="flex items-center gap-2">
        <span aria-hidden className={cn("size-3 rounded-sm", tone)} />
        <h2 className="font-bold">{title}</h2>
        {c.share ? <span className="text-sm text-muted-foreground">{formatMargin(c.share)}</span> : null}
      </div>
      <b className="flex flex-wrap items-baseline gap-2 text-2xl tabular-nums">
        <bdi dir="ltr">{sdg(c.netSdg)}</bdi>
        {prev ? <ChangeBadge current={c.netSdg} previous={prev.netSdg} title={`السابقة: ${sdg(prev.netSdg)}`} /> : null}
      </b>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">العدد</dt>
          <dd className="font-semibold tabular-nums">
            {c.count} {unit}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">متوسط</dt>
          <dd className="font-semibold tabular-nums">{c.avgSdg ? sdg(c.avgSdg) : "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">مجمل الربح</dt>
          <dd className="font-semibold tabular-nums">
            <bdi dir="ltr">{usd(c.profitUsd)}</bdi>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">الهامش</dt>
          <dd className="font-semibold tabular-nums">{c.margin ? formatMargin(c.margin) : "—"}</dd>
        </div>
      </dl>
    </Card>
  );
}

/** المحل مقابل المتجر (D-183): مجموع القناتين = الأرباح والخسائر. للمالك والمديرة (فيه الربح). */
export default async function ChannelsReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ report: ["read"], cost: ["read"] });
  const period = await readReportPeriod(await searchParams);
  const [r, p] = await Promise.all([
    channelsReport(period),
    period.compare ? channelsReport(period.compare) : Promise.resolve(null),
  ]);
  const line = periodLine(period);
  const vs = compareLabel(period);
  const storeOrders = r.fulfillment.reduce((a, f) => a + f.count, 0);
  const shareDelta =
    p?.store.share && r.store.share ? dec(r.store.share).minus(p.store.share).mul(100).toFixed(0) : null;

  return (
    <div className="print-report flex flex-col gap-6">
      <PrintHeader title="المحل والمتجر" period={vs ? `${line} · ${vs}` : line} issuedBy={session.user.name} />
      <PageHeader
        title="المحل مقابل المتجر"
        description="فواتير نقطة البيع (بعد مرتجعاتها) مقابل طلبات المتجر المسلّمة — مجموعهما يطابق الأرباح والخسائر."
        actions={<PrintButton />}
      />
      <PeriodPicker path="/admin/reports/channels" period={period} />

      <Card className="flex flex-col gap-3 p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-bold">حصة صافي المبيعات</h2>
          {shareDelta && shareDelta !== "0" && shareDelta !== "-0" ? (
            <span className="text-sm text-muted-foreground">
              المتجر {Number(shareDelta) > 0 ? "↑" : "↓"} {Math.abs(Number(shareDelta))} نقاط عن السابقة
            </span>
          ) : null}
        </div>
        <div className="flex h-4 overflow-hidden rounded-full bg-muted" aria-hidden>
          {r.shop.share ? (
            <span className="bg-forest" style={{ width: `${dec(r.shop.share).mul(100).toFixed(2)}%` }} />
          ) : null}
          {r.store.share ? (
            <span className="bg-gold" style={{ width: `${dec(r.store.share).mul(100).toFixed(2)}%` }} />
          ) : null}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ChannelCard title="المحل" c={r.shop} prev={p?.shop} tone="bg-forest" unit="فاتورة" />
        <ChannelCard title="المتجر" c={r.store} prev={p?.store} tone="bg-gold" unit="طلباً" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>طلبات المتجر المسلّمة ({storeOrders})</CardTitle>
          <CardDescription>كيف وصلت، وإلى أين.</CardDescription>
        </CardHeader>
        {storeOrders ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
            {[
              {
                title: "طريقة الاستلام",
                rows: r.fulfillment.map((f) => ({ label: FULFILLMENT[f.key] ?? f.key, count: f.count })),
              },
              {
                title: "المدينة (توصيل)",
                rows: r.cities.map((c) => ({ label: c.key ? CITY_LABELS[c.key] : "غير محددة", count: c.count })),
              },
              {
                title: "مصدر الطلب",
                rows: r.channels.map((c) => ({ label: CHANNELS[c.key] ?? c.key, count: c.count })),
              },
            ].map((g) => {
              const total = g.rows.reduce((a, x) => a + x.count, 0) || 1;
              return (
                <dl key={g.title} className="flex flex-col gap-1.5 text-sm">
                  <dt className="font-semibold">{g.title}</dt>
                  {g.rows.map((x) => (
                    <dd key={x.label} className="flex justify-between gap-3 tabular-nums">
                      <span>{x.label}</span>
                      <span>
                        {x.count}{" "}
                        <span className="text-xs text-muted-foreground">
                          {formatMargin(dec(x.count).div(total).toFixed(4))}
                        </span>
                      </span>
                    </dd>
                  ))}
                </dl>
              );
            })}
          </div>
        ) : (
          <p className="text-muted-foreground">لم يُسلَّم أي طلب من المتجر في هذه الفترة.</p>
        )}
      </Card>
    </div>
  );
}
