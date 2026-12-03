"use client";

import { Button } from "@/components/ui/button";

/** ألوان شائعة في المحل (مستحضرات، ملابس، إكسسوارات) — «لون آخر» يفتح منتقي الجهاز. */
const SHADES = [
  "#1E1E1E",
  "#FFFFFF",
  "#8A8A8A",
  "#C9A08A",
  "#E8C9B0",
  "#7A4A3A",
  "#5B2A3C",
  "#8C3B5E",
  "#B23A48",
  "#D9828F",
  "#F0B6C0",
  "#E0705A",
  "#D4A017",
  "#B08D57",
  "#2F5D50",
  "#2E4A7D",
];

/** درجة اللون للمتجر (D-176/D-177): دائرة بجانب اسم اللون ونقاط على البطاقة. */
export function ShadePicker({ value, onChange }: { value: string | null; onChange: (hex: string | null) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-8 gap-2 sm:flex sm:flex-wrap">
        {SHADES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={c}
            aria-pressed={value === c}
            className={`aspect-square min-h-9 rounded-full border border-black/15 sm:size-9 ${
              value === c ? "ring-2 ring-forest ring-offset-2 ring-offset-card" : ""
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex min-h-11 items-center gap-2 font-semibold">
          لون آخر
          <input
            type="color"
            value={value ?? "#B23A48"}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="h-9 w-12 cursor-pointer rounded border border-border bg-card"
          />
        </label>
        {value ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            بلا درجة
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** دائرة الدرجة (أو دائرة منقّطة إن لم تُحدَّد). */
export function ShadeDot({ hex, className = "size-5" }: { hex: string | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block shrink-0 rounded-full ${className} ${
        hex ? "border border-black/15" : "border-2 border-dashed border-muted-foreground/40"
      }`}
      style={hex ? { backgroundColor: hex } : undefined}
    />
  );
}
