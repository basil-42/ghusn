"use client";

import {
  DEFAULT_PHONE_COUNTRY,
  PHONE_COUNTRIES_FIRST,
  isPhoneCountry,
  phoneCountries,
  phoneProblem,
} from "@ghusn/core";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

/** علم الدولة من رمزها (SD ← 🇸🇩) — حروف Unicode الإقليمية، بلا صور. */
function flag(code: string) {
  return String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

/**
 * رقم الهاتف بمفتاح الدولة (D-188): السودان مختار مسبقاً، وقائمة قصيرة لدول المغتربين ثم كل الدول.
 * العميل يكتب رقمه فقط (الصفر في أوله مقبول)، و«الرقم ناقص» يظهر بعد مغادرة الخانة إن لزم.
 * `fixed`: مفتاح ثابت بلا قائمة (هاتف المستلم داخل السودان).
 * الرقم الكامل يُركَّب عند الإرسال بـ composePhone، والخادم يتحقق منه من جديد.
 */
export function PhoneField({
  label,
  name,
  country,
  onCountry,
  value,
  onValue,
  required = false,
  fixed = false,
  showErrors = false,
  inputClass,
  locale,
}: {
  label: string;
  name: string;
  country: string;
  onCountry?: (code: string) => void;
  value: string;
  onValue: (v: string) => void;
  required?: boolean;
  fixed?: boolean;
  /** بعد محاولة إرسال: تظهر الرسالة حتى دون مغادرة الخانة */
  showErrors?: boolean;
  inputClass: string;
  locale: string;
}) {
  const t = useTranslations("checkout");
  const id = useId();
  const [touched, setTouched] = useState(false);
  const code = isPhoneCountry(country) ? country : DEFAULT_PHONE_COUNTRY;
  const problem = touched || showErrors ? phoneProblem(code, value) : null;
  const all = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([locale], { type: "region" });
    } catch {
      /* متصفح قديم: الرمز بدل الاسم */
    }
    return phoneCountries()
      .map((c) => ({ ...c, name: names?.of(c.code) ?? c.code }))
      .sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [locale]);
  const byCode = new Map(all.map((c) => [c.code, c]));
  const current = byCode.get(code);
  const option = (c: { code: string; dial: string; name: string }) => (
    <option key={c.code} value={c.code}>
      {flag(c.code)} {c.name} +{c.dial}
    </option>
  );

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      {/* الصف من اليسار لليمين كما يُكتب الرقم الدولي: المفتاح ثم الرقم */}
      <div dir="ltr" className="flex gap-2">
        <span
          className={`relative flex h-[46px] shrink-0 items-center gap-1 rounded-[10px] border border-input px-2.5 text-sm font-semibold tabular-nums has-focus-visible:border-sage has-focus-visible:outline-2 has-focus-visible:outline-sage ${fixed ? "bg-muted" : "bg-card"}`}
        >
          <span aria-hidden>{flag(code)}</span>+{current?.dial ?? "249"}
          {fixed || !onCountry ? null : (
            <>
              <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
              {/* القائمة الأصلية للجهاز فوق الشكل المختصر — أسهل على الجوال وتعمل بلوحة المفاتيح */}
              <select
                aria-label={t("phoneCountry")}
                value={code}
                onChange={(e) => onCountry(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              >
                <optgroup label={t("phoneCountriesCommon")}>
                  {PHONE_COUNTRIES_FIRST.map((c) => byCode.get(c)).flatMap((c) => (c ? [option(c)] : []))}
                </optgroup>
                <optgroup label={t("phoneCountriesAll")}>{all.map(option)}</optgroup>
              </select>
            </>
          )}
        </span>
        <input
          id={id}
          name={name}
          type="tel"
          required={required}
          inputMode="tel"
          autoComplete={fixed ? "off" : "tel-national"}
          maxLength={20}
          value={value}
          onChange={(e) => onValue(e.target.value)}
          onBlur={() => setTouched(true)}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-err` : undefined}
          className={`${inputClass} min-w-0 flex-1 tabular-nums ${problem ? "border-destructive" : ""}`}
        />
      </div>
      {problem ? (
        <p id={`${id}-err`} className="text-xs font-semibold text-destructive">
          {problem === "SHORT" ? t("phoneShort") : t("phoneInvalid")}
        </p>
      ) : null}
    </div>
  );
}
