import Link from "next/link";
import { X } from "lucide-react";
import { WRAP_SIZE_LABELS } from "@/lib/wrapping";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { roleCan } from "@/lib/auth/permissions";
import { formatAmount, formatDateTime } from "@/lib/format";
import { CITY_LABELS, ORDER_STATUS_LABELS, getOrderForStaff, statusVariant } from "@/lib/orders";
import { OrderActions } from "../order-actions";
import { orderMessages } from "@/lib/order-messages";
import { ConvertHoldForm } from "../convert-hold-form";
import { CourierCopy } from "./courier-copy";
import { MarkOrderOpened } from "./mark-opened";
import { OrderMessages } from "./order-messages";
import { PageHeader } from "@/components/admin/page-header";
import { TrackRecent } from "@/components/admin/track-recent";
import { AutoNextToggle } from "../auto-next";

const PAYMENT_LABELS = { COD: "عند الاستلام (مع شركة التوصيل)", IN_SHOP: "في المحل عند الاستلام", BANKAK: "بنكك" };

/** أقسام صفحة الطلب — تبويبات تنقل للقسم (D-209). */
const SECTIONS = [
  ["items", "الأصناف"],
  ["customer", "العميل والتسليم"],
  ["gift", "الهدية"],
  ["payment", "الدفع"],
  ["history", "السجل"],
] as const;

/**
 * تفاصيل الطلب (D-209): صفحة كاملة (/admin/orders/[id]) أو لوحة بجانب القائمة في العرض المقسوم
 * (/admin/orders?open=…). في اللوحة: الخطوة التالية أعلاها، و«التالي تلقائياً» بعد الإجراء.
 */
export async function OrderDetail({
  id,
  role,
  mode = "page",
  closeHref,
  nextHref,
}: {
  id: string;
  role: string | null | undefined;
  mode?: "page" | "panel";
  /** اللوحة: إغلاقها يعود للقائمة */
  closeHref?: string;
  /** اللوحة: الطلب التالي في نفس العرض */
  nextHref?: string | null;
}) {
  const [o, messages] = await Promise.all([getOrderForStaff(id), orderMessages(id)]);
  if (!o) return null;
  const panel = mode === "panel";
  const canSeeProofs = roleCan(role, { order: ["payment"] });
  const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;

  return (
    <div className="flex flex-col gap-6">
      <MarkOrderOpened orderId={o.id} />
      <TrackRecent href={`/admin/orders/${o.id}`} title={o.number} sub={`${o.customerName} · طلب`} />
      {panel ? (
        <header className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 border-b border-border bg-background/95 px-4 pt-1 pb-2 backdrop-blur sm:-mx-5 sm:px-5">
          <Link
            href={closeHref ?? "/admin/orders"}
            className="text-sm font-semibold text-muted-foreground hover:text-foreground lg:hidden"
          >
            → رجوع للقائمة
          </Link>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-bold">
                <bdi dir="ltr">{o.number}</bdi>
              </h2>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                <Badge variant={statusVariant(o.status)}>{ORDER_STATUS_LABELS[o.status]}</Badge>
                {o.customerName} · {formatDateTime(o.createdAt)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Link
                href={`/admin/orders/${o.id}`}
                className="hidden min-h-9 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted lg:inline-flex"
              >
                فتح الصفحة
              </Link>
              <Link
                href={closeHref ?? "/admin/orders"}
                aria-label="إغلاق"
                title="إغلاق (Esc)"
                className="hidden size-9 place-items-center rounded-lg border border-border hover:bg-muted lg:grid"
              >
                <X aria-hidden className="size-4" />
              </Link>
            </div>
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
      ) : (
        <PageHeader
          title={<bdi dir="ltr">{o.number}</bdi>}
          back={{ href: "/admin/orders", label: "طلبات المتجر" }}
          description={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge variant={statusVariant(o.status)}>{ORDER_STATUS_LABELS[o.status]}</Badge>
              {formatDateTime(o.createdAt)}
            </span>
          }
        />
      )}

      <div className={panel ? "flex flex-col gap-5" : "grid gap-6 lg:grid-cols-[1fr_22rem]"}>
        <div className={panel ? "order-2 flex flex-col gap-5" : "flex flex-col gap-6"}>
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
                <span className="tabular-nums">{sdg(o.wrapPriceSdg ?? "0")}</span>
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

        <aside className={panel ? "order-1 flex flex-col gap-4" : "flex flex-col gap-4"}>
          {messages ? (
            <div className={panel ? "order-2" : undefined}>
              <OrderMessages
                orderId={o.id}
                primary={messages.primary}
                others={messages.others}
                unavailable={messages.unavailable}
              />
            </div>
          ) : null}
          {/* في اللوحة: الخطوة التالية أولاً (D-209) */}
          {o.status === "HOLD" ? (
            <div className="flex flex-col gap-3">
              <h2 className="font-semibold">محاولة غير مكتملة</h2>
              {canSeeProofs ? (
                <ConvertHoldForm id={o.id} expired={!o.paymentDueAt || o.paymentDueAt <= new Date()} />
              ) : (
                <p className="text-sm text-muted-foreground">لم يُرفق العميل الإشعار بعد.</p>
              )}
            </div>
          ) : o.status !== "DELIVERED" && o.status !== "CANCELLED" && roleCan(role, { order: ["update"] }) ? (
            <div className={panel ? "order-1 flex flex-col gap-3" : "flex flex-col gap-3"}>
              <h2 className="font-semibold">الخطوة التالية</h2>
              {panel ? <AutoNextToggle hasNext={!!nextHref} /> : null}
              <OrderActions
                nextHref={panel ? (nextHref ?? null) : null}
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
        </aside>
      </div>
    </div>
  );
}
