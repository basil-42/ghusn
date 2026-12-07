import { NextResponse } from "next/server";
import { apiSession } from "@/lib/auth/api";
import { discountLimitFor } from "@/lib/auth/limits";
import { listPosCatalog } from "@/lib/sales";
import { getReceiptSettings } from "@/lib/settings";

/**
 * نسخة الكتالوج لنقطة البيع دون اتصال (D-82): الاسم والباركود والسعر والرصيد فقط — بلا تكلفة
 * (يصل لجهاز الموظفة). مع حد خصم دورها (D-194) ونصوص الإيصال لطباعة الإيصال دون اتصال.
 */
export async function GET() {
  const auth = await apiSession({ pos: ["sell"] });
  if ("error" in auth) return auth.error;
  const [items, maxDiscountPercent, receipt] = await Promise.all([
    listPosCatalog(),
    discountLimitFor(auth.session.user.role),
    getReceiptSettings(),
  ]);
  return NextResponse.json(
    {
      generatedAt: new Date().toISOString(),
      cashier: { id: auth.session.user.id, name: auth.session.user.name },
      maxDiscountPercent,
      receipt,
      items,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
