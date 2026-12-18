import { Gift, Tag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/admin/empty-state";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/session";
import { formatShortDate } from "@/lib/format";
import { PROMOTION_STATUS_LABELS, listPromotions } from "@/lib/promotions";
import { shopDayStart } from "@ghusn/core";
import { PromotionRowActions } from "./row-actions";

export const metadata: Metadata = { title: "العروض | غصن" };

const VARIANT = { active: "success", scheduled: "warning", ended: "default", stopped: "default" } as const;
const date = (d: string) => formatShortDate(shopDayStart(d));

/** العروض والتخفيضات (D-212): الجارية ثم القادمة ثم المنتهية. */
export default async function PromotionsPage() {
  await requirePermission({ promotion: ["manage"] });
  const rows = await listPromotions();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="العروض والتخفيضات"
        description="نسبة على صنف أو قسم أو كل المتجر لفترة. تُطبَّق وحدها في نقطة البيع: أكبر نسبة فقط، والصنف الذي يصير تحت تكلفته يُستثنى."
        actions={
          <Button asChild>
            <Link href="/admin/promotions/new">+ عرض جديد</Link>
          </Button>
        }
      />
      {rows.length === 0 ? (
        <EmptyState icon={Tag} title="لا عروض بعد — أنشئي أول عرض لمناسبة قادمة." />
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3 sm:flex-nowrap"
            >
              <span
                className={`grid size-14 shrink-0 place-items-center rounded-xl text-lg font-bold tabular-nums ${
                  p.status === "active" || p.status === "scheduled"
                    ? "bg-gold text-white"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {p.kind === "FREE_WRAP" ? <Gift aria-hidden className="size-6" /> : `${p.percent}%`}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="font-semibold">
                  {p.nameAr}
                  {p.occasion ? (
                    <span className="text-sm font-normal text-muted-foreground"> · {p.occasion}</span>
                  ) : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {p.scope} · {p.channels}
                </p>
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant={VARIANT[p.status]}>{PROMOTION_STATUS_LABELS[p.status]}</Badge>
                  <span className="text-muted-foreground tabular-nums">
                    {date(p.from)} — {date(p.to)}
                  </span>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3 max-sm:w-full max-sm:justify-between">
                <Link
                  href={`/admin/promotions/${p.id}/report`}
                  className="text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline tabular-nums"
                >
                  {p.used} بالعرض · {p.kind === "FREE_WRAP" ? "التقرير" : "الأصناف والتقرير"}
                </Link>
                <PromotionRowActions id={p.id} name={p.nameAr} status={p.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
