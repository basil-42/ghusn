"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * نافذة نموذج (D-205): النموذج يُفتح عند الطلب بدل أن يبقى مفتوحاً في الصفحة. في المنتصف على الحاسوب،
 * ومن أسفل الشاشة على الجوال. Esc أو ✕ أو الضغط خارجها يغلقها.
 */
export function FormSheet({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // المتصفح يضع التركيز على أول زر (✕) فيظهر حوله إطار؛ التركيز على النافذة نفسها بدلاً منه
      // (لوحة المفاتيح تبدأ منها بـ Tab، ولا تُفتح لوحة كتابة الجوال تلقائياً)
      panel.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        "m-auto max-h-[min(92svh,52rem)] max-w-none overflow-y-auto overscroll-contain bg-transparent p-0 text-foreground backdrop:bg-forest/50",
        wide ? "w-[min(44rem,calc(100vw-2rem))]" : "w-[min(32rem,calc(100vw-2rem))]",
        "max-sm:mb-0 max-sm:w-full",
      )}
    >
      {open ? (
        <div
          ref={panel}
          tabIndex={-1}
          className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-5 outline-none max-sm:rounded-b-none max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id={titleId} className="text-lg font-bold">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="grid size-11 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
