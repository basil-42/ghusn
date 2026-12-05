"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { submitProofAction, type ProofResult } from "../../store-actions";
import { ImageInput } from "@/components/image-input";

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * رفع إشعار بنكك (D-90): الصورة وحدها (D-188). الخادم يتحقق من المهلة والحالة.
 * إرسال يدوي بدل `action`: نموذج React 19 يُفرَّغ بعد الإرسال، فتضيع الصورة المختارة عند أي خطأ.
 */
export function PaymentProofForm({
  token,
  confirm = false,
  onDone,
}: {
  token: string;
  /** خطوة الدفع في إتمام الطلب (D-187): الزر «تأكيد الطلب»، وبعد النجاح onDone بدل التحديث */
  confirm?: boolean;
  onDone?: () => void;
}) {
  const t = useTranslations("order");
  const te = useTranslations("errors");
  const router = useRouter();
  const [state, setState] = useState<ProofResult | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!state?.ok) return;
    if (onDone) onDone();
    else router.refresh();
  }, [state, router, onDone]);

  const error = state && !state.ok ? (te.has(state.code) ? state.code : "INVALID") : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const file = form.get("image");
        if (file instanceof File && file.size > MAX_BYTES) {
          window.alert(te("IMAGE_TOO_LARGE"));
          return;
        }
        start(async () => {
          try {
            setState(await submitProofAction(null, form));
          } catch {
            setState({ ok: false, code: "NETWORK" });
          }
        });
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="token" value={token} />
      <label className="flex flex-col gap-1">
        <span className="font-semibold">{t("proofImage")}</span>
        <ImageInput
          name="image"
          tooLargeMessage={te("IMAGE_TOO_LARGE")}
          preparingMessage={t("preparingImage")}
          required
          accept="image/jpeg,image/png,image/webp"
          className="text-sm file:me-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-muted file:px-4 file:font-semibold"
        />
      </label>
      {error ? (
        <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">
          {te(error as "INVALID")}
        </p>
      ) : null}
      {state?.ok ? <p className="font-semibold text-primary">{t("proofSent")}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="flex min-h-12 items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground disabled:opacity-50"
      >
        {pending ? t("sending") : confirm ? t("confirmOrder") : t("sendProof")}
      </button>
    </form>
  );
}
