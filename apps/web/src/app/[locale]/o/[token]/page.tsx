import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Price } from "@/components/store/price";
import { Link } from "@/i18n/navigation";
import { formatDateTime } from "@/lib/format";
import { expireUnpaidOrders, getOrderByToken } from "@/lib/orders";
import { bankakAccount, getReceiptSettings } from "@/lib/settings";
import { localePath, siteUrl, whatsappLink } from "@/lib/site";
import { PayStep } from "./pay-step";
import { PaymentProofForm } from "./payment-proof-form";
import { ThankYou } from "./thank-you";
import { CopyButton } from "@/components/store/copy-button";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ locale: string; token: string }>; searchParams: Promise<{ new?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, token } = await params;
  const o = await getOrderByToken(token, locale);
  const t = await getTranslations({ locale, namespace: "order" });
  // رابط خاص بالعميل: لا يُفهرس ولا يُرسل في Referer
  return {
    title: o ? t("title", { number: o.number }) : undefined,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

const STEPS = ["NEW", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

/** متابعة الطلب برابطه السرّي (ضيف — D-88). */
export default async function OrderStatusPage({ params, searchParams }: Props) {
  const [{ locale, token }, { new: fresh }] = await Promise.all([params, searchParams]);
  setRequestLocale(locale);
  let o = await getOrderByToken(token, locale);
  if (!o) notFound();
  if (o.status === "AWAITING_PAYMENT" && o.paymentDueAt && o.paymentDueAt <= new Date()) {
    await expireUnpaidOrders();
    o = (await getOrderByToken(token, locale)) ?? o;
  }
  // حجز مؤقت لم يكتمل (D-187): الرابط يعيد العميل لخطوة الدفع — ليس طلباً بعد
  if (o.status === "HOLD") {
    const tp = await getTranslations("pay");
    const active = !!o.paymentDueAt && o.paymentDueAt > new Date();
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-10">
        <h1 className="font-display text-3xl font-bold">{tp("resumeTitle")}</h1>
        {active && o.paymentDueAt ? (
          <PayStep
            hold={{
              token,
              number: o.number,
              totalSdg: o.totalSdg,
              holdUntil: o.paymentDueAt.toISOString(),
            }}
            account={await bankakAccount()}
          />
        ) : (
          <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-5">
            <p className="font-semibold">{tp("expiredTitle")}</p>
            <p className="text-sm text-muted-foreground">{tp("expiredText")}</p>
            <Link href="/cart" className="font-semibold text-forest underline underline-offset-4">
              {tp("backToCart")}
            </Link>
          </section>
        )}
      </div>
    );
  }
  const account = o.status === "AWAITING_PAYMENT" ? await bankakAccount() : null;
  const t = await getTranslations("order");
  const contact = whatsappLink((await getReceiptSettings()).whatsapp, t("whatsappText", { number: o.number }));
  const tc = await getTranslations("checkout");
  const steps = STEPS.filter((s) => o.fulfillment === "DELIVERY" || s !== "OUT_FOR_DELIVERY");
  const reached = o.status === "CANCELLED" ? -1 : steps.findIndex((s) => s === o.status);
  const current = reached >= 0 ? reached : o.status === "AWAITING_PHOTO_APPROVAL" ? steps.indexOf("PREPARING") : 0;
  // صفحة الشكر (D-107): بعد إتمام الطلب مباشرة، وما دام الطلب لم يُؤكَّد بعد
  const thankYou = fresh === "1" && ["NEW", "AWAITING_PAYMENT", "PAYMENT_REVIEW"].includes(o.status);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-10">
      {thankYou ? (
        <ThankYou
          customerName={o.customerName}
          recipientName={o.recipientName}
          number={o.number}
          trackUrl={`${siteUrl()}${localePath(locale, `/o/${token}`)}`}
          awaitingPayment={o.status === "AWAITING_PAYMENT"}
          whatsapp={contact}
        />
      ) : null}
      <header className="flex flex-col gap-2">
        {/* مع صفحة الشكر يصير عنوان الصفحة فيها؛ هذا عنوان ثانوي */}
        {thankYou ? (
          <h2 className="font-display text-2xl font-bold">
            {t("title", { number: "" })}
            <bdi dir="ltr">{o.number}</bdi>
          </h2>
        ) : (
          <h1 className="font-display text-4xl font-bold">
            {t("title", { number: "" })}
            <bdi dir="ltr">{o.number}</bdi>
          </h1>
        )}
        {o.status === "NEW" && !thankYou ? <p className="text-lg">{t("thanks")}</p> : null}
        <p className="text-sm text-muted-foreground">
          {formatDateTime(o.createdAt)} · {t("save")}
        </p>
      </header>

      <section className="rounded-2xl border border-line bg-card p-4">
        <h2 className="mb-3 font-semibold">{t("status")}</h2>
        <p className={`mb-4 text-xl font-bold ${o.status === "CANCELLED" ? "text-destructive" : ""}`}>
          {t(`statuses.${o.status}`)}
        </p>
        {o.unpaidExpired ? <p className="mb-2 text-sm">{t("unpaidExpired")}</p> : null}
        {o.status === "PAYMENT_REVIEW" ? <p className="mb-4 text-sm">{t("reviewing")}</p> : null}
        {o.status !== "CANCELLED" ? (
          <ol className="flex gap-1" aria-hidden>
            {steps.map((s, i) => (
              <li key={s} className={`h-2 flex-1 rounded-full ${i <= current ? "bg-sage" : "bg-muted"}`} />
            ))}
          </ol>
        ) : null}
        {/* الخط الزمني (D-93): كل مرحلة ووقتها، الأحدث في الأسفل */}
        <ol className="mt-5 flex flex-col gap-3 border-s-2 border-line ps-4">
          {o.timeline.map((h, i) => (
            <li key={h.id} className="relative">
              <span
                aria-hidden
                className={`absolute -start-[1.4rem] top-1.5 size-3 rounded-full ${
                  i === o.timeline.length - 1 ? (o.status === "CANCELLED" ? "bg-danger" : "bg-forest") : "bg-sage"
                }`}
              />
              <span className="block font-semibold">{t(`statuses.${h.status}`)}</span>
              <span className="text-sm text-muted-foreground">{formatDateTime(h.at)}</span>
            </li>
          ))}
        </ol>
        {/* مع صفحة الشكر الزر فيها — بلا تكرار */}
        {contact && !thankYou ? (
          <a
            href={contact}
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex min-h-11 items-center rounded-xl border border-forest px-4 font-semibold text-forest hover:bg-muted"
          >
            {t("whatsapp")}
          </a>
        ) : null}
      </section>

      {o.status === "AWAITING_PAYMENT" ? (
        <section className="flex flex-col gap-4 rounded-2xl border-2 border-gold bg-card p-4">
          <h2 className="font-display text-2xl font-bold">{t("payTitle")}</h2>
          {o.proofRejection !== null ? (
            <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">
              {t("proofRejected", { reason: o.proofRejection })}
            </p>
          ) : null}
          <p className="text-sm">{t("payIntro")}</p>
          {account ? (
            <dl className="flex flex-col divide-y divide-line rounded-xl bg-muted px-4">
              {account.name ? (
                <div className="flex min-h-14 items-center justify-between gap-3 py-2.5">
                  <dt className="text-sm text-muted-foreground">{t("accountName")}</dt>
                  <dd className="text-end font-semibold">{account.name}</dd>
                </div>
              ) : null}
              <div className="flex min-h-14 items-center justify-between gap-3 py-2.5">
                <dt className="text-sm text-muted-foreground">{t("accountNumber")}</dt>
                <dd className="flex items-center gap-2">
                  <bdi dir="ltr" className="select-all text-lg font-bold tabular-nums">
                    {account.number}
                  </bdi>
                  <CopyButton value={account.number} label={t("accountNumber")} />
                </dd>
              </div>
              <div className="flex min-h-14 items-center justify-between gap-3 py-2.5">
                <dt className="text-sm text-muted-foreground">{t("amount")}</dt>
                <dd className="flex items-center gap-2">
                  <Price value={o.totalSdg} locale={locale} className="text-lg font-bold" />
                  <CopyButton value={o.totalSdg} label={t("amount")} />
                </dd>
              </div>
            </dl>
          ) : null}
          {account?.note ? <p className="text-sm text-muted-foreground">{account.note}</p> : null}
          {o.paymentDueAt ? (
            <p className="text-sm font-semibold">{t("dueBy", { time: formatDateTime(o.paymentDueAt) })}</p>
          ) : null}
          <PaymentProofForm token={token} />
        </section>
      ) : null}

      <section className="flex flex-col gap-2 rounded-2xl border border-line bg-card p-4">
        <h2 className="font-semibold">{t("items")}</h2>
        <ul className="flex flex-col gap-2">
          {o.lines.map((l) => (
            <li key={l.id} className="flex justify-between gap-2">
              <span>
                {l.name}
                {l.option ? ` · ${l.option}` : ""} <bdi dir="ltr">× {l.qty}</bdi>
              </span>
              <Price value={l.lineTotalSdg} locale={locale} className="shrink-0" />
            </li>
          ))}
        </ul>
        {o.wrap ? (
          <p className="flex justify-between gap-2">
            <span>
              {t("wrap")}: {o.wrap.name}
            </span>
            {/^0(\.0+)?$/.test(o.wrap.priceSdg) ? (
              <span className="shrink-0 font-semibold text-danger">{t("wrapFree")}</span>
            ) : (
              <Price value={o.wrap.priceSdg} locale={locale} className="shrink-0" />
            )}
          </p>
        ) : null}
        {o.cardMessage ? (
          <p className="whitespace-pre-line rounded-xl bg-muted p-3 font-display text-lg">
            <span className="block text-xs text-muted-foreground">{t("card")}</span>
            {o.cardMessage}
            {o.cardFrom ? <span className="mt-1 block text-base">— {o.cardFrom}</span> : null}
          </p>
        ) : null}
        <p className="flex justify-between border-t border-line pt-2 text-lg font-bold">
          <span>{t("total")}</span>
          <Price value={o.totalSdg} locale={locale} />
        </p>
        <p className="text-sm text-muted-foreground">
          {o.paymentMethod === "COD" ? t("payCod") : o.paymentMethod === "BANKAK" ? t("payBankak") : t("payShop")}
        </p>
      </section>

      <section className="rounded-2xl border border-line bg-card p-4 text-sm">
        {o.fulfillment === "DELIVERY" ? (
          <div className="flex flex-col gap-2">
            {/* بلا مدينة منذ D-188: المستلم، ثم الوصف، ثم رابط الموقع المحدد — والمدينة للطلبات القديمة فقط */}
            <p>
              <span className="font-semibold">{t("deliveryTo")}: </span>
              {[o.recipientName, o.city ? tc(`cities.${o.city}`) : null, o.address]
                .filter(Boolean)
                .join(locale === "ar" ? "، " : ", ")}
              {o.locationUrl ? (
                <>
                  {o.recipientName || o.city || o.address ? " · " : null}
                  <a
                    href={o.locationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-forest underline underline-offset-4 hover:text-gold"
                  >
                    {t("mapLocation")}
                  </a>
                </>
              ) : null}
            </p>
            {/* D-163: رسوم التوصيل يبلغ بها المندوب قبل الانطلاق وتُدفع له */}
            <p className="text-muted-foreground">{t("deliveryNote")}</p>
          </div>
        ) : (
          <p className="font-semibold">{t("pickup")}</p>
        )}
      </section>

      <Link href="/" className="self-start rounded-xl border border-line px-5 py-3 font-semibold hover:bg-muted">
        {t("continue")}
      </Link>
    </div>
  );
}
