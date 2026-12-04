import type { Metadata } from "next";
import Link from "next/link";
import { DayCloseReceipt } from "@/components/admin/day-close-receipt";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/session";
import { dayClose } from "@/lib/day-close";
import { periodTitle, readReportPeriod } from "@/lib/report-period";
import { PrintButton } from "@/app/(ops)/print/labels/print-button";

export const metadata: Metadata = { title: "إيصال إغلاق اليوم | غصن" };

/** إغلاق اليوم على طابعة الإيصالات 80mm (D-182) — بلا تكلفة ولا ربح لأي دور. */
export default async function DayClosePrintPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ report: ["daily"] });
  const params = await searchParams;
  const period = await readReportPeriod({
    ...params,
    p: "day",
    cmp: "none",
    from: undefined,
    to: undefined,
    month: undefined,
  });
  const data = await dayClose(period, { withProfit: false, compare: null });

  return (
    <div className="flex flex-col items-center gap-4">
      <style>{`@page { size: 80mm auto; margin: 0; } @media print { body * { visibility: hidden; } .receipt, .receipt * { visibility: visible; } .receipt { position: absolute; inset: 0 auto auto 0; } }`}</style>
      <div className="flex flex-wrap justify-center gap-2 print:hidden">
        <PrintButton disabled={false} />
        <Button asChild variant="outline">
          <Link href={`/admin/reports/day?p=day&d=${period.anchor}`}>رجوع للتقرير</Link>
        </Button>
      </div>
      <div className="rounded-xl border border-border shadow-sm print:border-0 print:shadow-none">
        <DayCloseReceipt title={periodTitle(period)} data={data} by={session.user.name} />
      </div>
    </div>
  );
}
