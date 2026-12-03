"use client";

import type { OptionValueKind } from "@ghusn/core";
import { ChevronDown, ChevronUp, Pencil, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { ShadeDot, ShadePicker } from "@/components/admin/shade-picker";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import type { OptionValueView } from "@/lib/options";
import { createOptionValueAction, moveOptionValueAction, updateOptionValueAction } from "./actions";

type Row = OptionValueView & { products: number };

const productsLabel = (n: number) =>
  n === 0 ? "غير مستخدم" : n === 1 ? "منتج واحد" : n === 2 ? "منتجان" : n <= 10 ? `${n} منتجات` : `${n} منتجاً`;

export function OptionsManager({
  kind,
  kindLabel,
  values,
}: {
  kind: OptionValueKind;
  kindLabel: string;
  values: Row[];
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, startTransition] = useTransition();

  const move = (id: string, dir: -1 | 1) => startTransition(() => moveOptionValueAction(id, dir));

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {kind === "COLOR"
            ? "الترتيب يحدد ظهور الألوان في صفحة المنتج. الدرجة تظهر دائرة بجانب الاسم في المتجر."
            : "الترتيب يحدد ظهورها في صفحة المنتج (S ثم M ثم L)."}
        </p>
        {!adding ? (
          <Button type="button" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> إضافة {kindLabel === "اللون" ? "لون" : kindLabel === "المقاس" ? "مقاس" : "حجم"}
          </Button>
        ) : null}
      </div>

      {adding ? (
        <ValueForm
          kind={kind}
          title={`${kindLabel}: قيمة جديدة`}
          submitLabel="إضافة"
          onCancel={() => setAdding(false)}
          onSubmit={async (data) => {
            const r = await createOptionValueAction({ kind, ...data });
            if (r.ok) {
              setAdding(false);
              toast(`أُضيف «${data.nameAr}».`);
            }
            return r.ok ? null : r.error;
          }}
        />
      ) : null}

      {values.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">
          لا قيم بعد. أضيفيها هنا أو من نموذج المنتج مباشرة.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {values.map((v, i) =>
            editing === v.id ? (
              <li key={v.id} className="py-3">
                <ValueForm
                  kind={kind}
                  title={`تعديل «${v.nameAr}»`}
                  submitLabel="حفظ"
                  initial={v}
                  note={
                    v.products
                      ? `التعديل يظهر فوراً في ${productsLabel(v.products)} ${v.products === 1 ? "يستخدمه" : "تستخدمه"}.`
                      : undefined
                  }
                  onCancel={() => setEditing(null)}
                  onSubmit={async (data) => {
                    const r = await updateOptionValueAction(v.id, data);
                    if (r.ok) {
                      setEditing(null);
                      toast("حُفظ.");
                    }
                    return r.ok ? null : r.error;
                  }}
                />
              </li>
            ) : (
              <li key={v.id} className={`flex items-center gap-3 py-2.5 ${v.isActive ? "" : "opacity-55"}`}>
                <div className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => move(v.id, -1)}
                    disabled={pending || i === 0}
                    aria-label={`تقديم «${v.nameAr}»`}
                    className="flex h-6 w-9 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-30"
                  >
                    <ChevronUp aria-hidden className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(v.id, 1)}
                    disabled={pending || i === values.length - 1}
                    aria-label={`تأخير «${v.nameAr}»`}
                    className="flex h-6 w-9 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-30"
                  >
                    <ChevronDown aria-hidden className="size-4" />
                  </button>
                </div>
                {kind === "COLOR" ? <ShadeDot hex={v.hex} /> : null}
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">{v.nameAr}</span>
                  {v.nameEn ? (
                    <span dir="ltr" className="text-end text-sm text-muted-foreground sm:text-start">
                      {v.nameEn}
                    </span>
                  ) : (
                    <span className="text-sm font-semibold text-gold">بلا إنجليزي</span>
                  )}
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {v.isActive ? productsLabel(v.products) : "موقوف"}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditing(v.id)}
                  aria-label={`تعديل «${v.nameAr}»`}
                >
                  <Pencil aria-hidden />
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}

export interface ValueFormData {
  nameAr: string;
  nameEn: string | null;
  hex: string | null;
  isActive: boolean;
}

/** نموذج القيمة: الاسمان والدرجة (للألوان)، والإيقاف عند التعديل. يعيد رسالة الخطأ أو null. */
export function ValueForm({
  kind,
  title,
  submitLabel,
  initial,
  isNew = false,
  note,
  onCancel,
  onSubmit,
}: {
  kind: OptionValueKind;
  title: string;
  submitLabel: string;
  initial?: Partial<ValueFormData> & { isActive?: boolean };
  /** قيمة جديدة باسم مقترح (من نموذج المنتج) — بلا خيار الإيقاف */
  isNew?: boolean;
  note?: string;
  onCancel: () => void;
  onSubmit: (data: ValueFormData) => Promise<string | null>;
}) {
  const [nameAr, setNameAr] = useState(initial?.nameAr ?? "");
  const [nameEn, setNameEn] = useState(initial?.nameEn ?? "");
  const [hex, setHex] = useState<string | null>(initial?.hex ?? null);
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const editing = initial?.nameAr !== undefined && !isNew;

  const submit = () => {
    if (!nameAr.trim() || pending) return;
    startTransition(async () => {
      setError(await onSubmit({ nameAr, nameEn: nameEn.trim() || null, hex: kind === "COLOR" ? hex : null, isActive }));
    });
  };
  // ليس <form>: يظهر أيضاً داخل نموذج المنتج (لا نماذج متداخلة)؛ Enter في الخانات يحفظ هذه القيمة فقط
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div role="group" aria-label={title} className="flex flex-col gap-3 rounded-xl bg-muted/40 p-3">
      <p className="font-semibold">{title}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">بالعربي</span>
          <Input
            value={nameAr}
            onChange={(e) => setNameAr(e.target.value)}
            onKeyDown={onEnter}
            required
            maxLength={40}
            autoFocus={!isNew}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">
            بالإنجليزي <span className="font-normal text-muted-foreground">(للمتجر الإنجليزي)</span>
          </span>
          <Input
            value={nameEn}
            onChange={(e) => setNameEn(e.target.value)}
            onKeyDown={onEnter}
            dir="ltr"
            maxLength={40}
            autoFocus={isNew}
            placeholder={editing ? "" : "يُقترح تلقائياً للكلمات الشائعة"}
          />
        </label>
      </div>
      {kind === "COLOR" ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">
            الدرجة <span className="font-normal text-muted-foreground">(اختيارية)</span>
          </span>
          <ShadePicker value={hex} onChange={setHex} />
        </div>
      ) : null}
      {editing ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!isActive}
            onChange={(e) => setIsActive(!e.target.checked)}
            className="size-4"
          />
          موقوف — لا يظهر عند اختيار الخيارات لمنتجات جديدة (المنتجات الحالية تبقى كما هي)
        </label>
      ) : null}
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      {error ? <Alert variant="destructive">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={submit} disabled={pending || !nameAr.trim()}>
          {pending ? "جارٍ الحفظ…" : submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          رجوع
        </Button>
      </div>
    </div>
  );
}
