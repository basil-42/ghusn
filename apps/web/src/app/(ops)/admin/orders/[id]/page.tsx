import type { Metadata } from "next";
import { WRAP_SIZE_LABELS } from "@/lib/wrapping";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatAmount, formatDateTime } from "@/lib/format";
import { CITY_LABELS, ORDER_STATUS_LABELS, getOrderForStaff, statusVariant } from "@/lib/orders";
import { OrderActions } from "../order-actions";
import { orderMessages } from "@/lib/order-messages";
import { ConvertHoldForm } from "../convert-hold-form";
import { CourierCopy } from "./courier-copy";
import { MarkOrderOpened } from "./mark-opened";
import { OrderMessages } from "./order-messages";
import { PageHeader } from "@/components/admin/page-header";

export const metadata: Metadata = { title: "طلب | غصن" };

const PAYMENT_LABELS = { COD: "عند الاستلام (مع شركة التوصيل)", IN_SHOP: "في المحل عند الاستلام", BANKAK: "بنكك" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission({ order: ["read"] });
  const { id } = await params;
  const [o, messages] = await Promise.all([getOrderForStaff(id), orderMessages(id)]);
  if (!o) notFound();
  const role = session.user.role;
  const canSeeProofs = roleCan(role, { order: ["payment"] });
  const sdg = (v: string) => `${formatAmount(v, 0)} ج.س`;

  return (
    <div className="flex flex-col gap-6">
      <MarkOrderOpened orderId={o.id} />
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

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-6">
          <Card>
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

          <Card>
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
            <Card>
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
            <Card>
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

          <Card>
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

        <aside className="flex flex-col gap-4">
          {messages ? (
            <OrderMessages
              orderId={o.id}
              primary={messages.primary}
              others={messages.others}
              unavailable={messages.unavailable}
            />
          ) : null}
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
            <div className="flex flex-col gap-3">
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
        </aside>
      </div>
    </div>
  );
}
