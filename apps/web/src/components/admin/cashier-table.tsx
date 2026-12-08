import { formatAmount, formatMargin } from "@/lib/format";
import type { CashierSummary } from "@/lib/cashier-summary";

/**
 * جدول «حسب البائعة» (D-195): في تقرير إغلاق اليوم ونافذة إغلاق الوردية. بلا تكلفة ولا ربح.
 * نسبة الخصم تُعلَّم إن قاربت حد دور البائعة.
 */
export function CashierTable({ data }: { data: CashierSummary }) {
  if (!data.rows.length) return <p className="text-sm text-muted-foreground">لا فواتير ولا مرتجعات.</p>;
  const n = (v: string) => formatAmount(v, 0);
  const showCredit = data.total.creditSdg !== "0";
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th className="py-2 pe-3 text-start font-semibold">البائعة</th>
            <th className="py-2 pe-3 text-start font-semibold">الفواتير</th>
            <th className="py-2 pe-3 text-start font-semibold">المبيعات</th>
            <th className="py-2 pe-3 text-start font-semibold">نقداً</th>
            <th className="py-2 pe-3 text-start font-semibold">بنكك</th>
            {showCredit ? <th className="py-2 pe-3 text-start font-semibold">رصيد استبدال</th> : null}
            <th className="py-2 pe-3 text-start font-semibold">الخصومات</th>
            <th className="py-2 text-start font-semibold">المرتجعات</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {data.rows.map((r) => (
            <tr key={r.id} className="border-b border-border">
              <td className="py-2 pe-3 font-semibold">{r.name}</td>
              <td className="py-2 pe-3">{r.invoices}</td>
              <td className="py-2 pe-3">{n(r.salesSdg)}</td>
              <td className="py-2 pe-3">{n(r.cashSdg)}</td>
              <td className="py-2 pe-3">{n(r.bankakSdg)}</td>
              {showCredit ? <td className="py-2 pe-3">{n(r.creditSdg)}</td> : null}
              <td className="py-2 pe-3 whitespace-nowrap">
                {n(r.discountSdg)}
                {r.discountRatio && r.discountSdg !== "0" ? (
                  <span
                    className={`ms-1.5 rounded-full px-1.5 text-xs font-semibold ${r.discountNearLimit ? "bg-danger/10 text-danger" : "text-muted-foreground"}`}
                    title={r.discountNearLimit ? "قريب من حد خصم دورها" : undefined}
                  >
                    {formatMargin(r.discountRatio)}
                  </span>
                ) : null}
              </td>
              <td className="py-2">
                {n(r.returnsSdg)}
                {r.returns ? <span className="ms-1 text-xs text-muted-foreground">({r.returns})</span> : null}
              </td>
            </tr>
          ))}
          {data.rows.length > 1 ? (
            <tr className="font-bold">
              <td className="py-2 pe-3">المجموع</td>
              <td className="py-2 pe-3">{data.total.invoices}</td>
              <td className="py-2 pe-3">{n(data.total.salesSdg)}</td>
              <td className="py-2 pe-3">{n(data.total.cashSdg)}</td>
              <td className="py-2 pe-3">{n(data.total.bankakSdg)}</td>
              {showCredit ? <td className="py-2 pe-3">{n(data.total.creditSdg)}</td> : null}
              <td className="py-2 pe-3">{n(data.total.discountSdg)}</td>
              <td className="py-2">{n(data.total.returnsSdg)}</td>
            </tr>
          ) : null}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted-foreground">
        المبالغ بالجنيه. المرتجعات باسم من سجّلها. النسبة بجانب الخصم من المجموع قبل الخصم.
      </p>
    </div>
  );
}
