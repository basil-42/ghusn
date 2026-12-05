"use client";

import { useState, useTransition } from "react";
import { ImageInput } from "@/components/image-input";
import { convertHoldAction, type ConvertState } from "./actions";

/**
 * «تحويل إلى طلب» لمحاولة غير مكتملة (D-187): صورة الإشعار من رسالة العميل (بلا رقم العملية — D-188).
 * إرسال يدوي بدل `action` كي تبقى الصورة المختارة بعد تنبيه النقص أو أي خطأ.
 */
export function ConvertHoldForm({ id, expired }: { id: string; expired: boolean }) {
  const [state, setState] = useState<ConvertState>({});
  const [pending, start] = useTransition();
  const [force, setForce] = useState(false);
  if (state.success)
    return <p className="rounded-xl bg-sage/15 p-3 text-sm font-semibold text-forest">{state.success}</p>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        start(async () => {
          try {
            setState(await convertHoldAction(state, form));
          } catch {
            setState({ error: "تعذّر الاتصال — أعيدي المحاولة." });
          }
        });
      }}
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
    >
      <input type="hidden" name="id" value={id} />
      {force ? <input type="hidden" name="force" value="1" /> : null}
      <p className="text-sm text-muted-foreground">
        {expired
          ? "انتهى الحجز وعادت الأصناف للبيع — سنفحص المتاح قبل التحويل."
          : "الحجز ما زال سارياً — العميل قد يُكمل بنفسه."}{" "}
        حوّليها إلى طلب فقط إن أرسل العميل الإشعار على واتساب.
      </p>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        صورة الإشعار
        <ImageInput
          name="image"
          required
          accept="image/jpeg,image/png,image/webp"
          tooLargeMessage="الصورة أكبر من المسموح."
          preparingMessage="جارٍ تجهيز الصورة…"
          className="text-sm file:me-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-muted file:px-4 file:font-semibold"
        />
      </label>
      {state.short?.length ? (
        <div role="alert" className="flex flex-col gap-2 rounded-xl bg-gold/10 p-3 text-sm text-warning">
          <b>نقص بعد انتهاء الحجز:</b>
          <span>{state.short.join("، ")}</span>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="size-5" />
            أعرف — حوّليه إلى طلب على أي حال (سأتواصل مع العميل)
          </label>
        </div>
      ) : null}
      {state.error ? (
        <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending || (!!state.short?.length && !force)}
        className="min-h-11 rounded-xl bg-primary font-semibold text-primary-foreground disabled:opacity-50"
      >
        {pending ? "جارٍ التحويل…" : "تحويل إلى طلب"}
      </button>
    </form>
  );
}
