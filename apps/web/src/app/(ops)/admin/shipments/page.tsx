import { SHIPMENT_STATUSES, dec, type ShipmentStatus } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { Plus, Truck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmitSelect } from "@/components/admin/auto-submit-select";
import { EmptyState } from "@/components/admin/empty-state";
import { LiveSearch } from "@/components/admin/live-search";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatAmount, formatDaysAgo, formatShortDate } from "@/lib/format";
import { STATUS_LABELS, listShipments, shipmentsNeedingAction } from "@/lib/shipments";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "الشحنات | غصن" };

export function StatusBadge({ status }: { status: ShipmentStatus }) {
  const variant =
    status === "RECEIVED"
      ? "success"
      : status === "CANCELLED"
        ? "destructive"
        : status === "DRAFT"
          ? "default"
          : "warning";
  return <Badge variant={variant}>{STATUS_LABELS[status]}</Badge>;
}

const ON_THE_WAY: ShipmentStatus[] = ["PURCHASED", "IN_TRANSIT", "IN_CUSTOMS", "ARRIVED"];

export default async function ShipmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; supplier?: string; page?: string }>;
}) {
  const session = await requirePermission({ shipment: ["read"] });
  const role = session.user.role;
  const sp = await searchParams;
  const status = SHIPMENT_STATUSES.find((s) => s === sp.status);
  const q = (sp.q ?? "").trim().slice(0, 100);
  const supplierId = sp.supplier || undefined;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const withCost = roleCan(role, { cost: ["read"] });
  const withPayments = roleCan(role, { supplier: ["read"] });

  const [list, action, suppliers] = await Promise.all([
    listShipments({ status, q, supplierId, page, withCost, withPayments }),
    shipmentsNeedingAction(withPayments),
    prisma.supplier.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  const { rows, counts, countAll, pages } = list;

  const href = (over: { status?: string | null; page?: number }) => {
    const p = new URLSearchParams();
    const st = over.status === undefined ? status : over.status;
    if (st) p.set("status", st);
    if (q) p.set("q", q);
    if (supplierId) p.set("supplier", supplierId);
    if (over.page && over.page > 1) p.set("page", String(over.page));
    const s = p.toString();
    return `/admin/shipments${s ? `?${s}` : ""}`;
  };
  const actionCount = action.arrived.length + action.drafts.length + action.unpaid.length;
  // ستة على الأكثر: الوصول أولاً، ثم غير المدفوعة، ثم المسودات
  const ACTION_LIMIT = 6;
  const arrivedShown = action.arrived.slice(0, ACTION_LIMIT);
  const unpaidShown = action.unpaid.slice(0, ACTION_LIMIT - arrivedShown.length);
  const shown = {
    arrived: arrivedShown,
    unpaid: unpaidShown,
    drafts: action.drafts.slice(0, ACTION_LIMIT - arrivedShown.length - unpaidShown.length),
  };
  const hiddenActions = actionCount - shown.arrived.length - shown.unpaid.length - shown.drafts.length;
  const filtered = Boolean(q || supplierId || status);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="الشحنات"
        description="كل شراء من مورد بتكاليفه — تُحسب منه تكلفة القطعة الحقيقية."
        actions={
          roleCan(role, { shipment: ["create"] }) ? (
            <Button asChild>
              <Link href="/admin/shipments/new">
                <Plus aria-hidden /> شحنة جديدة
              </Link>
            </Button>
          ) : null
        }
      />

      {actionCount > 0 ? (
        <section aria-label="يحتاج إجراء" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
          <h2 className="flex items-center gap-2 font-bold">
            يحتاج إجراء
            <span className="rounded-full bg-gold px-2 text-xs text-white tabular-nums">{actionCount}</span>
          </h2>
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-3">
            {shown.arrived.map((s) => (
              <ActionItem
                key={`a-${s.id}`}
                id={s.id}
                tone="gold"
                title="وصلت ولم تُستلم"
                line={`${s.number} · ${s.supplierName}`}
              />
            ))}
            {shown.unpaid.map((s) => (
              <ActionItem
                key={`u-${s.id}`}
                id={s.id}
                tone="danger"
                title="مستلمة ولم تُدفع بالكامل"
                line={`${s.number} · ${s.supplierName} · متبقي ${formatAmount(s.remaining, s.decimals)} ${s.symbol}`}
              />
            ))}
            {shown.drafts.map((s) => (
              <ActionItem
                key={`d-${s.id}`}
                id={s.id}
                tone="muted"
                title="مسودة لم تُؤكَّد"
                line={`${s.number} · ${s.supplierName} · أُنشئت ${formatDaysAgo(s.createdAt)}`}
              />
            ))}
          </ul>
          {hiddenActions > 0 ? <p className="text-sm text-muted-foreground">و{hiddenActions} أخرى</p> : null}
        </section>
      ) : null}

      <form role="search" className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_14rem]">
        <LiveSearch initial={q} placeholder="ابحثي برقم الشحنة أو المورد أو اسم منتج" />
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <AutoSubmitSelect name="supplier" defaultValue={supplierId ?? ""} aria-label="المورد">
          <option value="">كل الموردين</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </AutoSubmitSelect>
      </form>

      <nav aria-label="تصفية حسب الحالة" className="flex flex-wrap gap-2">
        {[undefined, ...SHIPMENT_STATUSES].map((s) => {
          const n = s ? counts[s] : countAll;
          const on = s === status;
          return (
            <Link
              key={s ?? "all"}
              href={href({ status: s ?? null, page: 1 })}
              aria-current={on ? "true" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-sm font-semibold",
                on ? "bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                !on && n === 0 && "opacity-50",
              )}
            >
              {s ? STATUS_LABELS[s] : "الكل"}
              <span
                className={cn("rounded-full px-2 text-xs tabular-nums", on ? "bg-primary-foreground/20" : "bg-muted")}
              >
                {n}
              </span>
            </Link>
          );
        })}
      </nav>

      {rows.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={filtered ? "لا توجد شحنات تطابق البحث." : "لا توجد شحنات هنا."}
          hint="كل شراء من مورد يُسجَّل كشحنة: البضاعة وتكاليف الشحن والجمارك، فتُحسب تكلفة القطعة الحقيقية."
          action={
            !filtered && roleCan(role, { shipment: ["create"] })
              ? { href: "/admin/shipments/new", label: "شحنة جديدة" }
              : null
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map((s) => {
            const money = (v: string) => `${formatAmount(v, s.currency.decimals)} ${s.currency.symbol}`;
            const cancelled = s.status === "CANCELLED";
            const paidShare =
              s.payment && dec(s.goodsTotal).gt(0)
                ? Math.min(100, Math.round(dec(s.payment.paid).div(s.goodsTotal).mul(100).toNumber()))
                : 0;
            return (
              <li key={s.id}>
                <Link
                  href={`/admin/shipments/${s.id}`}
                  className={cn(
                    "flex h-full flex-col gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-sage",
                    cancelled && "opacity-70",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <bdi dir="ltr" className="font-bold tabular-nums">
                        {s.number}
                      </bdi>
                      <p className="truncate text-sm text-muted-foreground">{s.supplierName}</p>
                    </div>
                    <StatusBadge status={s.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {s.status === "RECEIVED" && s.receivedAt
                      ? `استُلمت ${formatShortDate(s.receivedAt)}`
                      : s.status === "DRAFT"
                        ? `مسودة أُنشئت ${formatDaysAgo(s.createdAt)}`
                        : ON_THE_WAY.includes(s.status)
                          ? `شُريت ${formatShortDate(s.purchasedAt)} · ${formatDaysAgo(s.purchasedAt)}`
                          : formatShortDate(s.purchasedAt)}
                    {` · ${s.lineCount} بند`}
                  </p>

                  {cancelled ? null : (
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted/70 px-3 py-2 text-xs text-muted-foreground">
                      <div className="min-w-0">
                        البضاعة
                        <bdi
                          dir="ltr"
                          className="block text-sm font-semibold whitespace-nowrap text-foreground tabular-nums"
                        >
                          {money(s.goodsTotal)}
                        </bdi>
                      </div>
                      <div className="min-w-0">
                        التكاليف
                        <span className="block text-sm font-semibold whitespace-nowrap text-foreground tabular-nums">
                          {s.costsUsd !== null && s.costCount > 0 ? (
                            <bdi dir="ltr">{formatAmount(s.costsUsd)} $</bdi>
                          ) : s.costCount > 0 ? (
                            `${s.costCount} تكلفة`
                          ) : (
                            "—"
                          )}
                        </span>
                      </div>
                      {s.totalUsd !== null ? (
                        <div className="min-w-0">
                          الإجمالي
                          <bdi
                            dir="ltr"
                            className="block text-sm font-semibold whitespace-nowrap text-foreground tabular-nums"
                          >
                            {formatAmount(s.totalUsd)} $
                          </bdi>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {!cancelled && s.status !== "DRAFT" && s.status !== "RECEIVED" && s.costCount === 0 ? (
                    <p className="rounded-lg bg-gold/15 px-3 py-1.5 text-sm text-foreground">
                      لم تُضف تكاليف الشحن بعد — أضيفيها قبل الاستلام.
                    </p>
                  ) : null}

                  {s.payment ? (
                    <div className="mt-auto flex flex-col gap-1 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        {dec(s.payment.remaining).isZero() ? (
                          <span className="font-semibold text-forest">مدفوعة بالكامل</span>
                        ) : (
                          <>
                            <span>
                              {dec(s.payment.paid).isZero() ? "لم يُدفع شيء" : `مدفوع ${money(s.payment.paid)}`}
                            </span>
                            <span className="font-semibold">متبقي {money(s.payment.remaining)}</span>
                          </>
                        )}
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-border" aria-hidden>
                        <span className="block h-full rounded-full bg-sage" style={{ width: `${paidShare}%` }} />
                      </div>
                    </div>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {pages > 1 ? (
        <nav aria-label="الصفحات" className="flex items-center justify-center gap-3">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={href({ page: page - 1 })}>السابق</Link>
            </Button>
          ) : null}
          <span className="text-sm tabular-nums">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={href({ page: page + 1 })}>التالي</Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

function ActionItem({
  id,
  tone,
  title,
  line,
}: {
  id: string;
  tone: "gold" | "danger" | "muted";
  title: string;
  line: string;
}) {
  return (
    <li>
      <Link
        href={`/admin/shipments/${id}`}
        className={cn(
          "flex min-h-11 flex-col rounded-xl px-3 py-2 text-sm hover:ring-1 hover:ring-sage",
          tone === "gold" && "bg-gold/15",
          tone === "danger" && "bg-danger/10",
          tone === "muted" && "bg-muted",
        )}
      >
        <b className={cn(tone === "danger" && "text-danger")}>{title}</b>
        <span className="text-muted-foreground">{line}</span>
      </Link>
    </li>
  );
}
