"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/**
 * صفحة الخطأ في الإدارة ونقطة البيع (D-181) بدل صفحة Next العامة: رسالة بالعربي، «إعادة المحاولة» تعيد
 * تحميل الجزء نفسه دون فقدان القائمة، ورقم مرجع الخطأ (digest) لإرساله للمطوّر.
 */
export function RouteError({
  error,
  reset,
  home,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  home: { href: string; label: string };
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  // صفحة فُتحت قبل تحديث النظام (D-215): إجراءاتها لم تعد معروفة للخادم الجديد — يكفي تحديث الصفحة
  const stale = /server action|UnrecognizedAction|ChunkLoadError|Loading chunk|dynamically imported module/i.test(
    `${error.name} ${error.message}`,
  );
  if (stale) {
    return (
      <div
        role="alert"
        className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-6 text-center"
      >
        <span className="flex size-12 items-center justify-center rounded-full bg-sage/15">
          <RotateCcw aria-hidden className="size-6 text-forest" />
        </span>
        <div className="flex flex-col gap-1">
          <h1 className="text-lg font-bold">تم تحديث النظام</h1>
          <p className="text-sm text-muted-foreground">
            هذه الصفحة فُتحت قبل التحديث. حدّثي الصفحة ثم أعيدي ما كنتِ تفعلينه — لم يُحفظ الإجراء الأخير.
          </p>
        </div>
        <Button type="button" onClick={() => window.location.reload()}>
          <RotateCcw aria-hidden /> تحديث الصفحة
        </Button>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-6 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-danger/10">
        <AlertTriangle aria-hidden className="size-6 text-danger" />
      </span>
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-bold">تعذّر عرض هذه الصفحة</h1>
        <p className="text-sm text-muted-foreground">
          قد يكون الاتصال انقطع للحظة. جرّبي مرة أخرى، وإن تكرر أرسلي رقم الخطأ لباسل.
        </p>
        {error.digest ? (
          <p className="text-xs text-muted-foreground">
            رقم الخطأ:{" "}
            <bdi dir="ltr" className="select-all font-mono">
              {error.digest}
            </bdi>
          </p>
        ) : error.message ? (
          // خطأ في المتصفح بلا رقم من الخادم (D-215): نصه المختصر يكفي لمعرفة مكانه — لا بيانات فيه
          <p className="text-xs text-muted-foreground">
            التفاصيل:{" "}
            <bdi dir="ltr" className="select-all break-all font-mono">
              {`${error.name}: ${error.message}`.slice(0, 160)}
            </bdi>
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" onClick={reset}>
          <RotateCcw aria-hidden /> إعادة المحاولة
        </Button>
        <Button asChild variant="outline">
          <Link href={home.href}>{home.label}</Link>
        </Button>
      </div>
    </div>
  );
}
