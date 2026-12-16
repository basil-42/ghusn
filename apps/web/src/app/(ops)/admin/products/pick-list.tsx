"use client";

import { Check, CheckSquare, Eye, EyeOff, Pencil, Printer, X } from "lucide-react";
import Link from "next/link";
import { createContext, use, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { approvePricesAction } from "../pricing/actions";
import { bulkWebVisibilityAction } from "./actions";

/**
 * التحديد والإجراءات الجماعية في قائمة المنتجات (D-209): زر «تحديد» يحوّل البطاقات إلى مربعات كبيرة
 * للمس، وشريط بالإجراءات الآمنة: ملصقات الباركود، والإخفاء/الإظهار في المتجر مع «تراجع» لعشر ثوانٍ.
 * وتعديل السعر من البطاقة نفسها لمن يملك اعتماد الأسعار (يُسجَّل في سجل الأسعار كالمعتاد).
 */

interface Pick {
  picking: boolean;
  selected: Set<string>;
  toggle: (id: string) => void;
  canPrice: boolean;
}

const PickContext = createContext<Pick | null>(null);

export function PickProvider({
  children,
  canHide,
  canPrice,
}: {
  children: ReactNode;
  canHide: boolean;
  canPrice: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const ids = [...selected];

  function visibility(visible: boolean) {
    start(async () => {
      const r = await bulkWebVisibilityAction(ids, visible);
      if (r.error) return void toast(r.error);
      setSelected(new Set());
      if (!r.changed.length) return void toast(visible ? "المحدد ظاهر أصلاً." : "المحدد مخفي أصلاً.");
      const n = r.changed.length;
      toast(visible ? `أُظهر ${n} منتج في المتجر` : `أُخفي ${n} منتج من المتجر`, {
        label: "تراجع",
        run: async () => {
          await bulkWebVisibilityAction(r.changed, !visible);
          toast("تم التراجع");
        },
      });
    });
  }

  return (
    <PickContext value={{ picking, selected, toggle, canPrice }}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={picking ? "default" : "outline"}
            onClick={() => {
              setPicking((v) => !v);
              setSelected(new Set());
            }}
          >
            {picking ? <Check aria-hidden /> : <CheckSquare aria-hidden />}
            {picking ? "تم" : "تحديد"}
          </Button>
          {picking ? (
            <span className="text-sm text-muted-foreground">
              {ids.length ? `${ids.length} محدد` : "اضغطي على المنتجات لتحديدها"}
            </span>
          ) : null}
        </div>
        {picking && ids.length ? (
          <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-sage/40 bg-sage/10 p-2 shadow-sm">
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/labels?products=${ids.join(",")}`}>
                <Printer aria-hidden /> طباعة ملصقات الباركود
              </Link>
            </Button>
            {canHide ? (
              <>
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => visibility(false)}>
                  <EyeOff aria-hidden /> إخفاء من المتجر
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => visibility(true)}>
                  <Eye aria-hidden /> إظهار في المتجر
                </Button>
              </>
            ) : null}
            <Button type="button" variant="ghost" size="sm" className="ms-auto" onClick={() => setSelected(new Set())}>
              <X aria-hidden /> إلغاء التحديد
            </Button>
          </div>
        ) : null}
        {children}
      </div>
    </PickContext>
  );
}

/** بطاقة منتج: رابط لصفحته عادةً، ومربع تحديد في وضع «تحديد». */
export function PickCard({
  id,
  href,
  name,
  className,
  children,
}: {
  id: string;
  href: string;
  name: string;
  className: string;
  children: ReactNode;
}) {
  const ctx = use(PickContext);
  if (ctx?.picking) {
    const on = ctx.selected.has(id);
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-label={name}
        onClick={() => ctx.toggle(id)}
        className={cn(className, "relative text-start", on && "border-forest bg-sage/10 ring-1 ring-forest")}
      >
        <span
          aria-hidden
          className={cn(
            "absolute end-3 bottom-3 z-10 grid size-7 place-items-center rounded-lg border-2",
            on ? "border-forest bg-forest text-ivory" : "border-muted-foreground bg-card",
          )}
        >
          {on ? <Check className="size-4" /> : null}
        </span>
        {children}
      </button>
    );
  }
  return (
    <div className={cn(className, "relative")}>
      {/* الرابط يغطي البطاقة، وزر تعديل السعر فوقه (لا أزرار داخل رابط) */}
      <Link href={href} aria-label={name} className="absolute inset-0 z-0 rounded-2xl" />
      <div className="pointer-events-none relative flex h-full flex-col gap-2 [&_[data-interactive]]:pointer-events-auto">
        {children}
      </div>
    </div>
  );
}

const sdg = (v: string) => Number(v).toLocaleString("en-US");

/** السعر في البطاقة، ويُعدَّل مكانه لمن يملك اعتماد الأسعار (منتج بمتغير واحد) — مع «تراجع». */
export function InlinePrice({ variantId, priceSdg }: { variantId: string | null; priceSdg: string | null }) {
  const ctx = use(PickContext);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(priceSdg ? sdg(priceSdg) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const label = priceSdg ? `${sdg(priceSdg)} ج.س` : null;
  const editable = !!ctx?.canPrice && !ctx.picking && !!variantId;

  if (!editing) {
    return (
      <span className="flex shrink-0 items-center gap-1">
        {label ? (
          <span className="font-bold whitespace-nowrap tabular-nums">{label}</span>
        ) : (
          <span className="text-sm text-muted-foreground">بلا سعر</span>
        )}
        {editable ? (
          <button
            type="button"
            data-interactive
            aria-label="تعديل السعر"
            onClick={() => {
              setEditing(true);
              setError(null);
            }}
            className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Pencil aria-hidden className="size-3.5" />
          </button>
        ) : null}
      </span>
    );
  }

  function save() {
    const clean = value.replace(/[^\d]/g, "");
    if (!clean || !variantId) return setError("اكتبي السعر بالجنيه.");
    start(async () => {
      const r = await approvePricesAction({}, [{ variantId, priceSdg: clean, note: "تعديل من قائمة المنتجات" }]);
      if (r.error) return setError(r.error);
      setEditing(false);
      const old = priceSdg;
      toast(
        `السعر ${sdg(clean)} ج.س — سُجّل في سجل الأسعار`,
        old
          ? {
              label: "تراجع",
              run: async () => {
                await approvePricesAction({}, [{ variantId, priceSdg: old, note: "تراجع عن تعديل من قائمة المنتجات" }]);
                toast("رجع السعر السابق");
              },
            }
          : undefined,
      );
    });
  }

  return (
    <span data-interactive className="flex shrink-0 flex-col items-end gap-1">
      <span className="flex items-center gap-1">
        <input
          autoFocus
          value={value}
          inputMode="numeric"
          dir="ltr"
          aria-label="السعر الجديد بالجنيه"
          onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ","))}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          className="h-9 w-28 rounded-lg border-2 border-forest bg-card px-2 text-left font-bold tabular-nums"
        />
        <button
          type="button"
          onClick={save}
          disabled={pending}
          aria-label="حفظ السعر"
          className="grid size-9 place-items-center rounded-lg bg-forest text-ivory"
        >
          <Check aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          aria-label="إلغاء"
          className="grid size-9 place-items-center rounded-lg border border-border"
        >
          <X aria-hidden className="size-4" />
        </button>
      </span>
      {error ? <span className="max-w-56 text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
