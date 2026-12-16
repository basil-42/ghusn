"use client";

import { Ban, Landmark, PackageOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, use, useActionState } from "react";
import { autoNextEnabled } from "./auto-next";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, useConfirmForm, type ConfirmContent } from "@/components/ui/confirm-dialog";
import { withToast } from "@/components/ui/toast";
import { Input, NativeSelect } from "@/components/ui/input";
import { transitionAction, type FormState } from "./actions";

type Status =
  | "NEW"
  | "AWAITING_PAYMENT"
  | "PAYMENT_REVIEW"
  | "CONFIRMED"
  | "PREPARING"
  | "AWAITING_PHOTO_APPROVAL"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

const field = "flex min-w-0 flex-col gap-1";
// الرسالة تظهر حتى لو اختفى النموذج (تغيّرت الحالة فلم يعد هذا الإجراء متاحاً)
const transition = withToast(transitionAction);

/** الطلب التالي في العرض المقسوم (D-209) — يُفتح بعد نجاح أي انتقال إن كان «التالي تلقائياً» مفعّلاً. */
const NextContext = createContext<string | null>(null);

/** نموذج انتقال واحد: زر وحقول اختيارية؛ الخادم يتحقق من كل شيء (transitionOrder). */
function Step({
  id,
  to,
  label,
  variant = "default",
  confirm,
  children,
}: {
  id: string;
  to: Status;
  label: string;
  variant?: "default" | "outline" | "destructive";
  confirm?: ConfirmContent;
  children?: React.ReactNode;
}) {
  const next = use(NextContext);
  const router = useRouter();
  // الانتقال للتالي داخل الإجراء نفسه: بعد نجاحه تتغيّر حالة الطلب فيختفي هذا النموذج قبل أي useEffect
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, data) => {
    const result = await transition(prev, data);
    if (result.success && next && autoNextEnabled()) router.push(next, { scroll: false });
    return result;
  }, {});
  const ask = useConfirmForm(action, state, pending);
  return (
    <form
      action={action}
      onSubmit={confirm ? ask.onSubmit : undefined}
      className="flex flex-col gap-2 rounded-xl border border-border p-3"
    >
      {state.error ? <Alert variant="destructive">{state.error}</Alert> : null}
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="to" value={to} />
      {children}
      <Button type="submit" variant={variant} disabled={pending} className="self-start">
        {pending ? "جارٍ الحفظ…" : label}
      </Button>
      {confirm ? <ConfirmDialog {...ask.dialog} {...confirm} /> : null}
    </form>
  );
}

const Reason = ({ placeholder }: { placeholder: string }) => (
  <label className={field}>
    <span className="text-sm font-semibold">السبب</span>
    <Input name="reason" required maxLength={300} placeholder={placeholder} />
  </label>
);

export function OrderActions({
  id,
  status,
  fulfillment,
  canCancel,
  canReviewPayment,
  pendingProofId,
  proofReference,
  paid,
  number,
  total,
  lines,
  nextHref = null,
}: {
  id: string;
  status: Status;
  fulfillment: "DELIVERY" | "PICKUP";
  canCancel: boolean;
  canReviewPayment: boolean;
  /** آخر إشعار بنكك لم يُراجع (عند «إشعار قيد المراجعة»). */
  pendingProofId: string | null;
  /** رقم العملية في ذلك الإشعار — يُطابَق مع كشف بنكك. */
  proofReference: string | null;
  /** مدفوع مسبقاً (بنكك) — الإلغاء يسجّل رد المبلغ. */
  paid: boolean;
  number: string;
  /** الإجمالي منسّقاً («185,000 ج.س»). */
  total: string;
  /** الأصناف للملخص («عطر ليالي 50مل» × 1). */
  lines: { label: string; qty: string }[];
  /** العرض المقسوم: الطلب التالي بعد الإجراء */
  nextHref?: string | null;
}) {
  const num = <bdi dir="ltr">{number}</bdi>;
  const items = lines.map((l) => ({ label: l.label, value: `× ${l.qty}` }));
  const stockOut = ["PREPARING", "AWAITING_PHOTO_APPROVAL", "READY", "OUT_FOR_DELIVERY"].includes(status);
  const cancel = canCancel ? (
    <Step
      id={id}
      to="CANCELLED"
      label={status === "OUT_FOR_DELIVERY" ? "رُفض الاستلام — إلغاء" : "إلغاء الطلب"}
      variant="destructive"
      confirm={{
        tone: "danger",
        icon: Ban,
        title: <>إلغاء الطلب {num}؟</>,
        description: paid
          ? "يُسجَّل رد المبلغ كاملاً للعميل من محفظة بنكك."
          : stockOut
            ? "الأصناف تعود للمخزون بتكلفتها."
            : "يُحرَّر حجز الأصناف.",
        summary: paid
          ? [
              { label: "يُرد للعميل", value: total },
              { label: "من محفظة", value: "بنكك" },
            ]
          : [{ label: "قيمة الطلب", value: total }],
        warning: paid ? "ردّي المبلغ للعميل ببنكك قبل الإلغاء." : undefined,
        irreversible: "الطلب الملغى لا يُعاد فتحه.",
        confirmLabel: paid ? "إلغاء الطلب وتسجيل الرد" : "إلغاء الطلب",
        pendingLabel: "جارٍ الإلغاء…",
      }}
    >
      <Reason placeholder={status === "OUT_FOR_DELIVERY" ? "مثال: المستلم رفض الاستلام" : "مثال: طلب العميل الإلغاء"} />
      {paid ? (
        <label className={field}>
          <span className="text-sm font-semibold">رقم عملية رد المبلغ ببنكك (اختياري)</span>
          <Input name="reference" maxLength={60} dir="ltr" />
          <span className="text-xs text-muted-foreground">
            الطلب مدفوع: يُسجَّل رد المبلغ كاملاً من محفظة بنكك. ردّي المبلغ للعميل قبل الإلغاء.
          </span>
        </label>
      ) : null}
      {stockOut ? <p className="text-xs text-muted-foreground">الأصناف تعود للمخزون بتكلفتها.</p> : null}
    </Step>
  ) : null;

  return (
    <NextContext value={nextHref}>
      <div className="flex flex-col gap-3">
        {status === "AWAITING_PAYMENT" ? (
          <p className="rounded-xl border border-border p-3 text-sm text-muted-foreground">
            بانتظار تحويل العميل ورفع الإشعار من صفحة المتابعة. يُلغى تلقائياً عند انتهاء المهلة.
          </p>
        ) : null}
        {status === "PAYMENT_REVIEW" && pendingProofId && canReviewPayment ? (
          <>
            <Step
              id={id}
              to="CONFIRMED"
              label="المبلغ وصل — تأكيد الطلب"
              confirm={{
                icon: Landmark,
                title: <>اعتماد دفعة بنكك للطلب {num}؟</>,
                description: "افتحي تطبيق بنكك الخاص بالمحل وقارني التحويل بهذه الأرقام قبل الاعتماد.",
                summary: [
                  { label: "المبلغ المطلوب", value: total },
                  // الإشعارات الجديدة بلا رقم عملية (D-188): المطابقة برقم الطلب في ملاحظة التحويل
                  proofReference
                    ? { label: "رقم العملية في الإشعار", value: <bdi dir="ltr">{proofReference}</bdi> }
                    : { label: "ملاحظة التحويل", value: num },
                ],
                acknowledge: "طابقتُ المبلغ والإشعار مع كشف بنكك",
                irreversible: "يُسجَّل المبلغ في محفظة بنكك ويُؤكَّد الطلب.",
                confirmLabel: "اعتماد الدفع",
                pendingLabel: "جارٍ الاعتماد…",
              }}
            >
              <input type="hidden" name="proofId" value={pendingProofId} />
              <p className="text-sm text-muted-foreground">
                طابقي المبلغ وصورة الإشعار مع كشف بنكك أولاً. يُسجَّل المبلغ في محفظة بنكك.
              </p>
            </Step>
            <Step id={id} to="AWAITING_PAYMENT" label="الإشعار غير مطابق — رفض" variant="outline">
              <input type="hidden" name="proofId" value={pendingProofId} />
              <label className={field}>
                <span className="text-sm font-semibold">السبب (يراه العميل)</span>
                <Input name="reason" required maxLength={300} placeholder="مثال: المبلغ لم يصل بعد / المبلغ ناقص" />
              </label>
              <p className="text-xs text-muted-foreground">
                يبقى الطلب محجوزاً ويُطلب من العميل إشعار صحيح (مهلة 12 ساعة على الأقل).
              </p>
            </Step>
          </>
        ) : null}
        {status === "PAYMENT_REVIEW" && !canReviewPayment ? (
          <p className="rounded-xl border border-border p-3 text-sm text-muted-foreground">
            مراجعة إشعار بنكك للمديرة أو المالك.
          </p>
        ) : null}
        {status === "NEW" ? <Step id={id} to="CONFIRMED" label="تأكيد الطلب" /> : null}
        {status === "CONFIRMED" ? (
          <Step
            id={id}
            to="PREPARING"
            label="بدء التجهيز"
            confirm={{
              icon: PackageOpen,
              title: <>بدء تجهيز الطلب {num}؟</>,
              description: "تُخصم هذه الأصناف من المخزون الآن، ولا يُعدَّل الطلب بعدها.",
              summary: items,
              confirmLabel: "بدء التجهيز",
              pendingLabel: "جارٍ البدء…",
            }}
          >
            <p className="text-sm text-muted-foreground">تُخصم الأصناف من المخزون الآن، ولا يُعدَّل الطلب بعدها.</p>
          </Step>
        ) : null}
        {/* «بانتظار موافقة الصورة» حالة ملغاة (D-99): طلب قديم فيها يُكمَل مباشرة */}
        {status === "PREPARING" || status === "AWAITING_PHOTO_APPROVAL" ? (
          <Step id={id} to="READY" label="الطلب جاهز" />
        ) : null}
        {status === "READY" && fulfillment === "DELIVERY" ? (
          <Step id={id} to="OUT_FOR_DELIVERY" label="سُلِّم لشركة التوصيل">
            <label className={field}>
              <span className="text-sm font-semibold">رقم الشحنة عند شركة التوصيل (اختياري)</span>
              <Input name="courierRef" maxLength={60} dir="ltr" />
            </label>
          </Step>
        ) : null}
        {status === "READY" && fulfillment === "PICKUP" ? (
          <Step id={id} to="DELIVERED" label="استلمه العميل ودفع">
            <label className={field}>
              <span className="text-sm font-semibold">طريقة الدفع</span>
              <NativeSelect name="channel" defaultValue="CASH">
                <option value="CASH">نقداً (يدخل درج ورديتك)</option>
                <option value="BANKAK">بنكك</option>
              </NativeSelect>
            </label>
            <label className={field}>
              <span className="text-sm font-semibold">رقم عملية بنكك (اختياري)</span>
              <Input name="reference" maxLength={60} dir="ltr" />
            </label>
          </Step>
        ) : null}
        {status === "OUT_FOR_DELIVERY" ? (
          <>
            <Step id={id} to="DELIVERED" label="تم التسليم">
              <p className="text-sm text-muted-foreground">
                المبلغ يُسجَّل في محفظة «شركة التوصيل» حتى تحوّله الشركة للمحل.
              </p>
            </Step>
            <Step id={id} to="READY" label="تعذّر التسليم — يعود جاهزاً" variant="outline">
              <Reason placeholder="مثال: المستلم لم يرد — موعد جديد غداً" />
            </Step>
          </>
        ) : null}
        {status !== "DELIVERED" && status !== "CANCELLED" ? cancel : null}
      </div>
    </NextContext>
  );
}
