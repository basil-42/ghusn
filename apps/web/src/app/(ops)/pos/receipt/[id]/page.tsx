import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Receipt } from "@/components/receipt";
import { Button } from "@/components/ui/button";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { receiptWhatsAppText } from "@/lib/receipt-message";
import { SendReceipt } from "@/components/pos/send-receipt";
import { getReceipt } from "@/lib/sales";
import { getReceiptSettings } from "@/lib/settings";
import { PrintButton } from "@/app/(ops)/print/labels/print-button";

export const metadata: Metadata = { title: "إيصال | غصن" };

export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const { user } = await requirePermission({ pos: ["sell"] });
  const [{ id }, { done }] = await Promise.all([params, searchParams]);
  const [data, settings] = await Promise.all([getReceipt(id), getReceiptSettings()]);
  // الموظفة ترى إيصالاتها؛ المالك والمديرة كل الإيصالات
  if (!data || (data.cashierId !== user.id && !roleCan(user.role, { sale: ["read"] }))) notFound();

  return (
    <div className="flex flex-col items-center gap-4">
      <style>{`@page { size: 80mm auto; margin: 0; } @media print { body * { visibility: hidden; } .receipt, .receipt * { visibility: visible; } .receipt { position: absolute; inset: 0 auto auto 0; } }`}</style>
      {done ? (
        <h1 className="flex flex-wrap items-baseline gap-x-2 text-2xl font-bold print:hidden">
          تم البيع ✓
          <bdi dir="ltr" className="text-lg text-muted-foreground">
            {data.number}
          </bdi>
        </h1>
      ) : null}
      {/* إرسال الإيصال بواتساب (D-211): رابط wa.me الآن؛ Cloud API لاحقاً */}
      <div className="flex w-full flex-col items-center print:hidden">
        <SendReceipt phone={data.customer?.phone ?? null} text={receiptWhatsAppText(data, settings.footer)} />
      </div>
      <div className="flex flex-wrap justify-center gap-2 print:hidden">
        <PrintButton disabled={false} />
        <Button asChild variant="outline">
          <Link href={`/pos/returns?invoice=${data.number}`}>مرتجع</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/pos">بيع جديد</Link>
        </Button>
      </div>
      <div className="rounded-xl border border-border shadow-sm print:border-0 print:shadow-none">
        <Receipt data={data} settings={settings} />
      </div>
    </div>
  );
}
