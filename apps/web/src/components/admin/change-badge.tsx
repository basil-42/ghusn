import { compareChange } from "@ghusn/core";
import { cn } from "@/lib/utils";

/** 12% / 4.5% / أكثر من 999% */
function pct(r: { mul(n: number): { toFixed(d: number): string; gte(n: number): boolean } }): string {
  const v = r.mul(100);
  if (v.gte(1000)) return "999%+";
  return `${v.toFixed(v.gte(10) ? 0 : 1)}%`;
}

/**
 * شارة التغيّر عن فترة المقارنة (D-182): أخضر للتحسّن وأحمر للتراجع — في المصاريف والمرتجعات
 * (lowerIsBetter) تُعكس. بلا قيمة سابقة موجبة لا تظهر (لا نسبة من صفر).
 */
export function ChangeBadge({
  current,
  previous,
  lowerIsBetter = false,
  title,
  className,
}: {
  current: string;
  previous: string | null | undefined;
  lowerIsBetter?: boolean;
  /** القيمة السابقة كنص للتلميح والطباعة */
  title?: string;
  className?: string;
}) {
  const c = compareChange(current, previous, lowerIsBetter);
  if (!c) return null;
  const arrow = c.tone === "flat" ? "" : c.ratio.gt(0) ? "↑ " : "↓ ";
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center rounded-full px-2 text-xs font-bold whitespace-nowrap tabular-nums",
        c.tone === "good" && "bg-sage/15 text-sage",
        c.tone === "bad" && "bg-danger/10 text-danger",
        c.tone === "flat" && "bg-muted text-muted-foreground",
        className,
      )}
    >
      <bdi dir="ltr">
        {arrow}
        {c.tone === "flat" ? "≈ 0%" : pct(c.ratio.abs())}
      </bdi>
    </span>
  );
}
