"use client";

import { useActionToast, withToast } from "@/components/ui/toast";
import { startTransition, useActionState, useRef, useState } from "react";
import { OVER_BALANCE, exceedsAvailable } from "@/lib/wallet-hint";
import type { WalletPick } from "@/lib/wallets";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { createExpenseAction, voidExpenseAction, type FormState } from "./actions";
import { ImageInput } from "@/components/image-input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Plus, ReceiptText } from "lucide-react";
import { FormSheet } from "@/components/admin/form-sheet";

type Option = { value: string; label: string };
const field = "flex min-w-0 flex-col gap-1";

/** المبلغ بفاصل الآلاف أثناء الكتابة (الخادم يحذف الفواصل). */
function groupThousands(raw: string): string {
  const clean = raw.replace(/[^\d.]/g, "");
  const [int = "", ...rest] = clean.split(".");
  const grouped = int.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return rest.length ? `${grouped}.${rest.join("").slice(0, 2)}` : grouped;
}

/**
 * تسجيل مصروف (D-207). الموظفة: أقسامها فقط، من درج الوردية، بتاريخ اليوم (D-83).
 * آخر الأقسام المستخدمة أزرار سريعة، والخزنة مختارة افتراضياً، وصورة الفاتورة تفتح الكاميرا على الجوال.
 * «حفظ وإضافة آخر» يفرّغ النموذج ويبقيه مفتوحاً.
 */
export function ExpenseForm({
  categories,
  recent,
  wallets,
  defaultWalletId,
  full,
  today,
  limitSdg,
  onDone,
}: {
  categories: Option[];
  /** معرّفات آخر الأقسام المستخدمة */
  recent: string[];
  wallets: WalletPick[];
  defaultWalletId: string;
  full: boolean;
  today: string;
  limitSdg: number;
  onDone?: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const again = useRef(false);
  const [categoryId, setCategoryId] = useState("");
  const [walletId, setWalletId] = useState(defaultWalletId);
  const [amount, setAmount] = useState("");
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, data) => {
    const result = await createExpenseAction(prev, data);
    if (result.success) {
      formRef.current?.reset();
      setCategoryId("");
      setWalletId(defaultWalletId);
      setAmount("");
      if (!again.current) onDone?.();
    }
    return result;
  }, {});
  useActionToast(state);
  const exceeds =
    full && exceedsAvailable(amount.replace(/,/g, ""), wallets.find((w) => w.value === walletId)?.available);
  const quick = recent.map((id) => categories.find((c) => c.value === id)).filter((c): c is Option => !!c);
  const currency = full ? wallets.find((w) => w.value === walletId)?.currency : "SDG";
  return (
    <form ref={formRef} action={action} className="flex flex-col gap-4">
      {state.error ? <Alert variant="destructive">{state.error}</Alert> : null}

      <div className={field}>
        <span className="font-semibold">القسم</span>
        {quick.length ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="أقسام مستخدمة مؤخراً">
            {quick.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setCategoryId(c.value)}
                aria-pressed={categoryId === c.value}
                className={`min-h-10 rounded-full border px-4 text-sm font-semibold ${
                  categoryId === c.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card hover:border-primary"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        ) : null}
        <NativeSelect
          name="categoryId"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          required
          aria-label="القسم"
        >
          <option value="" disabled>
            {quick.length ? "أو اختاري من كل الأقسام" : "اختاري القسم"}
          </option>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
      </div>

      <label className={field}>
        <span className="font-semibold">المبلغ{currency ? ` (${currency})` : ""}</span>
        <Input
          name="amount"
          inputMode="decimal"
          dir="ltr"
          required
          value={amount}
          onChange={(e) => setAmount(groupThousands(e.target.value))}
          aria-invalid={exceeds || undefined}
          className="text-xl font-bold tabular-nums"
        />
        {exceeds ? <span className="text-xs font-semibold text-destructive">{OVER_BALANCE}</span> : null}
        {!full ? (
          <span className="text-xs text-muted-foreground">
            من درج الوردية، حتى {limitSdg.toLocaleString("en-US")} ج.س للمصروف.
          </span>
        ) : null}
      </label>

      {full ? (
        <div className="grid grid-cols-2 gap-3">
          <label className={field}>
            <span className="font-semibold">دُفع من</span>
            <NativeSelect name="walletId" value={walletId} onChange={(e) => setWalletId(e.target.value)} required>
              <option value="" disabled>
                اختاري المحفظة
              </option>
              {wallets.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className={field}>
            <span className="font-semibold">التاريخ</span>
            <Input name="spentAt" type="date" defaultValue={today} max={today} dir="ltr" />
          </label>
        </div>
      ) : null}
      <label className={field}>
        <span className="font-semibold">ملاحظة</span>
        <Input name="note" maxLength={300} placeholder="مثال: إيجار ديسمبر، ترحيل طلب…" />
      </label>
      <label className={field}>
        <span className="font-semibold">صورة الفاتورة (اختيارية)</span>
        <ImageInput
          name="attachment"
          accept="image/*"
          capture="environment"
          className="min-h-11 rounded-xl border border-dashed border-sage bg-card p-2 text-sm"
        />
      </label>
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button type="submit" disabled={pending || exceeds} onClick={() => (again.current = false)}>
          {pending ? "جارٍ الحفظ…" : "حفظ"}
        </Button>
        <Button type="submit" variant="outline" disabled={pending || exceeds} onClick={() => (again.current = true)}>
          حفظ وإضافة آخر
        </Button>
      </div>
    </form>
  );
}

/** زر «مصروف جديد» يفتح النموذج في نافذة (D-207). */
export function ExpenseSheet({
  initialOpen = false,
  ...props
}: Omit<Parameters<typeof ExpenseForm>[0], "onDone"> & { initialOpen?: boolean }) {
  // «جديد ← مصروف» من أي صفحة يفتح النافذة مباشرة (?new=1)
  const [open, setOpen] = useState(initialOpen);
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        <Plus aria-hidden /> مصروف جديد
      </Button>
      <FormSheet open={open} onClose={() => setOpen(false)} title="مصروف جديد">
        <ExpenseForm {...props} onDone={() => setOpen(false)} />
      </FormSheet>
    </>
  );
}

// النموذج يختفي بعد الإلغاء، فالرسالة تُعرض فور وصولها
const voidExpense = withToast(voidExpenseAction);

/** زر «إلغاء» صغير في سطر المصروف؛ السبب يُكتب داخل نافذة التأكيد (D-207). */
export function VoidExpenseForm({
  id,
  number,
  category,
  amount,
  wallet,
}: {
  id: string;
  number: string;
  category: string;
  /** المبلغ منسّقاً بعملته. */
  amount: string;
  wallet: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(voidExpense, {});
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [sentFrom, setSentFrom] = useState<FormState | null>(null);
  const settled = sentFrom !== null && state !== sentFrom;
  const ok = reason.trim().length >= 3;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-destructive"
        onClick={() => {
          setSentFrom(null);
          setOpen(true);
        }}
      >
        إلغاء
      </Button>
      <ConfirmDialog
        open={open && !(settled && !state.error)}
        pending={pending}
        error={settled ? (state.error ?? null) : null}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          if (!ok) return;
          const fd = new FormData();
          fd.set("id", id);
          fd.set("reason", reason.trim());
          setSentFrom(state);
          startTransition(() => action(fd));
        }}
        tone="danger"
        icon={ReceiptText}
        title={
          <>
            إلغاء المصروف <bdi dir="ltr">{number}</bdi>؟
          </>
        }
        description="يعود المبلغ إلى المحفظة، ويبقى المصروف في السجل ملغى بسببه."
        summary={[
          { label: category, value: <bdi dir="ltr">{amount}</bdi> },
          { label: "يعود إلى", value: wallet },
        ]}
        confirmLabel={ok ? "إلغاء المصروف" : "اكتبي السبب أولاً"}
        pendingLabel="جارٍ الإلغاء…"
      >
        <label className="flex flex-col gap-1 text-sm font-semibold">
          سبب الإلغاء
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            placeholder="مثال: سُجّل مرتين"
          />
        </label>
      </ConfirmDialog>
    </>
  );
}
