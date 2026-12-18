"use client";

import { createId } from "@paralleldrive/cuid2";
import { Check, ChevronDown, Info, Plus } from "lucide-react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { composePhone, dec, isPhoneCountry } from "@ghusn/core";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useCart, useHydrated } from "@/components/store/cart-store";
import { track } from "@/components/store/analytics";
import { Price } from "@/components/store/price";
import { Turnstile, type TurnstileHandle } from "@/components/store/turnstile";
import { useQuote, type Quote } from "@/components/store/use-quote";
import { Link } from "@/i18n/navigation";
import type { StoreCardDesign, StoreWrapTier } from "@/lib/wrapping";
import { createOrderAction } from "../store-actions";
import { PayStep, clearHold, saveHold, type StoredHold } from "../o/[token]/pay-step";
import { readDraft, saveDraft, type CheckoutDraft } from "./draft";
import { LocationField } from "./location-field";
import { PhoneField } from "./phone-field";
import { WrapCard } from "./wrap-card";

const input =
  "h-[46px] w-full rounded-[10px] border border-input bg-card px-3 text-sm focus-visible:border-sage focus-visible:outline-2 focus-visible:outline-sage";
const area = `${input} h-auto py-2.5 leading-relaxed`;
const field = "flex min-w-0 flex-col gap-1.5";
const label = "text-[13px] font-semibold";
const hint = "text-xs text-muted-foreground";
// بطاقة اختيار: الإطار يغمق عند الاختيار (has-checked) — الزر نفسه مخفي بصرياً ويبقى للوحة المفاتيح
const choice =
  "relative flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-card p-3.5 has-checked:border-forest has-checked:shadow-[inset_0_0_0_1px_var(--color-forest)] has-focus-visible:outline-2 has-focus-visible:outline-sage";
const dot =
  "mt-0.5 size-[18px] shrink-0 rounded-full border-[1.5px] border-input peer-checked:border-[5px] peer-checked:border-forest";

/**
 * إتمام الطلب كضيف (D-88) بتصميم D-98: أقسام مرقّمة (بياناتك، الاستلام، التغليف والبطاقة، الدفع) وملخص
 * بالصور يبقى ظاهراً على الكمبيوتر؛ على الجوال الملخص سطر قابل للفتح وشريط ثابت بالإجمالي وزر التأكيد.
 * الخادم يعيد حساب كل شيء؛ الإجمالي المعروض يُرسل للتأكد أن السعر لم يتغيّر.
 * كل الخانات محكومة بمسودة تُحفظ في المتصفح (D-188): لا تضيع بعد خطأ، ولا عند «تعديل»، ولا بعد إعادة التحميل.
 */
export function CheckoutForm({
  bankakEnabled,
  wrapTiers,
  cardDesigns,
  satelliteKey,
  turnstileKey,
  account,
}: {
  bankakEnabled: boolean;
  /** حساب بنكك لخطوة الدفع في نفس الصفحة (D-187) — معلومات عامة يراها العميل على أي حال */
  account: { name: string; number: string; note: string } | null;
  /** مفتاح Turnstile العام (D-186)، أو null إن لم يُفعَّل */
  turnstileKey: string | null;
  wrapTiers: StoreWrapTier[];
  cardDesigns: StoreCardDesign[];
  /** مفتاح MapTiler العام لطبقة القمر الصناعي في منتقي الموقع (D-164)، أو null. */
  satelliteKey: string | null;
}) {
  const t = useTranslations("checkout");
  const te = useTranslations("errors");
  const tc = useTranslations("cart");
  const locale = useLocale();
  const items = useCart();
  const hydrated = useHydrated();
  const [draft, setDraft] = useState<CheckoutDraft>(readDraft);
  const set = <K extends keyof CheckoutDraft>(k: K, v: CheckoutDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  useEffect(() => saveDraft(draft), [draft]);
  // بعد محاولة إرسال فاشلة تظهر أخطاء خانات الهاتف دون انتظار مغادرتها
  const [tried, setTried] = useState(false);
  const { fulfillment, gift, wrapTier, card } = draft;
  // رمز Turnstile (D-186): يُستخدم مرة واحدة — بعد أي محاولة فاشلة يُطلب رمز جديد
  const [botToken, setBotToken] = useState<string | null>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const { quote, loading } = useQuote(items, wrapTier);
  // معرّف ثابت لهذه المحاولة: الإرسال مرتين (شبكة ضعيفة) لا ينشئ طلبين
  const [orderId, setOrderId] = useState(() => createId());
  // بعد «متابعة للدفع»: حجز مؤقت ساعة، وخطوة الدفع في نفس الصفحة (D-187)
  const [hold, setHold] = useState<StoredHold | null>(null);
  // كل الطلبات ببنكك مسبقاً، توصيلاً أو استلاماً (D-185) — بلا رقم بنكك في الضبط لا يُقبل طلب
  const fulfillments = ["DELIVERY", "PICKUP"] as const;
  const effectivePayment = "BANKAK" as const;
  const [noteOpen, setNoteOpen] = useState(() => !!draft.note);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!hydrated) return <p className="text-muted-foreground">{tc("loading")}</p>;
  if (hold) {
    const restart = () => {
      // تعديل البيانات أو انتهاء الحجز: محاولة جديدة بمعرّف جديد — القديمة تنتهي وحدها
      clearHold();
      setHold(null);
      setOrderId(createId());
      turnstile.current?.reset();
    };
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-card px-4 py-3 text-sm">
          <span className="flex min-w-0 items-center gap-2">
            <Check aria-hidden className="size-4 shrink-0 text-sage" />
            <span className="truncate">
              {t("heldSummary", { count: items.reduce((n, i) => n + i.qty, 0) })} ·{" "}
              <Price value={hold.totalSdg} locale={locale} className="font-bold" />
            </span>
          </span>
          <button
            type="button"
            onClick={restart}
            className="shrink-0 font-semibold text-warning underline-offset-4 hover:underline"
          >
            {t("edit")}
          </button>
        </div>
        <PayStep hold={hold} account={account} onExpired={restart} />
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-2xl border border-line bg-card p-6">
        <p className="text-muted-foreground">{tc("empty")}</p>
        <Link href="/" className="rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground">
          {tc("browse")}
        </Link>
      </div>
    );
  }

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    // إرسال يدوي بدل `action`: نموذج React 19 يُفرَّغ بعد كل إرسال، فكانت البيانات تضيع عند أي خطأ
    e.preventDefault();
    if (!quote) return;
    setError(null);
    setTried(true);
    const country = isPhoneCountry(draft.phoneCountry) ? draft.phoneCountry : "SD";
    const phone = composePhone(country, draft.phone);
    const recipientPhone = gift && draft.recipientPhone.trim() ? composePhone("SD", draft.recipientPhone) : null;
    if (!phone || (gift && draft.recipientPhone.trim() && !recipientPhone)) {
      setError(te(!phone ? "INVALID_PHONE" : "INVALID_RECIPIENT_PHONE"));
      return;
    }
    const s = (v: string) => v.trim() || null;
    // القيمة المرسلة نفسها في الحقل المخفي (إحداثيات أو رابط موحّد)
    const location = s(String(new FormData(e.currentTarget).get("location") ?? ""));
    start(async () => {
      try {
        const r = await createOrderAction({
          id: orderId,
          locale,
          customerName: draft.customerName.trim(),
          phone,
          fulfillment,
          address: fulfillment === "DELIVERY" ? s(draft.address) : null,
          location: fulfillment === "DELIVERY" ? location : null,
          recipientName: gift ? s(draft.recipientName) : null,
          recipientPhone,
          note: noteOpen ? s(draft.note) : null,
          payment: effectivePayment,
          // المستوى المختار إن بقي متاحاً لهذه السلة (الإجمالي المرسل محسوب على هذا الأساس)
          wrapTier: quote.wrap?.tier ?? null,
          cardMessage: card.on ? card.message.trim() || null : null,
          cardDesignId: card.on ? card.designId : null,
          cardFrom: card.on ? card.from.trim() || null : null,
          items,
          expectedTotalSdg: quote.totalSdg,
          turnstileToken: botToken,
        });
        if (r.ok) {
          track("checkout_hold", { fulfillment, items: items.length });
          const h: StoredHold = {
            token: r.trackingToken,
            number: r.number,
            totalSdg: r.totalSdg,
            holdUntil: r.holdUntil,
          };
          saveHold(h);
          setHold(h);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        const known = te.has(r.code) ? r.code : "INVALID";
        setError(te(known as "INVALID", r.params ?? {}));
        turnstile.current?.reset();
      } catch {
        setError(te("NETWORK"));
        turnstile.current?.reset();
      }
    });
  };

  const canSubmit = bankakEnabled && !pending && !loading && !!quote?.allAvailable && (!turnstileKey || !!botToken);
  const count = items.reduce((n, i) => n + i.qty, 0);
  const alert = error ? (
    <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">
      {error}
    </p>
  ) : null;
  const submitButton = (
    <button
      type="submit"
      disabled={!canSubmit}
      className="flex h-[50px] w-full items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground disabled:opacity-50"
    >
      {pending ? t("placing") : t("continueToPay")}
    </button>
  );
  const summary = <SummaryBody quote={quote} fulfillment={fulfillment} />;

  return (
    <form onSubmit={submit} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_370px]">
      {/* الجوال: الملخص سطر يُفتح عند الحاجة */}
      <details className="group rounded-xl border border-line bg-card lg:hidden">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            {t("summaryCount", { count })}
            <span className="flex items-center gap-0.5 text-xs text-warning">
              <span className="group-open:hidden">{t("show")}</span>
              <span className="hidden group-open:inline">{t("hide")}</span>
              <ChevronDown aria-hidden className="size-3.5 transition-transform group-open:rotate-180" />
            </span>
          </span>
          {quote ? <Price value={quote.totalSdg} locale={locale} className="font-bold" /> : null}
        </summary>
        <div className="border-t border-line p-4">{summary}</div>
      </details>

      <div className="flex min-w-0 flex-col gap-3.5">
        <Section n={1} title={t("you")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field}>
              <span className={label}>{t("name")}</span>
              <input
                name="customerName"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                value={draft.customerName}
                onChange={(e) => set("customerName", e.target.value)}
                className={input}
              />
            </label>
            <PhoneField
              label={t("phone")}
              name="phone"
              required
              country={draft.phoneCountry}
              onCountry={(c) => set("phoneCountry", c)}
              value={draft.phone}
              onValue={(v) => set("phone", v)}
              showErrors={tried}
              inputClass={input}
              locale={locale}
            />
          </div>
        </Section>

        <Section n={2} title={t("receive")}>
          <fieldset className="grid gap-2.5 sm:grid-cols-2">
            <legend className="sr-only">{t("receive")}</legend>
            {fulfillments.map((f) => (
              <label key={f} className={choice}>
                <input
                  type="radio"
                  name="fulfillment"
                  value={f}
                  checked={fulfillment === f}
                  onChange={() => set("fulfillment", f)}
                  className="peer sr-only"
                />
                <span aria-hidden className={dot} />
                <span className="min-w-0">
                  <b className="block text-sm">{f === "DELIVERY" ? t("delivery") : t("pickup")}</b>
                  <span className={`${hint} leading-relaxed`}>
                    {f === "DELIVERY" ? t("deliveryHint") : t("pickupHint")}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          {fulfillment === "DELIVERY" ? (
            <>
              {/* تنويه رسوم التوصيل (D-163): المندوب يبلغ بالمبلغ قبل الانطلاق ويُدفع له عند الاستلام */}
              <p className="flex gap-2 rounded-xl border border-gold/40 bg-gold/10 px-3 py-2.5 text-[13px] leading-relaxed text-forest">
                <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-gold" strokeWidth={2} />
                {t("deliveryNote")}
              </p>
              <LocationField
                inputClass={input}
                satelliteKey={satelliteKey}
                defaultValue={draft.location}
                onValue={(v) => set("location", v)}
              />
              <label className={field}>
                <span className={label}>{t("address")}</span>
                <textarea
                  name="address"
                  maxLength={300}
                  rows={2}
                  value={draft.address}
                  onChange={(e) => set("address", e.target.value)}
                  className={area}
                  placeholder={t("addressHint")}
                />
              </label>
            </>
          ) : null}
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 border-t border-line pt-3.5">
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{t("gift")}</span>
              <span className={hint}>{t("giftHint")}</span>
            </span>
            <input
              type="checkbox"
              checked={gift}
              onChange={(e) => set("gift", e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-6 w-[42px] shrink-0 rounded-full bg-input transition-colors after:absolute after:start-[3px] after:top-[3px] after:size-[18px] after:rounded-full after:bg-card after:transition-transform peer-checked:bg-forest peer-checked:after:translate-x-[-18px] peer-focus-visible:outline-2 peer-focus-visible:outline-sage ltr:peer-checked:after:translate-x-[18px]"
            />
          </label>
          {gift ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={field}>
                <span className={label}>{t("recipientName")}</span>
                <input
                  name="recipientName"
                  maxLength={80}
                  value={draft.recipientName}
                  onChange={(e) => set("recipientName", e.target.value)}
                  className={input}
                />
              </label>
              {/* المستلم داخل السودان دائماً: +249 ثابت (D-188) */}
              <PhoneField
                label={t("recipientPhone")}
                name="recipientPhone"
                fixed
                country="SD"
                value={draft.recipientPhone}
                onValue={(v) => set("recipientPhone", v)}
                showErrors={tried}
                inputClass={input}
                locale={locale}
              />
            </div>
          ) : null}
        </Section>

        <Section n={3} title={t("wrapCard")}>
          <WrapCard
            quote={quote}
            tiers={wrapTiers}
            designs={cardDesigns}
            tier={wrapTier}
            onTier={(v) => set("wrapTier", v)}
            card={card}
            onCard={(v) => set("card", v)}
            locale={locale}
            inputClass={input}
          />
          {noteOpen ? (
            <label className={field}>
              <span className={label}>{t("note")}</span>
              <textarea
                name="note"
                maxLength={300}
                rows={2}
                autoFocus={!draft.note}
                value={draft.note}
                onChange={(e) => set("note", e.target.value)}
                placeholder={t("notePlaceholder")}
                className={area}
              />
            </label>
          ) : (
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="flex min-h-9 items-center gap-1 self-start text-[13px] font-semibold text-warning"
            >
              <Plus aria-hidden className="size-3.5" /> {t("addNote")}
            </button>
          )}
        </Section>

        <Section n={4} title={t("payment")}>
          {bankakEnabled ? (
            <div className="flex flex-col gap-1 rounded-xl border border-forest bg-ivory/60 p-3.5">
              <b className="text-sm">{t("bankak")}</b>
              <span className={`${hint} leading-relaxed`}>{t("payNext")}</span>
            </div>
          ) : (
            <p role="alert" className="rounded-xl bg-gold/10 p-3.5 text-sm font-semibold text-warning">
              {t("ordersPaused")}
            </p>
          )}
          {bankakEnabled && turnstileKey ? (
            <Turnstile siteKey={turnstileKey} action="checkout" locale={locale} onToken={setBotToken} ref={turnstile} />
          ) : null}
        </Section>
        <p className="px-1 text-xs text-muted-foreground">
          {t.rich("consent", {
            link: (chunks) => (
              <Link href="/privacy" className="font-semibold text-forest underline underline-offset-4 hover:text-gold">
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>

      {/* الكمبيوتر: الملخص والتأكيد بجانب النموذج ويبقيان ظاهرين */}
      <aside className="sticky top-4 hidden flex-col gap-3.5 rounded-[14px] border border-line bg-card p-5 lg:flex">
        <h2 className="text-[17px] font-bold">{t("summary")}</h2>
        {summary}
        {alert}
        {submitButton}
        <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <Check aria-hidden className="size-3.5 text-sage" /> {t("trustConfirm")}
          </li>
        </ul>
      </aside>

      {/* الجوال: شريط بالإجمالي وزر التأكيد يلتصق بأسفل الشاشة ما دام النموذج ظاهراً (لا يغطي التذييل) */}
      <div className="sticky bottom-0 z-30 -mx-4 border-t border-line bg-card px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:-mx-6 md:px-6 lg:hidden">
        {alert ? <div className="mb-2">{alert}</div> : null}
        <div className="flex items-center gap-3">
          <span className="flex shrink-0 flex-col text-xs text-muted-foreground">
            {tc("total")}
            {quote ? (
              <Price value={quote.totalSdg} locale={locale} className="text-[17px] font-bold text-forest" />
            ) : null}
          </span>
          <div className="flex-1">{submitButton}</div>
        </div>
      </div>
    </form>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3.5 rounded-[14px] border border-line bg-card p-4 sm:p-5">
      <h2 className="flex items-center gap-2.5 text-[17px] font-bold">
        <span
          aria-hidden
          className="flex size-6 items-center justify-center rounded-full bg-forest text-xs text-ivory tabular-nums"
        >
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** الأصناف بصورها، ثم المجموع والتغليف والتوصيل، ثم الإجمالي. */
function SummaryBody({ quote, fulfillment }: { quote: Quote | null; fulfillment: "DELIVERY" | "PICKUP" }) {
  const t = useTranslations("checkout");
  const tc = useTranslations("cart");
  const locale = useLocale();
  if (!quote) return <p className="text-sm text-muted-foreground">{tc("loading")}</p>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {quote.lines.map((l) => (
          <li key={l.variantId} className="flex items-center gap-2.5">
            <span className="relative size-[52px] shrink-0 rounded-[10px] border border-line bg-muted">
              {l.imageUrl ? (
                <Image src={l.imageUrl} alt="" fill sizes="52px" className="rounded-[10px] object-cover" unoptimized />
              ) : (
                <Image src="/brand/mark-sage.svg" alt="" width={24} height={24} className="m-auto mt-3.5 opacity-40" />
              )}
              <span className="absolute -end-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-forest px-1 text-[11px] text-ivory tabular-nums">
                {l.qty}
              </span>
            </span>
            <span className="min-w-0 flex-1 text-[13px] font-semibold">
              {l.name}
              {l.option ? <span className="block font-normal text-muted-foreground">{l.option}</span> : null}
              {!l.available ? <span className="block font-normal text-destructive">{tc("unavailable")}</span> : null}
            </span>
            <Price value={l.lineTotalSdg} locale={locale} className="shrink-0 text-[13px] font-semibold" />
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-2 border-t border-line pt-3 text-[13px]">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t("subtotal")}</dt>
          <dd>
            <Price value={quote.subtotalSdg} locale={locale} />
          </dd>
        </div>
        {quote.wrap ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">
              {t("wrapLine")}: {quote.wrap.name}
            </dt>
            <dd>
              {dec(quote.wrap.priceSdg).isZero() ? (
                <span className="font-semibold text-danger">{t("wrapFree")}</span>
              ) : (
                <Price value={quote.wrap.priceSdg} locale={locale} />
              )}
            </dd>
          </div>
        ) : null}
        {dec(quote.savingsSdg).gt(0) ? (
          <div className="flex justify-between gap-3 font-semibold text-danger">
            <dt>{t("savedLine")}</dt>
            <dd>
              <Price value={quote.savingsSdg} locale={locale} />
            </dd>
          </div>
        ) : null}
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t("deliveryLine")}</dt>
          <dd>{fulfillment === "DELIVERY" ? t("deliveryPaid") : t("pickupLine")}</dd>
        </div>
      </dl>
      <p className="flex items-baseline justify-between border-t border-line pt-3 font-bold">
        <span>{tc("total")}</span>
        <Price value={quote.totalSdg} locale={locale} className="text-[22px]" />
      </p>
    </div>
  );
}
