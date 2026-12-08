"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/form-field";
import { verifyCode, type VerifyState } from "./actions";

export function VerifyForm() {
  const [state, action, pending] = useActionState<VerifyState, FormData>(verifyCode, {});
  const [mode, setMode] = useState<"totp" | "backup">("totp");

  if (state.expired) {
    return (
      <div className="flex flex-col gap-5">
        <Alert variant="destructive">{state.error}</Alert>
        <Button asChild>
          <Link href="/login">العودة لتسجيل الدخول</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="mode" value={mode} />
      <p className="text-sm text-muted-foreground">
        {mode === "totp"
          ? "افتحي تطبيق المصادقة (Google Authenticator أو غيره) واكتبي الرمز الظاهر لـ «Ghusn»."
          : "اكتبي أحد رموز الاسترداد التي حفظتِها عند التفعيل. كل رمز يُستخدم مرة واحدة."}
      </p>
      {state.error ? <Alert variant="destructive">{state.error}</Alert> : null}
      {mode === "totp" ? (
        <Field
          key="totp"
          label="رمز التحقق"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9٠-٩ ]*"
          maxLength={7}
          placeholder="123456"
          dir="ltr"
          className="text-center text-2xl tracking-[0.4em] tabular-nums"
          autoFocus
          required
        />
      ) : (
        <Field
          key="backup"
          label="رمز الاسترداد"
          name="code"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={14}
          placeholder="abcde-12345"
          dir="ltr"
          className="text-center text-lg tracking-widest"
          autoFocus
          required
        />
      )}
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" name="trust" defaultChecked className="size-5 accent-primary" />
        تذكّر هذا الجهاز 30 يوماً
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "جارٍ التحقق…" : "تحقق ودخول"}
      </Button>
      <button
        type="button"
        onClick={() => setMode(mode === "totp" ? "backup" : "totp")}
        className="min-h-11 text-sm font-semibold text-sage underline-offset-4 hover:underline"
      >
        {mode === "totp" ? "لا أستطيع الوصول لجوالي — استخدام رمز استرداد" : "الرجوع لرمز التطبيق"}
      </button>
      <Link href="/login" className="text-center text-xs text-muted-foreground hover:underline">
        الدخول بحساب آخر
      </Link>
    </form>
  );
}
