"use client";

import { Flashlight, ScanBarcode, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { CameraError, startBarcodeReader, type ReaderControls } from "./barcode-reader";

/**
 * زر «مسح» بكاميرا الجوال (D-175): يفتح الكاميرا بملء الشاشة ويقرأ الباركود تلقائياً.
 * - عادي: أول رمز يُرسل وتُغلق الكاميرا (نموذج المنتج، البحث، الاستلام).
 * - متتالٍ (`continuous`): تبقى مفتوحة ويُرسل كل رمز (نقطة البيع)؛ آخر ما قُرئ يظهر أسفلها.
 * «كتابة الرقم يدوياً» تغلقها وتعيد التركيز لخانة الكتابة.
 * في الوضع المتتالي يمكن أن تُرجع onCode نتيجة («أُضيف…» أو خطأ) تظهر فوق الكاميرا بدل الرقم.
 */
export type ScanFeedback = { text: string; error?: boolean };
type OnCode = (code: string) => void | ScanFeedback | Promise<void | ScanFeedback>;

export function ScanButton({
  onCode,
  continuous = false,
  label,
  title = "مسح الباركود بالكاميرا",
  className,
  onManual,
}: {
  onCode: OnCode;
  continuous?: boolean;
  /** نص بجانب الأيقونة (بلا نص = أيقونة فقط) */
  label?: string;
  title?: string;
  className?: string;
  /** عند «كتابة الرقم يدوياً» (مثل التركيز على الخانة) */
  onManual?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label ? undefined : title}
        title={title}
        className={cn(
          "flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground",
          className,
        )}
      >
        <ScanBarcode aria-hidden className="size-5" />
        {label}
      </button>
      {open
        ? createPortal(
            <CameraSheet
              continuous={continuous}
              onClose={() => setOpen(false)}
              onManual={() => {
                setOpen(false);
                onManual?.();
              }}
              onCode={(code) => {
                if (!continuous) setOpen(false);
                return onCode(code);
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function CameraSheet({
  continuous,
  onClose,
  onManual,
  onCode,
}: {
  continuous: boolean;
  onClose: () => void;
  onManual: () => void;
  onCode: OnCode;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<ReaderControls | null>(null);
  const handler = useRef(onCode);
  const close = useRef(onClose);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [last, setLast] = useState<ScanFeedback | null>(null);

  // الدوال في refs: إعادة رسم الصفحة (سلة نقطة البيع) لا تعيد تشغيل الكاميرا
  useEffect(() => {
    handler.current = onCode;
    close.current = onClose;
  }, [onCode, onClose]);

  useEffect(() => {
    let cancelled = false;
    const el = video.current;
    if (!el) return;
    startBarcodeReader(el, (code) => {
      setLast({ text: `✓ ${code}` });
      void Promise.resolve(handler.current(code)).then(
        (fb) => {
          if (fb && !cancelled) setLast(fb);
        },
        () => {},
      );
    })
      .then((c) => {
        if (cancelled) c.stop();
        else {
          controls.current = c;
          setTorchSupported(!!c.switchTorch);
          setReady(true);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof CameraError ? e.message : "تعذّر تشغيل الكاميرا.");
      });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    document.addEventListener("keydown", onKey);
    // منع تمرير الصفحة خلف الكاميرا
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      cancelled = true;
      controls.current?.stop();
      controls.current = null;
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  const toggleTorch = () => {
    const next = !torch;
    void controls.current?.switchTorch?.(next).then(
      () => setTorch(next),
      () => {},
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="مسح الباركود"
      className="fixed inset-0 z-[70] flex flex-col bg-black text-white"
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق الكاميرا"
          className="flex size-11 items-center justify-center rounded-full bg-white/15"
        >
          <X aria-hidden className="size-5" />
        </button>
        <span className="text-sm font-semibold">وجّهي الكاميرا إلى الباركود</span>
        <span className="size-11" />
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <video ref={video} className="size-full object-cover" muted playsInline aria-label="معاينة الكاميرا" />
        {/* إطار القراءة: ما حوله معتم */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative h-36 w-[78%] max-w-md rounded-2xl border-[3px] border-sand shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]">
            {ready ? (
              <span className="absolute inset-x-[6%] top-1/2 h-0.5 bg-danger shadow-[0_0_8px] shadow-danger motion-safe:animate-pulse" />
            ) : null}
          </div>
        </div>
        {error ? (
          <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-2xl bg-black/80 p-4 text-center text-sm leading-relaxed">
            {error}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col items-center gap-3 px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-sm">
        {torchSupported ? (
          <button
            type="button"
            onClick={toggleTorch}
            aria-pressed={torch}
            className={cn(
              "flex min-h-11 items-center gap-2 rounded-full px-5 font-semibold",
              torch ? "bg-sand text-forest" : "bg-white/15",
            )}
          >
            <Flashlight aria-hidden className="size-4" /> الإضاءة
          </button>
        ) : null}
        {continuous && last ? (
          <span
            role="status"
            className={cn("rounded-full px-4 py-1.5 text-center", last.error ? "bg-danger" : "bg-white/15")}
          >
            {last.text}
          </span>
        ) : (
          <span className="text-white/80">
            {ready ? "يُقرأ تلقائياً — لا حاجة للضغط" : error ? "" : "جارٍ تشغيل الكاميرا…"}
          </span>
        )}
        <button
          type="button"
          onClick={onManual}
          className="min-h-11 font-semibold text-sand underline underline-offset-4"
        >
          {continuous ? "إنهاء المسح" : "كتابة الرقم يدوياً"}
        </button>
      </div>
    </div>
  );
}
