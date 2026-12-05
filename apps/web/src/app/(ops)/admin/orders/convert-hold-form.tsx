"use client";

import { useActionState, useState } from "react";
import { ImageInput } from "@/components/image-input";
import { convertHoldAction, type ConvertState } from "./actions";

/** «تحويل إلى طلب» لمحاولة غير مكتملة (D-187): صورة الإشعار ورقم العملية من رسالة العميل. */
export function ConvertHoldForm({ id, expired }: { id: string; expired: boolean }) {
  const [state, action, pending] = useActionState<ConvertState, FormData>(convertHoldAction, {});
  const [force, setForce] = useState(false);
  if (state.success)
    return <p className="rounded-xl bg-sage/15 p-3 text-sm font-semibold text-forest">{state.success}</p>;
  return (
    <form action={action} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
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
      <label className="flex flex-col gap-1 text-sm font-semibold">
        رقم العملية
        <input
          name="reference"
          required
          minLength={3}
          maxLength={60}
          dir="ltr"
          className="min-h-11 rounded-xl border border-input bg-card px-3"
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
