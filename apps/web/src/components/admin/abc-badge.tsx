import type { AbcClass } from "@ghusn/core";
import { cn } from "@/lib/utils";

/** تصنيف ABC (D-182) حسب مجمل الربح: ماذا يعني لصاحبة المحل. */
export const ABC_NOTES: Record<AbcClass, string> = {
  A: "من الأصناف التي تجلب 80% من الربح — لا تدعيه ينفد.",
  B: "ربح متوسط — تابعيه.",
  C: "ربحه قليل — راجعيه قبل إعادة الطلب.",
};

export function AbcBadge({ cls, className }: { cls: AbcClass; className?: string }) {
  return (
    <span
      className={cn(
        "inline-grid size-6 shrink-0 place-items-center rounded-md text-xs font-bold",
        cls === "A" && "bg-forest text-ivory",
        cls === "B" && "bg-gold text-white",
        cls === "C" && "bg-sand text-forest",
        className,
      )}
    >
      {cls}
    </span>
  );
}
