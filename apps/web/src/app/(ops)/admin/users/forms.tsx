"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/form-field";
import { createUser, resetPassword, type ActionState } from "./actions";

type RoleOption = { value: string; label: string; description: string };

/** إضافة مستخدم: الدور يُختار من الأدوار التي أنشأها المالك مع وصف كل دور (D-194). */
export function CreateUserForm({ roles }: { roles: RoleOption[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createUser, {});
  // الافتراضي: أول دور مخصّص (أقل صلاحيات من المالك)، وإن لم يوجد فالمالك
  const initial = roles.find((r) => r.value !== "OWNER")?.value ?? "OWNER";

  return (
    <form action={action} className="grid grid-cols-1 gap-4 sm:grid-cols-2" key={state.success}>
      {state.error ? (
        <div className="sm:col-span-2">
          <Alert variant="destructive">{state.error}</Alert>
        </div>
      ) : null}
      {state.success ? (
        <div className="sm:col-span-2">
          <Alert variant="success">{state.success}</Alert>
        </div>
      ) : null}
      <Field label="الاسم" name="name" required />
      <Field label="رقم الهاتف" name="phone" type="tel" inputMode="tel" dir="ltr" placeholder="0912345678" required />
      <fieldset className="flex flex-col gap-2 sm:col-span-2">
        <legend className="mb-1 text-sm font-semibold">الدور</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {roles.map((r) => (
            <label
              key={r.value}
              className="flex min-h-11 cursor-pointer flex-col rounded-xl border border-line bg-white px-3 py-2 has-checked:border-forest has-checked:shadow-[inset_0_0_0_1px_var(--color-forest)] has-focus-visible:outline-2 has-focus-visible:outline-sage"
            >
              <span className="flex items-center gap-2 font-semibold">
                <input
                  type="radio"
                  name="role"
                  value={r.value}
                  defaultChecked={r.value === initial}
                  className="size-4 accent-primary"
                />
                {r.label}
              </span>
              {r.description ? <span className="text-xs text-muted-foreground">{r.description}</span> : null}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="كلمة السر (8 أحرف على الأقل)" name="password" type="text" dir="ltr" minLength={8} required />
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "جارٍ الإضافة…" : "إضافة مستخدم"}
        </Button>
      </div>
    </form>
  );
}

export function ResetPasswordForm({ userId }: { userId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(resetPassword, {});

  return (
    <form action={action} className="flex min-w-0 flex-col gap-2">
      <input type="hidden" name="userId" value={userId} />
      <div className="flex gap-2">
        <input
          name="password"
          type="text"
          dir="ltr"
          minLength={8}
          required
          placeholder="كلمة سر جديدة"
          aria-label="كلمة سر جديدة"
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-white px-3"
        />
        <Button type="submit" variant="outline" disabled={pending}>
          حفظ
        </Button>
      </div>
      {state.error ? <span className="text-sm text-danger">{state.error}</span> : null}
      {state.success ? <span className="text-sm text-sage">{state.success}</span> : null}
    </form>
  );
}
