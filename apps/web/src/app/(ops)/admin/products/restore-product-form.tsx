"use client";

import { ArchiveRestore } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { restoreProductAction } from "./actions";

/** استرجاع منتج مؤرشف بنافذة تأكيد (D-201): يعود مخفياً من المتجر إلا إن اختير إظهاره. */
export function RestoreProductForm({ productId, name }: { productId: string; name: string }) {
  const [state, action, pending] = useActionState<{ error?: string }, FormData>(restoreProductAction, {});
  const [open, setOpen] = useState(false);
  const [show, setShow] = useState(false);
  const confirm = () => {
    const fd = new FormData();
    fd.set("productId", productId);
    if (show) fd.set("showInStore", "on");
    startTransition(() => action(fd));
  };
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <ArchiveRestore aria-hidden /> استرجاع
      </Button>
      <ConfirmDialog
        open={open}
        pending={pending}
        error={state.error ?? null}
        onCancel={() => setOpen(false)}
        onConfirm={confirm}
        icon={ArchiveRestore}
        title={`استرجاع «${name}»؟`}
        description="يعود للقائمة بكل متغيراته وصوره وباركوده وكمياته."
        confirmLabel="استرجاع"
        pendingLabel="جارٍ الاسترجاع…"
      >
        <label className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 text-sm">
          <input
            type="checkbox"
            checked={show}
            onChange={(e) => setShow(e.target.checked)}
            className="size-5 accent-primary"
          />
          أظهريه في المتجر أيضاً
          <span className="text-xs text-muted-foreground">(مخفي افتراضياً — راجعيه أولاً)</span>
        </label>
      </ConfirmDialog>
    </>
  );
}
