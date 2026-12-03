"use client";

import { optionKey, type OptionValueKind } from "@ghusn/core";
import { X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ShadeDot } from "@/components/admin/shade-picker";
import { Input } from "@/components/ui/input";
import type { OptionValueView } from "@/lib/options";
import { createOptionValueAction } from "../options/actions";
import { ValueForm } from "../options/manager";

const NOUN: Record<OptionValueKind, string> = { COLOR: "لون", SIZE: "مقاس", VOLUME: "حجم" };

/**
 * اختيار قيمة خيار من القائمة (D-177): يُكتب جزء من الاسم فتظهر القيم المطابقة (بأي إملاء) بدرجتها
 * وترجمتها، و«+ إضافة كـ… جديد» يضيف قيمة دون مغادرة المنتج.
 */
export function OptionPicker({
  kind,
  label,
  values,
  valueId,
  onChange,
  onCreated,
}: {
  kind: OptionValueKind;
  label: string;
  values: OptionValueView[];
  valueId: string | null | undefined;
  onChange: (value: OptionValueView | null) => void;
  onCreated: (value: OptionValueView) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const selected = values.find((v) => v.id === valueId) ?? null;

  const key = optionKey(query);
  const matches = values
    .filter((v) => v.isActive && (!key || optionKey(v.nameAr).includes(key) || v.nameEn?.toLowerCase().includes(key)))
    .slice(0, 8);
  const exact = values.some((v) => optionKey(v.nameAr) === key);

  if (adding !== null) {
    return (
      <div className="sm:col-span-4">
        <ValueForm
          kind={kind}
          title={`${NOUN[kind]} جديد`}
          submitLabel="إضافة واختيار"
          initial={{ nameAr: adding }}
          isNew
          onCancel={() => setAdding(null)}
          onSubmit={async (data) => {
            const r = await createOptionValueAction({ kind, nameAr: data.nameAr, nameEn: data.nameEn, hex: data.hex });
            if (!r.ok) return r.error;
            if (r.value) {
              onCreated(r.value);
              onChange(r.value);
            }
            setAdding(null);
            setQuery("");
            return null;
          }}
        />
      </div>
    );
  }

  return (
    <div className="relative flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {selected && !open ? (
        <div className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3">
          {kind === "COLOR" ? <ShadeDot hex={selected.hex} className="size-4" /> : null}
          <button
            type="button"
            id={id}
            onClick={() => {
              setOpen(true);
              requestAnimationFrame(() => input.current?.focus());
            }}
            className="min-w-0 flex-1 truncate text-start"
          >
            {selected.nameAr}
            {selected.nameEn && selected.nameEn !== selected.nameAr ? (
              <span dir="ltr" className="ms-2 text-xs text-muted-foreground">
                {selected.nameEn}
              </span>
            ) : null}
            {!selected.isActive ? <span className="ms-2 text-xs text-muted-foreground">(موقوف)</span> : null}
          </button>
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={`إزالة ${label}`}
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      ) : (
        <Input
          ref={input}
          id={id}
          value={query}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          autoComplete="off"
          placeholder={selected ? selected.nameAr : "اختاري…"}
          onFocus={() => setOpen(true)}
          // التأخير يترك للضغط على خيار أن يتم قبل الإغلاق
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const first = matches[0];
              if (first) {
                onChange(first);
                setQuery("");
                setOpen(false);
              } else if (query.trim()) setAdding(query.trim());
            }
            if (e.key === "Escape") setOpen(false);
          }}
        />
      )}
      {open ? (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-xl border border-border bg-card shadow-lg"
        >
          {matches.map((v) => (
            <li key={v.id} role="option" aria-selected={v.id === valueId}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(v);
                  setQuery("");
                  setOpen(false);
                }}
                className="flex min-h-11 w-full items-center gap-2 px-3 text-start hover:bg-muted"
              >
                {kind === "COLOR" ? <ShadeDot hex={v.hex} className="size-4" /> : null}
                <span className="flex-1">{v.nameAr}</span>
                {v.nameEn && v.nameEn !== v.nameAr ? (
                  <span dir="ltr" className="text-xs text-muted-foreground">
                    {v.nameEn}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
          {query.trim() && !exact ? (
            <li>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpen(false);
                  setAdding(query.trim());
                }}
                className="flex min-h-11 w-full items-center px-3 text-start font-semibold text-forest hover:bg-muted"
              >
                + إضافة «{query.trim()}» ك{NOUN[kind]} جديد
              </button>
            </li>
          ) : null}
          {!query.trim() && matches.length === 0 ? (
            <li className="px-3 py-3 text-sm text-muted-foreground">اكتبي الاسم لإضافته.</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
