"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { track } from "@/components/store/analytics";
import { clearCart } from "@/components/store/cart-store";
import { CopyButton } from "@/components/store/copy-button";
import { Price } from "@/components/store/price";
import { useRouter } from "@/i18n/navigation";
import { clearDraft } from "../../checkout/draft";
import { PaymentProofForm } from "./payment-proof-form";

/** الحجز المؤقت المحفوظ في المتصفح — لشريط «لديك طلب لم يكتمل» (D-187). */
export const HOLD_KEY = "ghusn.hold";
export interface StoredHold {
  token: string;
  number: string;
  totalSdg: string;
  holdUntil: string;
}

export function saveHold(h: StoredHold) {
  try {
    localStorage.setItem(HOLD_KEY, JSON.stringify(h));
  } catch {
    /* التخزين غير متاح — الرابط يكفي */
  }
}
export function clearHold() {
  try {
    localStorage.removeItem(HOLD_KEY);
  } catch {
    /* لا شيء */
  }
}

function useRemaining(until: string) {
  const end = new Date(until).getTime();
  const [left, setLeft] = useState(() => end - Date.now());
  useEffect(() => {
    const t = setInterval(() => setLeft(end - Date.now()), 1000);
    return () => clearInterval(t);
  }, [end]);
  return Math.max(0, left);
}

/**
 * خطوة الدفع (D-187): رقم الحساب والمبلغ والمرجع بأزرار نسخ، وعدّاد الحجز، وإرفاق الإشعار ثم «تأكيد الطلب».
 * تُستخدم في إتمام الطلب بعد «متابعة للدفع»، وفي رابط الطلب لمن عاد يُكمل.
 */
export function PayStep({
  hold,
  account,
  onExpired,
}: {
  hold: StoredHold;
  account: { name: string | null; number: string; note: string | null } | null;
  onExpired?: () => void;
}) {
  const t = useTranslations("pay");
  const locale = useLocale();
  const router = useRouter();
  const left = useRemaining(hold.holdUntil);
  const done = useCallback(() => {
    track("order_placed", { payment: "BANKAK" });
    clearHold();
    clearCart();
    clearDraft();
    router.push(`/o/${hold.token}?new=1`);
  }, [hold.token, router]);

  if (left <= 0) {
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-5">
        <h2 className="text-lg font-bold">{t("expiredTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("expiredText")}</p>
        {onExpired ? (
          <button
            type="button"
            onClick={() => {
              clearHold();
              onExpired();
            }}
            className="min-h-12 rounded-xl bg-primary font-semibold text-primary-foreground"
          >
            {t("restart")}
          </button>
        ) : null}
      </section>
    );
  }
  const mm = Math.floor(left / 60_000);
  const ss = Math.floor((left % 60_000) / 1000);

  return (
    <section className="flex flex-col gap-4 rounded-2xl border-2 border-gold bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-bold">{t("title")}</h2>
        <span className="text-sm font-bold text-warning tabular-nums" aria-live="off">
          {t("held")} <bdi dir="ltr">{`${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`}</bdi>
        </span>
      </div>
      <ol className="flex flex-col gap-3 text-sm">
        <li className="flex flex-col gap-1.5">
          <span>
            <b>1.</b> {t("step1")}
          </span>
          {account ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2">
              <span className="min-w-0 text-muted-foreground">{account.name}</span>
              <span className="flex items-center gap-2">
                <bdi dir="ltr" className="font-bold tabular-nums select-all">
                  {account.number}
                </bdi>
                <CopyButton value={account.number} label={t("account")} />
              </span>
            </div>
          ) : null}
        </li>
        <li className="flex flex-col gap-1.5">
          <span>
            <b>2.</b> {t("step2")}
          </span>
          <div className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2">
            <span className="text-muted-foreground">{t("amount")}</span>
            <span className="flex items-center gap-2">
              <Price value={hold.totalSdg} locale={locale} className="font-bold" />
              <CopyButton value={hold.totalSdg} label={t("amount")} />
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2">
            <span className="text-muted-foreground">{t("reference")}</span>
            <span className="flex items-center gap-2">
              <bdi dir="ltr" className="font-bold tabular-nums select-all">
                {hold.number}
              </bdi>
              <CopyButton value={hold.number} label={t("reference")} />
            </span>
          </div>
          {account?.note ? <span className="text-xs text-muted-foreground">{account.note}</span> : null}
        </li>
        <li className="flex flex-col gap-1.5">
          <span>
            <b>3.</b> {t("step3")}
          </span>
          <PaymentProofForm token={hold.token} confirm onDone={done} />
        </li>
      </ol>
    </section>
  );
}
