import { dec } from "@ghusn/core";
import type { DayClose } from "@/lib/day-close";
import { formatAmount, formatDateTime, formatTime } from "@/lib/format";

const n = (v: string) => formatAmount(v, 0);

function Ln({ label, value, strong }: { label: React.ReactNode; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? "font-bold" : ""}`}>
      <span>{label}</span>
      <bdi dir="ltr" className="tabular-nums">
        {value}
      </bdi>
    </div>
  );
}

const Hr = () => <hr className="my-1 border-t border-dashed border-foreground/40" />;

/**
 * إغلاق اليوم على ورقة إيصال 80mm (D-182): بلا تكلفة ولا ربح أبداً — يُطبع عند إغلاق آخر وردية.
 */
export function DayCloseReceipt({ title, data, by }: { title: string; data: DayClose; by: string }) {
  return (
    <div className="receipt w-[72mm] bg-white p-3 font-sans text-[12px] leading-snug text-black">
      <div className="text-center font-display text-xl">غصن</div>
      <div className="text-center">إغلاق {title}</div>
      <div className="text-center text-[11px]">
        طُبع <bdi dir="ltr">{formatDateTime(new Date())}</bdi>
      </div>
      <Hr />
      <Ln label={`فواتير المحل (${data.salesCount})`} value={n(data.salesSdg)} />
      {data.ordersCount ? <Ln label={`طلبات المتجر المسلّمة (${data.ordersCount})`} value={n(data.ordersSdg)} /> : null}
      {data.returnsCount ? <Ln label={`مرتجعات (${data.returnsCount})`} value={`−${n(data.refundSdg)}`} /> : null}
      <Ln label="صافي المبيعات" value={n(data.netSalesSdg)} strong />
      {!dec(data.discountsSdg).isZero() ? <Ln label="خصومات ممنوحة" value={n(data.discountsSdg)} /> : null}
      <Hr />
      <div className="font-bold">المقبوض</div>
      {data.payments.rows.map((p) => (
        <Ln key={p.key} label={p.label} value={n(p.amountSdg)} />
      ))}
      {data.payments.refunds.map((r) => (
        <Ln key={r.key} label={`مردود ${r.label}`} value={`−${n(r.amountSdg)}`} />
      ))}
      {data.expenses.length ? (
        <>
          <Hr />
          <div className="font-bold">المصاريف</div>
          {data.expenses.map((e) => (
            <Ln
              key={e.id}
              label={e.category}
              value={`${formatAmount(e.amount, e.currencyCode === "SDG" ? 0 : 2)}${e.currencyCode === "SDG" ? "" : ` ${e.currencyCode}`}`}
            />
          ))}
        </>
      ) : null}
      {data.shifts.length ? (
        <>
          <Hr />
          <div className="font-bold">الورديات</div>
          {data.shifts.map((s) => (
            <div key={s.id} className="flex flex-col">
              <Ln
                label={`${s.userName} ${formatTime(s.openedAt)}${s.closedAt ? `–${formatTime(s.closedAt)}` : " (مفتوحة)"}`}
                value={n(s.totalSdg)}
              />
              {s.countedCashSdg !== null ? (
                <Ln label="  متوقع / معدود" value={`${n(s.expectedCashSdg)} / ${n(s.countedCashSdg)}`} />
              ) : null}
              {s.differenceSdg !== null && !dec(s.differenceSdg).isZero() ? (
                <Ln
                  label={dec(s.differenceSdg).lt(0) ? "  عجز" : "  زيادة"}
                  value={n(dec(s.differenceSdg).abs().toFixed(0))}
                  strong
                />
              ) : null}
            </div>
          ))}
        </>
      ) : null}
      {data.top.length ? (
        <>
          <Hr />
          <div className="font-bold">الأكثر مبيعاً</div>
          {data.top.slice(0, 3).map((t) => (
            <Ln key={t.label} label={t.label} value={`× ${t.qty}`} />
          ))}
        </>
      ) : null}
      <Hr />
      <div className="text-center text-[11px]">بواسطة: {by}</div>
    </div>
  );
}
