import { dec, plainNumber } from "@ghusn/core";
import { receiptSavings, type ReceiptData } from "@/components/receipt";
import { formatAmount } from "./format";

/** نص إيصال المحل في واتساب (D-211) — نفس النص من الخادم ومن إيصال دون اتصال. */
export function receiptWhatsAppText(data: ReceiptData, footer: string | null | undefined): string {
  const saved = data.lines.some((l) => l.promo) ? receiptSavings(data) : "0";
  return [
    `غُصن — فاتورة ${data.number}`,
    ...data.lines.map((l) => `• ${l.label} × ${plainNumber(l.qty)}: ${formatAmount(l.amountSdg, 0)}`),
    `الإجمالي: ${formatAmount(data.totalSdg, 0)} ج.س`,
    dec(saved).gt(0) ? `وفّرت: ${formatAmount(saved, 0)} ج.س` : null,
    // تذييل الإيصال من الضبط («شكراً لاختياركم غصن»)
    footer?.trim() || null,
  ]
    .filter(Boolean)
    .join("\n");
}
