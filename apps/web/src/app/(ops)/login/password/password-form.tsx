"use client";

import { useActionState, useEffect, useRef } from "react";
import { Field } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { changeOwnPassword, type PasswordState } from "./actions";

/** تغيير كلمة السر (D-200) — الإجباري عند أول دخول، ومن صفحة «الأمان». */
export function PasswordForm({ forced = false }: { forced?: boolean }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changeOwnPassword, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.success) form.current?.reset();
  }, [state.success]);

  return (
    <form ref={form} action={action} className="flex flex-col gap-4">
      {forced ? <input type="hidden" name="forced" value="1" /> : null}
      {state.error ? <Alert variant="destructive">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}
      <Field
        label={forced ? "كلمة السر الحالية (من المالك)" : "كلمة السر الحالية"}
        name="current"
        type="password"
        autoComplete="current-password"
        dir="ltr"
        required
      />
      <Field
        label="كلمة السر الجديدة"
        name="next"
        type="password"
        autoComplete="new-password"
        minLength={8}
        dir="ltr"
        required
      />
      <Field
        label="أعيدي كتابتها"
        name="confirm"
        type="password"
        autoComplete="new-password"
        minLength={8}
        dir="ltr"
        required
      />
      <Button type="submit" disabled={pending} className={forced ? "" : "self-start"}>
        {pending ? "جارٍ الحفظ…" : forced ? "حفظ والدخول" : "تغيير كلمة السر"}
      </Button>
    </form>
  );
}
