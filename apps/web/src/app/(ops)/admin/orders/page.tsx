import { ShoppingBag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { bulkTarget } from "@ghusn/core";
import { EmptyState } from "@/components/admin/empty-state";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import {
  CITY_LABELS,
  ORDER_STATUS_LABELS,
  expireUnpaidOrders,
  ORDER_TABS,
  listOrders,
  orderTabCounts,
  statusVariant,
  type OrderTab,
} from "@/lib/orders";
import { BulkOrderList, type BulkAction, type OrderRow } from "./bulk-list";
import { PageHeader } from "@/components/admin/page-header";
import { redirect } from "next/navigation";
import { orderListLinks } from "./[id]/order-detail";

export const metadata: Metadata = { title: "طلبات المتجر | غصن" };

/** لماذا لا يدخل طلب في إجراء تبويبه — يُنفَّذ من صفحته. */
const INELIGIBLE: Partial<Record<OrderTab, string>> = {
  new: "بنكك أو بانتظار الدفع — يُتابَع من صفحته (مراجعة الإشعار).",
  ready: "استلام من المحل — يُسلَّم من صفحته (نقداً أو بنكك بالوردية).",
};

const EMPTY: Record<OrderTab, string> = {
  new: "لا طلبات جديدة — كل طلب من ghusn.store يظهر هنا فوراً مع تنبيه.",
  confirmed: "لا طلبات مؤكدة بانتظار التجهيز.",
  preparing: "لا طلبات قيد التجهيز.",
  ready: "لا طلبات جاهزة بانتظار الاستلام أو التوصيل.",
  delivery: "لا طلبات مع التوصيل الآن.",
  delivered: "لم يُسلَّم أي طلب بعد.",
  cancelled: "لا طلبات ملغاة.",
  incomplete: "لا محاولات غير مكتملة — كل من بدأ الدفع أرفق إشعاره.",
};

/** الإجراء الجماعي لكل تبويب (D-124) — نفس الخطوة التالية في bulkTarget. */
const BULK: Partial<Record<OrderTab, BulkAction>> = {
  new: { to: "CONFIRMED", label: "تأكيد المحدد", done: "تم التأكيد" },
  confirmed: { to: "PREPARING", label: "بدء التجهيز", done: "بدأ التجهيز" },
  preparing: { to: "READY", label: "جاهز", done: "أصبحت جاهزة" },
  ready: { to: "OUT_FOR_DELIVERY", label: "تسليم لشركة التوصيل", done: "سُلّمت لشركة التوصيل", courierRef: true },
  delivery: { to: "DELIVERED", label: "تم التسليم", done: "تم التسليم", confirm: true },
};

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; open?: string }>;
}) {
  const session = await requirePermission({ order: ["read"] });
  const { tab: t, q = "", open: rawOpen } = await searchParams;
  const tab = (ORDER_TABS.find((x) => x.key === t)?.key ?? "new") as OrderTab;
  const { orderSuffix } = orderListLinks(tab, tab === "incomplete" ? q : "");
  // روابط العرض المقسوم القديمة (D-209) تفتح صفحة الطلب الكاملة
  if (rawOpen && /^[a-z0-9]{10,40}$/.test(rawOpen)) redirect(`/admin/orders/${rawOpen}${orderSuffix}`);
  // احتياط إن تأخر العامل الدوري: طلبات بنكك المنتهية مهلتها تُلغى
  await expireUnpaidOrders();
  const [orders, counts] = await Promise.all([listOrders(tab, 100, tab === "incomplete" ? q : ""), orderTabCounts()]);
  const now = new Date();
  const action = roleCan(session.user.role, { order: ["update"] }) ? (BULK[tab] ?? null) : null;
  const rows: OrderRow[] = orders.map((o) => {
    const target = bulkTarget({ status: o.status, fulfillment: o.fulfillment, payment: o.paymentMethod });
    const eligible = !!action && target === action.to;
    return {
      id: o.id,
      number: o.number,
      customerName: o.customerName,
      sub: [
        formatDateTime(o.createdAt),
        `${o.lines} صنف`,
        o.fulfillment === "PICKUP" ? "استلام من المحل" : `توصيل${o.city ? ` — ${CITY_LABELS[o.city]}` : ""}`,
        o.paymentMethod === "BANKAK" ? "بنكك" : "",
        o.wrapped ? "تغليف" : "",
      ]
        .filter(Boolean)
        .join(" · "),
      due:
        o.status === "AWAITING_PAYMENT" && o.paymentDueAt
          ? `مهلة الدفع حتى ${formatDateTime(o.paymentDueAt)}`
          : o.status === "HOLD"
            ? o.paymentDueAt && o.paymentDueAt > now
              ? `محجوز حتى ${formatDateTime(o.paymentDueAt)} — لم يُرفق الإشعار`
              : "انتهى الحجز — لم يُرفق الإشعار"
            : null,
      statusLabel: ORDER_STATUS_LABELS[o.status],
      statusVariant: statusVariant(o.status),
      totalSdg: o.totalSdg,
      eligible,
      ineligibleHint: eligible || !action ? undefined : INELIGIBLE[tab],
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-6">
        <PageHeader
          title="طلبات المتجر"
          description="الأقدم أولاً. التوصيل عبر شركة التوصيل، والدفع عند الاستلام يدخل محفظتها عند التسليم (D-88)."
        />
        <nav aria-label="حالات الطلبات" className="flex gap-1 overflow-x-auto">
          {ORDER_TABS.map((x) => (
            <Link
              key={x.key}
              href={x.key === "new" ? "/admin/orders" : `/admin/orders?tab=${x.key}`}
              aria-current={x.key === tab ? "page" : undefined}
              className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold ${
                x.key === tab ? "border-forest bg-forest text-ivory" : "border-line bg-card hover:bg-muted"
              }`}
            >
              {x.label}
              {/* المحاولات غير المكتملة بلا عدد — لا تلفت الانتباه (D-187) */}
              {counts[x.key] && x.key !== "incomplete" ? <span className="tabular-nums">({counts[x.key]})</span> : null}
            </Link>
          ))}
        </nav>
        {tab === "incomplete" ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              عميل بدأ الدفع ولم يُرفق الإشعار. الحجز ساعة ثم تعود الأصناف للبيع، وتُحذف المحاولة بعد 30 يوماً. إن
              راسلكم «حوّلت»: ابحثي برقمه، وافتحي المحاولة، ثم «تحويل إلى طلب» بصورة الإشعار.
            </p>
            <form className="flex gap-2">
              <input type="hidden" name="tab" value="incomplete" />
              <input
                name="q"
                defaultValue={q}
                placeholder="رقم الهاتف أو رقم الطلب أو الاسم"
                aria-label="بحث"
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-input bg-card px-3"
              />
              <button type="submit" className="min-h-11 rounded-xl border border-border bg-card px-4 font-semibold">
                بحث
              </button>
            </form>
          </div>
        ) : null}
      </div>
      {/* دائماً في نفس المكان: نتيجة الإجراء الجماعي ورسائله تبقى بعد أن ينتقل كل الطلبات من التبويب */}
      <BulkOrderList
        rows={rows}
        action={action}
        orderSuffix={orderSuffix}
        empty={<EmptyState icon={ShoppingBag} title={EMPTY[tab]} />}
      />
    </div>
  );
}
