import { plainNumber } from "@ghusn/core";
import { formatAmount } from "./format";

/** نص إيصال المحل في واتساب (D-211) — نفس النص من الخادم ومن إيصال دون اتصال. */
export function receiptWhatsAppText(
  data: { number: string; totalSdg: string; lines: { label: string; qty: string; amountSdg: string }[] },
  footer: string | null | undefined,
): string {
  return [
    `غُصن — فاتورة ${data.number}`,
    ...data.lines.map((l) => `• ${l.label} × ${plainNumber(l.qty)}: ${formatAmount(l.amountSdg, 0)}`),
    `الإجمالي: ${formatAmount(data.totalSdg, 0)} ج.س`,
    // تذييل الإيصال من الضبط («شكراً لاختياركم غصن»)
    footer?.trim() || null,
  ]
    .filter(Boolean)
    .join("\n");
}
