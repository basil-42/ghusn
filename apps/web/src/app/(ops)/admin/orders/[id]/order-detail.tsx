import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { WRAP_SIZE_LABELS } from "@/lib/wrapping";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { roleCan } from "@/lib/auth/permissions";
import { formatAmount, formatDateTime } from "@/lib/format";
import {
  CITY_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_TABS,
  getOrderForStaff,
  orderTabIds,
  statusVariant,
  tabForStatus,
  type OrderTab,
} from "@/lib/orders";
import { OrderActions } from "../order-actions";
import { orderMessages } from "@/lib/order-messages";
import { ConvertHoldForm } from "../convert-hold-form";
import { CourierCopy } from "./courier-copy";
import { MarkOrderOpened } from "./mark-opened";
import { OrderMessages } from "./order-messages";
import { RecordKeys } from "@/components/admin/record-keys";
import { TrackRecent } from "@/components/admin/track-recent";

const PAYMENT_LABELS = { COD: "عند الاستلام (مع شركة التوصيل)", IN_SHOP: "في المحل عند الاستلام", BANKAK: "بنكك" };

/** أقسام صفحة الطلب — روابط تنقل للقسم (D-209). */
const SECTIONS = [
  ["items", "الأصناف"],
  ["customer", "العميل والتسليم"],
  ["gift", "الهدية"],
  ["payment", "الدفع"],
  ["history", "السجل"],
] as const;

/** رابط قائمة التبويب، ولاحقة رابط الطلب التي تحفظ التبويب والبحث (D-210). */
export function orderListLinks(tab: OrderTab, q = "") {
  const base = new URLSearchParams();
  if (tab !== "new") base.set("tab", tab);
  if (q && tab === "incomplete") base.set("q", q);
  const listHref = `/admin/orders${base.size ? `?${base}` : ""}`;
  const query = new URLSearchParams({ tab });
  if (q && tab === "incomplete") query.set("q", q);
  return { listHref, orderSuffix: `?${query}` };
}

const navBtn =
  "inline-flex min-h-11 items-center gap-1 rounded-xl border border-border bg-card px-3 text-sm font-semibold hover:bg-muted";

/**
 * صفحة الطلب الكاملة (D-210، تحل محل العرض المقسوم في D-209): رأس ثابت فيه رجوع للتبويب الذي فُتح منه،
 * وموضع الطلب «3 من 6»، والسابق/التالي (يستبدلان الصفحة فيعود «رجوع» للقائمة)، وروابط الأقسام.
 * الخطوة التالية أعلى العمود الجانبي، وعلى الجوال قبل التفاصيل.
 */
export async function OrderDetail({
  id,
  role,
  tab: fromTab,
  q = "",
}: {
  id: string;
  role: string | null | undefined;
  /** التبويب الذي فُتح منه الطلب؛ بدونه تبويب حالته الحالية */
  tab?: OrderTab;
  q?: string;
}) {
  const [o, messages] = await Promise.all([getOrderForStaff(id), orderMessages(id)]);
  if (!o) return null;
  const canSeeProofs = roleCan(role, { order: ["payment"] });
  const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;

  const tab = fromTab ?? tabForStatus(o.status);
  const tabLabel = ORDER_TABS.find((x) => x.key === tab)?.label ?? "";
  const { listHref, orderSuffix } = orderListLinks(tab, q);
  const ids = await orderTabIds(tab, 100, q);
  const at = ids.indexOf(o.id);
  // بعد إجراء ينتقل الطلب من التبويب: «التالي» أول طلب باقٍ فيه (الأقدم أولاً = الذي يليه في العمل)
  const nextId = at >= 0 ? (ids[at + 1] ?? null) : (ids[0] ?? null);
  const prevId = at > 0 ? ids[at - 1] : null;
  const hrefOf = (x: string) => `/admin/orders/${x}${orderSuffix}`;

  return (
    <div className="flex flex-col gap-6">
      <MarkOrderOpened orderId={o.id} />
      <TrackRecent href={`/admin/orders/${o.id}`} title={o.number} sub={`${o.customerName} · طلب`} />
      <RecordKeys
        backHref={listHref}
        nextHref={nextId ? hrefOf(nextId) : null}
        prevHref={prevId ? hrefOf(prevId) : null}
      />
      <header className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 border-b border-border bg-background/95 px-4 pt-2 pb-2 backdrop-blur md:-mx-6 md:px-6 print:static">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href={listHref}
            title="رجوع (Esc)"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowRight aria-hidden className="size-4" />
            الطلبات: {tabLabel}
          </Link>
          <nav aria-label="التنقل بين الطلبات" className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground tabular-nums">
              {at >= 0 ? `${at + 1} من ${ids.length}` : `لم يعد في «${tabLabel}»`}
            </span>
            {prevId ? (
              <Link href={hrefOf(prevId)} replace title="السابق (K)" className={navBtn}>
                <ChevronRight aria-hidden className="size-4" />
                السابق
              </Link>
            ) : null}
            {nextId ? (
              <Link href={hrefOf(nextId)} replace title="التالي (J)" className={navBtn}>
                التالي
                <ChevronLeft aria-hidden className="size-4" />
              </Link>
            ) : null}
          </nav>
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-2xl leading-tight font-bold md:text-3xl">
            <bdi dir="ltr">{o.number}</bdi>
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <Badge variant={statusVariant(o.status)}>{ORDER_STATUS_LABELS[o.status]}</Badge>
            {o.customerName} · {formatDateTime(o.createdAt)}
          </p>
        </div>
        <nav
          aria-label="أقسام الطلب"
          className="flex gap-4 overflow-x-auto text-sm font-semibold text-muted-foreground"
        >
          {SECTIONS.filter(([k]) =>
            k === "gift" ? !!(o.cardMessage || o.wrapName) : k === "payment" ? o.paymentMethod === "BANKAK" : true,
          ).map(([k, label]) => (
            <a
              key={k}
              href={`#order-${k}`}
              className="shrink-0 border-b-2 border-transparent pb-1 hover:border-forest hover:text-foreground"
            >
              {label}
            </a>
          ))}
        </nav>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
        <div className="flex flex-col gap-6">
          <Card id="order-items" className="scroll-mt-40">
            <CardHeader>
              <CardTitle>الأصناف</CardTitle>
            </CardHeader>
            <ul className="divide-y divide-border">
              {o.lines.map((l) => (
                <li key={l.id} className="flex justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block font-semibold">{l.label}</span>
                    <span dir="ltr" className="text-xs text-muted-foreground">
                      {l.sku}
                    </span>
                    {o.wrapName && l.wrapSize && l.wrapSize !== "NONE" ? (
                      <span className="block text-xs font-semibold text-gold">
                        🎁 تُغلّف — {WRAP_SIZE_LABELS[l.wrapSize]}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-end tabular-nums">
                    <bdi dir="ltr">
                      {formatAmount(l.qty, 0)} × {formatAmount(l.unitPriceSdg, 0)}
                    </bdi>
                    <span className="block font-bold">{sdg(l.lineTotalSdg)}</span>
                  </span>
                </li>
              ))}
            </ul>
            {o.wrapName ? (
              <p className="flex justify-between gap-3 border-t border-border py-2">
                <span className="font-semibold">تغليف «{o.wrapName}»</span>
                <span className="tabular-nums">
                  {sdg(o.wrapPriceSdg ?? "0")}
                  {o.wrapFreeSdg ? (
                    <span className="ms-1 text-xs text-muted-foreground">(مُعفى {sdg(o.wrapFreeSdg)} بالعرض)</span>
                  ) : null}
                </span>
              </p>
            ) : null}
            <p className="flex justify-between border-t border-border pt-3 text-lg font-bold">
              <span>الإجمالي</span>
              <span className="tabular-nums">{sdg(o.totalSdg)}</span>
            </p>
            <p className="text-sm text-muted-foreground">رسوم التوصيل يدفعها العميل لشركة التوصيل.</p>
          </Card>

          <Card id="order-customer" className="scroll-mt-40">
            <CardHeader>
              <CardTitle>العميل والتسليم</CardTitle>
            </CardHeader>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">العميل</dt>
                <dd className="font-semibold">
                  {o.customerName} ·{" "}
                  <a href={`tel:${o.phone}`} dir="ltr" className="underline">
                    {o.phone}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">الاستلام</dt>
                <dd className="font-semibold">
                  {o.fulfillment === "PICKUP" ? "من المحل" : `توصيل — ${o.city ? CITY_LABELS[o.city] : ""}`}
                </dd>
              </div>
              {o.fulfillment === "DELIVERY" ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">الموقع</dt>
                  <dd className="mt-1 flex flex-wrap gap-2">
                    {o.locationUrl ? (
                      <a
                        href={o.locationUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90"
                      >
                        📍 افتح الموقع في الخرائط
                      </a>
                    ) : (
                      <span className="text-muted-foreground">لم يُحدَّد موقع (طلب قبل إضافة الموقع)</span>
                    )}
                    <CourierCopy
                      text={[
                        `طلب ${o.number}`,
                        `المستلم: ${o.recipientName || o.customerName} · ${o.recipientPhone || o.phone}`,
                        o.city ? `المدينة: ${CITY_LABELS[o.city]}` : null,
                        o.locationUrl ? `الموقع: ${o.locationUrl}` : null,
                        o.address ? `وصف: ${o.address}` : null,
                        o.note ? `ملاحظة: ${o.note}` : null,
                        "قيمة الطلب مدفوعة. رسوم التوصيل يدفعها المستلم للمندوب.",
                      ]
                        .filter(Boolean)
                        .join("\n")}
                    />
                  </dd>
                </div>
              ) : null}
              {o.address ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">وصف العنوان</dt>
                  <dd className="whitespace-pre-line font-semibold">{o.address}</dd>
                </div>
              ) : null}
              {o.recipientName || o.recipientPhone ? (
                <div>
                  <dt className="text-muted-foreground">المستلم</dt>
                  <dd className="font-semibold">
                    {o.recipientName}
                    {o.recipientPhone ? (
                      <>
                        {" "}
                        ·{" "}
                        <a href={`tel:${o.recipientPhone}`} dir="ltr" className="underline">
                          {o.recipientPhone}
                        </a>
                      </>
                    ) : null}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-muted-foreground">الدفع</dt>
                <dd className="font-semibold">{PAYMENT_LABELS[o.paymentMethod]}</dd>
              </div>
              {o.courierRef ? (
                <div>
                  <dt className="text-muted-foreground">رقم الشحنة</dt>
                  <dd dir="ltr" className="font-semibold">
                    {o.courierRef}
                  </dd>
                </div>
              ) : null}
              {o.note ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">ملاحظة العميل</dt>
                  <dd className="whitespace-pre-line font-semibold">{o.note}</dd>
                </div>
              ) : null}
              {o.cancelReason ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">سبب الإلغاء</dt>
                  <dd className="font-semibold text-destructive">{o.cancelReason}</dd>
                </div>
              ) : null}
            </dl>
          </Card>

          {o.cardMessage || o.wrapName ? (
            <Card id="order-gift" className="scroll-mt-40">
              <CardHeader>
                <CardTitle>الهدية</CardTitle>
              </CardHeader>
              {o.cardMessage ? (
                <div className="flex flex-col gap-2">
                  <p className="whitespace-pre-line rounded-xl bg-muted p-3 font-display text-lg">
                    {o.cardMessage}
                    {o.cardFrom ? <span className="mt-1 block text-base">— {o.cardFrom}</span> : null}
                  </p>
                  <p className="text-sm text-muted-foreground">الشكل: {o.cardDesign?.name ?? "قالب غصن"}</p>
                  <a
                    href={`/print/card/${o.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-11 items-center self-start rounded-xl border border-primary px-4 font-semibold text-primary hover:bg-muted"
                  >
                    طباعة البطاقة
                  </a>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">بلا بطاقة.</p>
              )}
            </Card>
          ) : null}

          {o.paymentMethod === "BANKAK" ? (
            <Card id="order-payment" className="scroll-mt-40">
              <CardHeader>
                <CardTitle>دفع بنكك</CardTitle>
              </CardHeader>
              {o.status === "AWAITING_PAYMENT" && o.paymentDueAt ? (
                <p className="text-sm">
                  مهلة الدفع حتى <span className="font-semibold">{formatDateTime(o.paymentDueAt)}</span> — بعدها يُلغى
                  الطلب تلقائياً ويُفك الحجز.
                </p>
              ) : null}
              {o.proofs.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">لم يرفع العميل إشعاراً بعد.</p>
              ) : (
                <ul className="mt-3 flex flex-col gap-3">
                  {o.proofs.map((p) => (
                    <li key={p.id} className="flex flex-col gap-2 rounded-xl border border-border p-3 text-sm">
                      <span className="flex flex-wrap justify-between gap-2">
                        {/* الإشعارات الجديدة بلا رقم عملية (D-188) */}
                        <span>
                          {p.reference ? (
                            <>
                              رقم العملية:{" "}
                              <bdi dir="ltr" className="font-semibold">
                                {p.reference}
                              </bdi>
                            </>
                          ) : (
                            "إشعار بنكك"
                          )}
                        </span>
                        <span className="text-muted-foreground">{formatDateTime(p.at)}</span>
                      </span>
                      {canSeeProofs ? (
                        <a
                          href={`/admin/orders/${o.id}/proof/${p.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="self-start"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- صورة خاصة من مسار بصلاحية */}
                          <img
                            src={`/admin/orders/${o.id}/proof/${p.id}`}
                            alt={p.reference ? `إشعار بنكك ${p.reference}` : "إشعار بنكك"}
                            className="max-h-80 rounded-lg border border-border"
                          />
                        </a>
                      ) : null}
                      <span
                        className={
                          p.accepted === true
                            ? "font-semibold text-primary"
                            : p.accepted === false
                              ? "font-semibold text-destructive"
                              : "font-semibold"
                        }
                      >
                        {p.accepted === true ? "مقبول" : p.accepted === false ? "مرفوض" : "بانتظار المراجعة"}
                        {p.reviewer ? ` · ${p.reviewer}` : ""}
                        {p.note ? ` · ${p.note}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          <Card id="order-history" className="scroll-mt-40">
            <CardHeader>
              <CardTitle>السجل</CardTitle>
            </CardHeader>
            <ol className="flex flex-col gap-2 text-sm">
              {o.history.map((h) => (
                <li
                  key={h.id}
                  className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0"
                >
                  <span>
                    <span className="font-semibold">{ORDER_STATUS_LABELS[h.to]}</span>
                    {h.reason ? <span className="text-muted-foreground"> · {h.reason}</span> : null}
                  </span>
                  <span className="text-muted-foreground">
                    {formatDateTime(h.at)} · {h.actor ?? (h.to === "CANCELLED" ? "النظام" : "العميل")}
                  </span>
                </li>
              ))}
            </ol>
            {o.payments.length ? (
              <ul className="mt-3 flex flex-col gap-1 border-t border-border pt-3 text-sm">
                {o.payments.map((p) => (
                  <li key={p.id} className="flex justify-between">
                    <span>
                      {p.amountSdg.startsWith("-") ? "رُد للعميل من" : "المقبوض إلى"} «{p.wallet}» ·{" "}
                      {formatDateTime(p.at)}
                      {p.reference ? (
                        <>
                          {" "}
                          · <bdi dir="ltr">{p.reference}</bdi>
                        </>
                      ) : null}
                    </span>
                    <span className="font-semibold tabular-nums">{sdg(p.amountSdg)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>

        {/* الخطوة التالية أولاً، وعلى الجوال قبل التفاصيل (D-210) */}
        <aside className="order-first flex flex-col gap-4 lg:order-none">
          {o.status === "HOLD" ? (
            <div className="flex flex-col gap-3 rounded-2xl border-2 border-forest bg-card p-4">
              <h2 className="font-semibold">محاولة غير مكتملة</h2>
              {canSeeProofs ? (
                <ConvertHoldForm id={o.id} expired={!o.paymentDueAt || o.paymentDueAt <= new Date()} />
              ) : (
                <p className="text-sm text-muted-foreground">لم يُرفق العميل الإشعار بعد.</p>
              )}
            </div>
          ) : o.status !== "DELIVERED" && o.status !== "CANCELLED" && roleCan(role, { order: ["update"] }) ? (
            <div className="flex flex-col gap-3 rounded-2xl border-2 border-forest bg-card p-4">
              <h2 className="font-semibold">الخطوة التالية</h2>
              <OrderActions
                id={o.id}
                status={o.status as Exclude<typeof o.status, "HOLD">}
                fulfillment={o.fulfillment}
                canCancel={roleCan(role, { order: ["cancel"] })}
                canReviewPayment={canSeeProofs}
                pendingProofId={o.proofs.find((p) => !p.reviewedAt)?.id ?? null}
                proofReference={o.proofs.find((p) => !p.reviewedAt)?.reference ?? null}
                paid={o.payments.some((p) => !p.amountSdg.startsWith("-"))}
                number={o.number}
                total={sdg(o.totalSdg)}
                lines={o.lines.map((l) => ({ label: l.label, qty: formatAmount(l.qty, 0) }))}
              />
            </div>
          ) : null}
          {messages ? (
            <OrderMessages
              orderId={o.id}
              primary={messages.primary}
              others={messages.others}
              unavailable={messages.unavailable}
            />
          ) : null}
        </aside>
      </div>
    </div>
  );
}
