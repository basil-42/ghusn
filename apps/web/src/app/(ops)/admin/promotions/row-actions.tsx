"use client";

import { CirclePause, Copy, Trash2 } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, useConfirmForm } from "@/components/ui/confirm-dialog";
import { withToast } from "@/components/ui/toast";
import { deletePromotionAction, stopPromotionAction, type FormState } from "./actions";

const stop = withToast(stopPromotionAction);
const remove = withToast(deletePromotionAction);

/** إيقاف الجاري بضغطة (مع سجل)، وتعديل القادم أو حذفه. المنتهي يبقى للتقارير. */
export function PromotionRowActions({
  id,
  name,
  status,
}: {
  id: string;
  name: string;
  status: "active" | "scheduled" | "ended" | "stopped";
}) {
  const [stopState, stopAction, stopping] = useActionState<FormState, FormData>(stop, {});
  const [delState, delAction, deleting] = useActionState<FormState, FormData>(remove, {});
  const askStop = useConfirmForm(stopAction, stopState, stopping);
  const askDelete = useConfirmForm(delAction, delState, deleting);
  if (status === "active") {
    return (
      <form onSubmit={askStop.onSubmit}>
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="outline" size="sm" className="text-destructive">
          <CirclePause aria-hidden />
          إيقاف الآن
        </Button>
        <ConfirmDialog
          {...askStop.dialog}
          tone="danger"
          icon={CirclePause}
          title={`إيقاف عرض «${name}»؟`}
          description="تعود الأسعار لأصلها فوراً في المحل والمتجر. ما بِيع بالعرض يبقى بسعره. لا يمكن إعادة تشغيله — أنشئي عرضاً جديداً."
          confirmLabel="إيقاف العرض"
        />
      </form>
    );
  }
  if (status === "scheduled") {
    return (
      <div className="flex items-center gap-1">
        <Button asChild variant="outline" size="sm">
          <Link href={`/admin/promotions/${id}`}>تعديل</Link>
        </Button>
        <form onSubmit={askDelete.onSubmit}>
          <input type="hidden" name="id" value={id} />
          <Button type="submit" variant="ghost" size="icon" aria-label="حذف" className="text-destructive">
            <Trash2 aria-hidden />
          </Button>
          <ConfirmDialog
            {...askDelete.dialog}
            tone="danger"
            icon={Trash2}
            title={`حذف عرض «${name}»؟`}
            description="لم يبدأ بعد، فلا أثر له على أي بيع."
            confirmLabel="حذف"
          />
        </form>
      </div>
    );
  }
  // الموقوف والمنتهي لا يعودان للعمل (D-212) — «نسخ» يفتح عرضاً جديداً بنفس الإعدادات (D-216)
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={`/admin/promotions/new?copy=${id}`}>
        <Copy aria-hidden />
        نسخ العرض
      </Link>
    </Button>
  );
}
