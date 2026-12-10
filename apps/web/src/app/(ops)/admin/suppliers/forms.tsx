"use client";

import { useActionToast, withToast } from "@/components/ui/toast";
import { useActionState, useEffect, useRef, useState } from "react";
import { Ellipsis, Plus } from "lucide-react";
import Link from "next/link";
import { FormSheet } from "@/components/admin/form-sheet";
import { OVER_BALANCE, exceedsAvailable } from "@/lib/wallet-hint";
import type { WalletPick } from "@/lib/wallets";
import type { SafeStatus } from "@/lib/shifts";
import { OUTSIDE, PaySource } from "@/components/admin/pay-source";
import { Field, SelectField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  createSupplierAction,
  recordPaymentAction,
  updateSupplierAction,
  voidEntryAction,
  type FormState,
} from "./actions";

type Option = { value: string; label: string };

/** يستدعي onDone مرة واحدة لكل نجاح جديد — لا عند إعادة فتح النافذة على حالة نجاح سابقة. */
function useDoneOnSuccess(state: FormState, onDone?: () => void) {
  const handled = useRef(state);
  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.success) onDone?.();
  }, [state, onDone]);
}

function Messages({ state }: { state: FormState }) {
  return <>{state.error ? <Alert variant="destructive">{state.error}</Alert> : null}</>;
}

export function NewSupplierForm({
  countries,
  currencies,
  today,
}: {
  countries: Option[];
  currencies: Option[];
  today: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(createSupplierAction, {});
  useActionToast(state);
  const [hasOpening, setHasOpening] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-5">
      <Messages state={state} />
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2">
        <Field label="اسم المورد" name="name" required />
        <SelectField label="الدولة" name="country" defaultValue="QA">
          {countries.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </SelectField>
        <SelectField label="عملة الحساب" name="currencyCode" defaultValue="QAR">
          {currencies.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </SelectField>
        <Field label="الهاتف أو واتساب (اختياري)" name="phone" type="tel" dir="ltr" />
        <div className="sm:col-span-2">
          <Field label="ملاحظات (اختياري)" name="notes" />
        </div>
        <p className="text-sm text-muted-foreground sm:col-span-2">عملة الحساب لا تتغير بعد أول حركة.</p>
      </div>

      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            checked={hasOpening}
            onChange={(e) => setHasOpening(e.target.checked)}
            className="size-5 accent-forest"
          />
          <span className="font-semibold">له رصيد قائم قبل بدء النظام</span>
        </label>
        {hasOpening ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="المبلغ بعملة الحساب" name="openingAmount" inputMode="decimal" dir="ltr" required />
            <SelectField label="الاتجاه" name="openingDirection" defaultValue="OWE">
              <option value="OWE">علينا للمورد</option>
              <option value="CREDIT">لنا عند المورد (عربون)</option>
            </SelectField>
            <Field label="بتاريخ" name="openingDate" type="date" defaultValue={today} max={today} dir="ltr" required />
          </div>
        ) : null}
      </div>

      <div>
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "جارٍ الحفظ…" : "إضافة المورد"}
        </Button>
      </div>
    </form>
  );
}

export function PaymentForm({
  supplierId,
  supplierCurrency,
  wallets,
  safe,
  allowOutside,
  currencies,
  today,
  onDone,
}: {
  supplierId: string;
  supplierCurrency: string;
  wallets: WalletPick[];
  safe: SafeStatus;
  /** المالك: «دُفع من خارج المحل» (D-143) */
  allowOutside: boolean;
  currencies: string[];
  today: string;
  /** يُستدعى بعد نجاح التسجيل (إغلاق النافذة) */
  onDone?: () => void;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(recordPaymentAction, {});
  useActionToast(state);
  useDoneOnSuccess(state, onDone);
  const [walletId, setWalletId] = useState(
    wallets.find((w) => w.currency === supplierCurrency)?.value ?? wallets[0]?.value ?? "",
  );
  const outside = walletId === OUTSIDE;
  const [outsideCurrency, setOutsideCurrency] = useState(supplierCurrency);
  const walletCurrency = outside ? outsideCurrency : wallets.find((w) => w.value === walletId)?.currency;
  const available = outside ? null : (wallets.find((w) => w.value === walletId)?.available ?? null);
  const [paidAmount, setPaidAmount] = useState("");
  const exceeds = exceedsAvailable(paidAmount, available);
  const crossCurrency = walletCurrency && walletCurrency !== supplierCurrency;

  return (
    <form action={action} key={state.success} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-3 sm:col-span-2">
        <Messages state={state} />
      </div>
      <input type="hidden" name="supplierId" value={supplierId} />
      <div className="sm:col-span-2">
        <PaySource
          wallets={wallets}
          safe={safe}
          allowOutside={allowOutside}
          value={walletId}
          onChange={setWalletId}
          amount={paidAmount}
        />
      </div>
      {outside ? (
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="paidCurrency">عملة ما دفعته</Label>
          <select
            id="paidCurrency"
            name="paidCurrency"
            value={outsideCurrency}
            onChange={(e) => setOutsideCurrency(e.target.value)}
            className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-card px-4 text-base"
          >
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <Field label="التاريخ" name="date" type="date" defaultValue={today} max={today} dir="ltr" required />
      <Field
        label={`المبلغ المدفوع${walletCurrency ? ` (${walletCurrency})` : ""}`}
        name="paidAmount"
        inputMode="decimal"
        dir="ltr"
        required
        value={paidAmount}
        onChange={(e) => setPaidAmount(e.target.value)}
        error={exceeds ? OVER_BALANCE : undefined}
      />
      {crossCurrency ? (
        <Field
          label={`المخصوم من حساب المورد (${supplierCurrency})`}
          name="supplierAmount"
          inputMode="decimal"
          dir="ltr"
          hint="الدفع بعملة غير عملة المورد — اكتبي ما وصل للمورد"
          required
        />
      ) : null}
      <Field label="رقم التحويل أو الإيصال (اختياري)" name="reference" dir="ltr" />
      <Field label="ملاحظة (اختياري)" name="note" />
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending || exceeds} className="w-full sm:w-auto">
          {pending ? "جارٍ التسجيل…" : "تسجيل الدفعة"}
        </Button>
      </div>
    </form>
  );
}

// الحركة تُشطب ويختفي زرها بعد الإلغاء، فالرسالة تُعرض فور وصولها
const voidEntry = withToast(voidEntryAction);

export function VoidEntryForm({ supplierId, entryId }: { supplierId: string; entryId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(voidEntry, {});
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setOpen(true)}>
        إلغاء
      </Button>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="supplierId" value={supplierId} />
      <input type="hidden" name="entryId" value={entryId} />
      <input
        name="reason"
        required
        minLength={3}
        placeholder="سبب الإلغاء"
        aria-label="سبب الإلغاء"
        className="min-h-11 min-w-0 rounded-xl border border-input bg-card px-3"
      />
      <div className="flex gap-2">
        <Button type="submit" variant="outline" size="sm" className="text-destructive" disabled={pending}>
          تأكيد الإلغاء
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          تراجع
        </Button>
      </div>
      {state.error ? <span className="text-sm text-destructive">{state.error}</span> : null}
    </form>
  );
}

export function EditSupplierForm({
  supplier,
  countries,
  onDone,
}: {
  supplier: {
    id: string;
    name: string;
    country: string;
    phone: string | null;
    notes: string | null;
    isActive: boolean;
  };
  countries: Option[];
  onDone?: () => void;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateSupplierAction, {});
  useActionToast(state);
  useDoneOnSuccess(state, onDone);
  return (
    <form action={action} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-3 sm:col-span-2">
        <Messages state={state} />
      </div>
      <input type="hidden" name="id" value={supplier.id} />
      <Field label="اسم المورد" name="name" id="edit-name" defaultValue={supplier.name} required />
      <SelectField label="الدولة" name="country" id="edit-country" defaultValue={supplier.country}>
        {countries.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </SelectField>
      <Field
        label="الهاتف أو واتساب"
        name="phone"
        id="edit-phone"
        type="tel"
        dir="ltr"
        defaultValue={supplier.phone ?? ""}
      />
      <Field label="ملاحظات" name="notes" id="edit-notes" defaultValue={supplier.notes ?? ""} />
      <label className="flex min-h-11 items-center gap-3 sm:col-span-2">
        <input type="checkbox" name="isActive" defaultChecked={supplier.isActive} className="size-5 accent-forest" />
        <span>نشط</span>
      </label>
      <div className="sm:col-span-2">
        <Button type="submit" variant="outline" disabled={pending}>
          حفظ البيانات
        </Button>
      </div>
    </form>
  );
}

/** زر «تسجيل دفعة» يفتح النموذج في نافذة (D-205). */
export function PaymentSheet(props: Omit<Parameters<typeof PaymentForm>[0], "onDone"> & { supplierName: string }) {
  const [open, setOpen] = useState(false);
  const { supplierName, ...form } = props;
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        <Plus aria-hidden /> تسجيل دفعة
      </Button>
      <FormSheet open={open} onClose={() => setOpen(false)} title={`تسجيل دفعة — ${supplierName}`} wide>
        <PaymentForm {...form} onDone={() => setOpen(false)} />
      </FormSheet>
    </>
  );
}

/** قائمة ⋯ في رأس صفحة المورد: تعديل بياناته (نافذة) وكل شحناته (D-205). */
export function SupplierMenu({
  shipmentsHref,
  edit,
}: {
  shipmentsHref: string;
  edit: Parameters<typeof EditSupplierForm>[0] | null;
}) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button
        type="button"
        variant="outline"
        aria-label="المزيد"
        aria-expanded={menu}
        onClick={() => setMenu((v) => !v)}
        className="w-full"
      >
        <Ellipsis aria-hidden />
      </Button>
      {menu ? (
        <>
          <button
            type="button"
            aria-hidden
            tabIndex={-1}
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setMenu(false)}
          />
          <div className="absolute end-0 top-full z-20 mt-2 flex min-w-52 flex-col rounded-2xl border border-border bg-card p-1.5 shadow-lg">
            {edit ? (
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  setOpen(true);
                }}
                className="flex min-h-11 items-center rounded-xl px-3 text-start text-sm font-semibold hover:bg-muted"
              >
                تعديل بيانات المورد
              </button>
            ) : null}
            <Link
              href={shipmentsHref}
              className="flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold hover:bg-muted"
            >
              كل شحنات المورد
            </Link>
          </div>
        </>
      ) : null}
      {edit ? (
        <FormSheet open={open} onClose={() => setOpen(false)} title="بيانات المورد" wide>
          <EditSupplierForm {...edit} onDone={() => setOpen(false)} />
        </FormSheet>
      ) : null}
    </div>
  );
}
