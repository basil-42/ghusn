import { COMPARE_MODES, REPORT_UNITS, shopDay, type ReportUnit } from "@ghusn/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import {
  COMPARE_LABELS,
  UNIT_LABELS,
  compareLabel,
  periodHref,
  periodLine,
  type ReportPeriod,
} from "@/lib/report-period";
import { cn } from "@/lib/utils";

/**
 * منتقي الفترة الموحّد للتقارير (D-182) — روابط فقط (يعمل بلا جافاسكربت)، ويختفي في الطباعة.
 * الوحدة ← التنقّل (السابق/التالي) ← المقارنة. المخصص: من/إلى بنموذج GET.
 */
export function PeriodPicker({
  path,
  period,
  keep = {},
  units = REPORT_UNITS,
  compare = true,
  keepScroll = false,
}: {
  path: string;
  period: ReportPeriod;
  /** معاملات أخرى في الرابط تبقى عند تغيير الفترة (التبويب مثلاً) */
  keep?: Record<string, string | undefined>;
  units?: readonly ReportUnit[];
  compare?: boolean;
  /** التنقّل لا يرجع الصفحة لأعلاها (المنتقي في وسط الصفحة — كشف المورد D-205) */
  keepScroll?: boolean;
}) {
  const cmp = period.compareMode === "prev" ? undefined : period.compareMode;
  const unitHref = (u: ReportUnit) => {
    const q = new URLSearchParams();
    q.set("p", u);
    // الفترة الجارية ← اليوم نفسه («اليوم» من شهر ديسمبر = اليوم، لا 1 ديسمبر)؛ فترة سابقة ← يومها المرجعي
    const today = shopDay(new Date());
    const ref =
      period.fromDay <= today && today <= period.toDay
        ? today
        : period.unit === "custom"
          ? period.toDay
          : period.anchor;
    if (u !== "custom") q.set("d", ref);
    else {
      q.set("from", period.fromDay);
      q.set("to", period.toDay);
    }
    if (cmp) q.set("cmp", cmp);
    for (const [k, v] of Object.entries(keep)) if (v) q.set(k, v);
    return `${path}?${q.toString()}`;
  };
  const anchorHref = (d: string) => {
    const q = new URLSearchParams({ p: period.unit, d });
    if (cmp) q.set("cmp", cmp);
    for (const [k, v] of Object.entries(keep)) if (v) q.set(k, v);
    return `${path}?${q.toString()}`;
  };
  const chip = (active: boolean) =>
    cn(
      "flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold whitespace-nowrap",
      active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary",
    );
  const vs = compareLabel(period);

  return (
    <div className="flex flex-col gap-3 print:hidden">
      {units.length > 1 ? (
        <nav aria-label="الفترة" className="flex flex-wrap gap-2">
          {units.map((u) => (
            <Link
              scroll={!keepScroll}
              key={u}
              href={unitHref(u)}
              aria-current={period.unit === u ? "true" : undefined}
              className={chip(period.unit === u)}
            >
              {u === "custom" ? "من – إلى" : UNIT_LABELS[u]}
            </Link>
          ))}
        </nav>
      ) : null}

      {period.unit === "custom" ? (
        <Form action={path} scroll={!keepScroll} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="p" value="custom" />
          {cmp ? <input type="hidden" name="cmp" value={cmp} /> : null}
          {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
          <label className="flex flex-col gap-1 text-sm font-semibold">
            من
            <input
              type="date"
              name="from"
              defaultValue={period.fromDay}
              className="min-h-11 rounded-xl border border-input bg-card px-3 tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            إلى
            <input
              type="date"
              name="to"
              defaultValue={period.toDay}
              className="min-h-11 rounded-xl border border-input bg-card px-3 tabular-nums"
            />
          </label>
          <button type="submit" className="min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground">
            عرض
          </button>
        </Form>
      ) : (
        <div className="flex items-center gap-2">
          {period.prevAnchor ? (
            <Link
              scroll={!keepScroll}
              href={anchorHref(period.prevAnchor)}
              aria-label="الفترة السابقة"
              className="grid size-11 place-items-center rounded-full border border-border bg-card hover:border-primary"
            >
              <ChevronRight aria-hidden className="size-5" />
            </Link>
          ) : null}
          <span className="min-w-0 flex-1 text-center font-bold sm:flex-none sm:px-2">{periodLine(period)}</span>
          {period.nextAnchor ? (
            <Link
              scroll={!keepScroll}
              href={anchorHref(period.nextAnchor)}
              aria-label="الفترة التالية"
              className="grid size-11 place-items-center rounded-full border border-border bg-card hover:border-primary"
            >
              <ChevronLeft aria-hidden className="size-5" />
            </Link>
          ) : (
            <span aria-hidden className="size-11" />
          )}
        </div>
      )}

      {compare ? (
        <div className="flex flex-col gap-1">
          <nav aria-label="المقارنة" className="flex rounded-xl bg-muted p-1 sm:self-start">
            {COMPARE_MODES.map((m) => (
              <Link
                scroll={!keepScroll}
                key={m}
                href={periodHref(path, { ...period, compareMode: m }, keep)}
                aria-current={period.compareMode === m ? "true" : undefined}
                className={cn(
                  "flex min-h-10 flex-1 items-center justify-center rounded-lg px-3 text-center text-sm font-semibold",
                  period.compareMode === m ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {COMPARE_LABELS[m]}
              </Link>
            ))}
          </nav>
          {vs ? <p className="text-xs text-muted-foreground">{vs}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
