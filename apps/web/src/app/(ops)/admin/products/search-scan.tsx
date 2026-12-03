"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ScanButton } from "@/components/admin/scan-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { checkBarcodeAction } from "./actions";

/**
 * مسح باركود من قائمة المنتجات (D-175): مسجّل → يفتح المنتج مباشرة؛ غير مسجّل → «إضافة منتج بهذا الباركود؟»
 * (لمن يملك صلاحية الإضافة) فيفتح نموذج الإضافة والباركود معبّأ.
 */
export function ProductSearchScan({ canCreate }: { canCreate: boolean }) {
  const router = useRouter();
  const [missing, setMissing] = useState<string | null>(null);

  async function onCode(code: string) {
    const r = await checkBarcodeAction(code, null).catch(() => null);
    if (!r) return toast("تعذّر البحث — تحقّقي من الاتصال.");
    if (!r.ok) return toast(r.error);
    if (r.owner) return router.push(`/admin/products/${r.owner.productId}`);
    if (r.shared) {
      // باركود مكرر بين ألوان (D-178): يفتح المنتج نفسه
      toast(`باركود مصنع مكرر بين ألوان «${r.shared.name}».`);
      return router.push(`/admin/products/${r.shared.productId}`);
    }
    if (canCreate) setMissing(r.code);
    else toast(`الباركود ${r.code} غير مسجّل لأي منتج.`);
  }

  return (
    <>
      <ScanButton onCode={(c) => void onCode(c)} title="البحث بمسح الباركود" />
      <ConfirmDialog
        open={!!missing}
        title="هذا الباركود غير مسجّل"
        description="لا يوجد منتج بهذا الباركود. هل تريدين إضافة منتج جديد به؟"
        summary={missing ? [{ label: "الباركود", value: <span dir="ltr">{missing}</span> }] : undefined}
        confirmLabel="إضافة منتج بهذا الباركود"
        onConfirm={() => {
          const code = missing;
          setMissing(null);
          if (code) router.push(`/admin/products/new?barcode=${encodeURIComponent(code)}`);
        }}
        onCancel={() => setMissing(null)}
      />
    </>
  );
}
