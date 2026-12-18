"use client";

import { Minus, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Link } from "@/i18n/navigation";
import { formatAmount } from "@/lib/format";
import { track } from "./analytics";
import { MAX_QTY, addToCart } from "./cart-store";
import { announceColor } from "./color-sync";
import type { StoreDimension, StoreOptionKind, StoreVariant } from "@/lib/storefront";
import { Price } from "./price";

/**
 * اختيار المتغيّر (الحجم/المقاس/اللون) وسعره، والكمية، والإضافة للسلة.
 * المتغيّرات المعروضة متوفرة فقط (الخادم يصفّيها).
 */
const noop = () => () => {};

const KIND_KEY = { COLOR: "color", SIZE: "size", VOLUME: "volume" } as const;

/** «21 مارس» بتاريخ يوم المحل. */
const offerDate = (day: string, locale: string) =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-SD-u-nu-latn", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));

export function VariantPicker({ variants, dimensions }: { variants: StoreVariant[]; dimensions: StoreDimension[] }) {
  const t = useTranslations("product");
  const locale = useLocale();
  const [selectedId, setSelectedId] = useState(variants[0]?.id);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const groupLabel = useId();
  // شريط الجوال يُركَّب في المتصفح فقط وخارج عمود الصفحة: عنصر مخفي على الكمبيوتر داخل العمود جعل Safari يضيف
  // ~32px تحت زر الإضافة عند أول تحميل حتى أول إعادة رسم
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const selected = variants.find((v) => v.id === selectedId) ?? variants[0];
  if (!selected) return null;

  // صف لكل نوع خيار (D-177): اختيار قيمة يختار الصنف المطابق لها ولباقي الاختيارات، وإلا أول صنف بها
  const choose = (kind: StoreOptionKind, valueId: string) => {
    const want = { ...selected.options, [kind]: valueId };
    const next =
      variants.find((v) => dimensions.every((d) => v.options[d.kind] === want[d.kind])) ??
      variants.find((v) => v.options[kind] === valueId);
    if (!next) return;
    setSelectedId(next.id);
    if (next.options.COLOR && next.options.COLOR !== selected.options.COLOR) announceColor(next.options.COLOR);
  };
  // القيمة متوفرة مع باقي الاختيارات الحالية؟ (غير ذلك تظهر باهتة ويبقى الضغط عليها ممكناً)
  const combinable = (kind: StoreOptionKind, valueId: string) =>
    variants.some(
      (v) =>
        v.options[kind] === valueId &&
        dimensions.every((d) => d.kind === kind || v.options[d.kind] === selected.options[d.kind]),
    );

  const price = <Price value={selected.priceSdg} locale={locale} />;
  const stepBtn =
    "flex size-11 items-center justify-center rounded-[10px] text-forest hover:bg-muted disabled:opacity-35 disabled:hover:bg-transparent";
  // عداد − ١ + بأزرار 44px (D-103)
  const stepper = (
    <div
      role="group"
      aria-label={t("qty")}
      className="flex min-h-12 shrink-0 items-center rounded-xl border border-line bg-card px-0.5"
    >
      <button
        type="button"
        onClick={() => setQty((q) => Math.max(1, q - 1))}
        disabled={qty <= 1}
        aria-label={t("decrease")}
        className={stepBtn}
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <output aria-live="polite" className="min-w-7 text-center font-bold tabular-nums">
        {qty}
      </output>
      <button
        type="button"
        onClick={() => setQty((q) => Math.min(MAX_QTY, q + 1))}
        disabled={qty >= MAX_QTY}
        aria-label={t("increase")}
        className={stepBtn}
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
  const addButton = (withPrice: boolean) => (
    <button
      type="button"
      onClick={() => {
        addToCart(selected.id, qty);
        track("add_to_cart", { source: "product", qty });
        setAdded(true);
      }}
      className="flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 font-semibold whitespace-nowrap text-primary-foreground hover:bg-primary/90"
    >
      {t("addToCart")}
      {/* الجوال: الرقم فقط بجانب النص حتى يبقى الزر سطراً واحداً — العملة ظاهرة في السعر أعلى الصفحة */}
      {withPrice ? <span className="font-bold tabular-nums">· {formatAmount(selected.priceSdg, 0)}</span> : null}
    </button>
  );

  return (
    // مساحة الشريط المثبّت على الجوال (بدل عنصر فارغ مخفي على الكمبيوتر)
    <div className="flex flex-col gap-4 pb-20 md:pb-0">
      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-baseline gap-x-3 text-[26px] font-bold">
          <span className={selected.promo ? "text-danger" : ""}>{price}</span>
          {selected.promo ? (
            <>
              <s className="text-base font-semibold text-muted-foreground">
                <Price value={selected.promo.listPriceSdg} locale={locale} />
              </s>
              <span className="rounded-md bg-danger px-2 py-0.5 text-sm text-white tabular-nums">
                {t("offerBadge", { percent: selected.promo.percent })}
              </span>
            </>
          ) : null}
        </p>
        {selected.promo ? (
          <p className="text-sm text-muted-foreground">
            {selected.promo.name} · {t("offerUntil", { date: offerDate(selected.promo.endsDay, locale) })}
          </p>
        ) : null}
      </div>
      {variants.length > 1 ? (
        // مجموعة اختيار بعناصر عادية لا <fieldset>/<legend>: Safari يحسب سطر <legend> مرتين في ارتفاع الحاوية عند أول
        // تحميل، فتظهر مسافة ~32px تحت زر الإضافة حتى أول إعادة رسم
        <div className="flex flex-col gap-4">
          {dimensions.length ? (
            dimensions.map((d) => {
              const current = d.values.find((x) => x.id === selected.options[d.kind]);
              return (
                <div
                  key={d.kind}
                  role="radiogroup"
                  aria-labelledby={`${groupLabel}-${d.kind}`}
                  className="flex flex-col gap-2"
                >
                  <p id={`${groupLabel}-${d.kind}`} className="font-semibold">
                    {t(KIND_KEY[d.kind])}: <span className="font-normal">{current?.name ?? ""}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {d.values.map((x) => {
                      const on = x.id === selected.options[d.kind];
                      const ok = combinable(d.kind, x.id);
                      return (
                        <label
                          key={x.id}
                          className={`flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
                            on
                              ? "border-forest bg-forest text-ivory"
                              : ok
                                ? "border-line bg-card hover:bg-muted"
                                : "border-dashed border-line bg-card text-muted-foreground hover:bg-muted"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`variant-${d.kind}`}
                            value={x.id}
                            checked={on}
                            // رسالة «أُضيف للسلة» تبقى عند تغيير الخيار — إخفاؤها كان يرفع ما تحتها فجأة
                            onChange={() => choose(d.kind, x.id)}
                            className="sr-only"
                          />
                          {x.hex ? (
                            // دائرة درجة اللون؛ حافة خفيفة حتى يظهر الأبيض على البطاقة البيضاء
                            <span
                              aria-hidden
                              className="me-2 size-4 shrink-0 rounded-full border border-black/15"
                              style={{ backgroundColor: x.hex }}
                            />
                          ) : null}
                          {x.name}
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })
          ) : (
            // أصناف بلا خيارات معرّفة (احتياط): زر لكل صنف باسمه
            <div role="radiogroup" aria-labelledby={groupLabel} className="flex flex-col gap-2">
              <p id={groupLabel} className="font-semibold">
                {t("option")}: <span className="font-normal">{selected.label}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {variants.map((v) => (
                  <label
                    key={v.id}
                    className={`flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
                      v.id === selected.id ? "border-forest bg-forest text-ivory" : "border-line bg-card hover:bg-muted"
                    }`}
                  >
                    <input
                      type="radio"
                      name="variant"
                      value={v.id}
                      checked={v.id === selected.id}
                      onChange={() => setSelectedId(v.id)}
                      className="sr-only"
                    />
                    {v.label}
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
      {/* ارتفاع ثابت: شارة «كمية محدودة» تظهر لمقاس دون آخر فلا يتحرك ما تحتها */}
      <p className="flex min-h-6 flex-wrap items-center gap-2 text-sm font-semibold">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-sage" />
          {t("available")}
        </span>
        {selected.limited ? (
          <span className="rounded-full bg-sand/35 px-2.5 py-0.5 text-xs leading-4 font-bold text-forest">
            {t("limited")}
          </span>
        ) : null}
      </p>
      {/* الكمية والزر: صف عادي على الشاشات المتوسطة فما فوق، وشريط مثبّت أسفل الشاشة على الجوال فقط.
          عنصران منفصلان بدل عنصر واحد يتبدّل بين fixed وstatic — Safari لم يُعِده للتدفّق العادي (D-95) */}
      <div className="hidden items-stretch gap-3 md:flex">
        {stepper}
        {addButton(false)}
      </div>
      {mounted
        ? createPortal(
            <div className="fixed inset-x-0 bottom-0 z-20 flex items-stretch gap-2.5 border-t border-line bg-card p-3 shadow-[0_-4px_12px_rgb(0_0_0/0.06)] md:hidden">
              {stepper}
              {addButton(true)}
            </div>,
            document.body,
          )
        : null}
      {added ? (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3 text-sm">
          {t("added")}
          <Link href="/cart" className="font-semibold underline">
            {t("viewCart")}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
