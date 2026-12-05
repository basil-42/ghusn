"use client";

import {
  DEFAULT_PHONE_COUNTRY,
  PHONE_COUNTRIES_FIRST,
  isPhoneCountry,
  phoneCountries,
  phoneProblem,
  searchPhoneCountries,
  type PhoneCountryOption,
} from "@ghusn/core";
import { ChevronDown, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

/** علم الدولة من رمزها (SD ← 🇸🇩) — حروف Unicode الإقليمية، بلا صور. */
function flag(code: string) {
  return String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

function regionNames(locale: string): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale], { type: "region" });
  } catch {
    return null; // متصفح قديم: الرمز بدل الاسم
  }
}

/**
 * رقم الهاتف بمفتاح الدولة (D-188، D-191): السودان مختار مسبقاً، والضغط على المفتاح يفتح نافذة اختيار بخانة بحث
 * (من الأسفل على الجوال، ومنسدلة على الكمبيوتر). العميل يكتب رقمه فقط؛ المفتاح داخل الخانة مقبول فقط إن طابق
 * الدولة المختارة. `fixed`: مفتاح ثابت بلا قائمة (هاتف المستلم داخل السودان).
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
  const input = useRef<HTMLInputElement>(null);
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState(false);
  const code = isPhoneCountry(country) ? country : DEFAULT_PHONE_COUNTRY;
  const problem = touched || showErrors ? phoneProblem(code, value) : null;

  const all = useMemo<PhoneCountryOption[]>(() => {
    const names = regionNames(locale);
    const en = regionNames("en");
    return phoneCountries()
      .map((c) => ({ ...c, name: names?.of(c.code) ?? c.code, en: en?.of(c.code) ?? c.code }))
      .sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [locale]);
  const current = all.find((c) => c.code === code);
  const countryName = current?.name ?? code;

  const message =
    problem === "SHORT"
      ? t("phoneShort")
      : problem === "COUNTRY"
        ? fixed
          ? t("phoneSudanOnly")
          : t("phoneWrongCountry", { country: countryName })
        : problem
          ? t("phoneInvalid")
          : null;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      {/* الصف من اليسار لليمين كما يُكتب الرقم الدولي: المفتاح ثم الرقم */}
      <div dir="ltr" className="relative flex gap-2">
        {fixed || !onCountry ? (
          <span className="flex h-[46px] shrink-0 items-center gap-1 rounded-[10px] border border-input bg-muted px-2.5 text-sm font-semibold tabular-nums">
            <span aria-hidden>{flag(code)}</span>+{current?.dial ?? "249"}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={`${t("phoneCountry")}: ${countryName} +${current?.dial ?? ""}`}
            className="flex h-[46px] shrink-0 items-center gap-1 rounded-[10px] border border-input bg-card px-2.5 text-sm font-semibold tabular-nums focus-visible:border-sage focus-visible:outline-2 focus-visible:outline-sage"
          >
            <span aria-hidden>{flag(code)}</span>+{current?.dial ?? "249"}
            <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
          </button>
        )}
        <input
          ref={input}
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
        {open && onCountry ? (
          <CountryPicker
            all={all}
            selected={code}
            locale={locale}
            onClose={() => setOpen(false)}
            onPick={(c) => {
              onCountry(c);
              setOpen(false);
              input.current?.focus();
            }}
          />
        ) : null}
      </div>
      {message ? (
        <p id={`${id}-err`} className="text-xs font-semibold text-destructive">
          {message}
        </p>
      ) : null}
    </div>
  );
}

/**
 * نافذة اختيار الدولة (D-191): خانة بحث (الاسم بالعربية أو الإنجليزية، أو المفتاح) ثم الأكثر استخداماً ثم كل الدول.
 * الجوال: لوحة من الأسفل تبدأ قرب أعلى الشاشة كي تبقى خانة البحث فوق لوحة المفاتيح. الكمبيوتر: قائمة منسدلة.
 * الأسهم للتنقل، Enter للاختيار، Esc للإغلاق.
 */
function CountryPicker({
  all,
  selected,
  locale,
  onClose,
  onPick,
}: {
  all: PhoneCountryOption[];
  selected: string;
  locale: string;
  onClose: () => void;
  onPick: (code: string) => void;
}) {
  const t = useTranslations("checkout");
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const searching = query.trim().length > 0;
  const common = useMemo(() => PHONE_COUNTRIES_FIRST.flatMap((c) => all.filter((x) => x.code === c)), [all]);
  const results = useMemo(() => (searching ? searchPhoneCountries(all, query) : null), [all, query, searching]);
  // ترتيب التنقل بالأسهم: النتائج، أو الأكثر استخداماً ثم كل الدول
  const flat = results ?? [...common, ...all];

  const move = (to: number) => {
    const next = Math.max(0, Math.min(flat.length - 1, to));
    setActive(next);
    list.current?.querySelector(`[data-i="${next}"]`)?.scrollIntoView({ block: "nearest" });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      move(active + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(active - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const c = flat[active];
      if (c) onPick(c.code);
    }
  };
  const option = (c: PhoneCountryOption, i: number) => (
    <button
      key={`${i}-${c.code}`}
      type="button"
      role="option"
      data-i={i}
      aria-selected={c.code === selected}
      onClick={() => onPick(c.code)}
      onMouseMove={() => setActive(i)}
      className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-start text-sm ${
        i === active ? "bg-muted" : ""
      } ${c.code === selected ? "font-bold" : ""}`}
    >
      <span className="min-w-0 truncate">
        <span aria-hidden>{flag(c.code)}</span> {c.name}
        {c.code === selected ? " ✓" : ""}
      </span>
      <span dir="ltr" className="shrink-0 text-muted-foreground tabular-nums">
        +{c.dial}
      </span>
    </button>
  );
  const group = (title: string) => (
    <p className="px-2.5 pt-2 pb-1 text-xs font-semibold text-muted-foreground">{title}</p>
  );

  return (
    <>
      <div aria-hidden onClick={onClose} className="fixed inset-0 z-40 bg-forest/30 sm:bg-transparent" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("phoneChooseCountry")}
        dir={locale === "ar" ? "rtl" : "ltr"}
        onKeyDown={onKey}
        className="fixed inset-x-0 top-[12svh] bottom-0 z-50 flex flex-col gap-2 rounded-t-2xl border border-line bg-card p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shadow-lg sm:absolute sm:inset-x-auto sm:top-full sm:bottom-auto sm:left-0 sm:mt-1 sm:max-h-96 sm:w-80 sm:rounded-xl sm:pb-3"
      >
        <div className="flex items-center justify-between sm:hidden">
          <b className="text-[15px]">{t("phoneChooseCountry")}</b>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <label className="flex items-center gap-2 rounded-[10px] border-[1.5px] border-sage px-3">
          <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <input
            type="text"
            inputMode="search"
            autoFocus
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              list.current?.scrollTo({ top: 0 });
            }}
            placeholder={t("phoneSearch")}
            aria-label={t("phoneSearch")}
            aria-controls={listId}
            className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
          />
        </label>
        <div ref={list} id={listId} role="listbox" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {results ? (
            results.length ? (
              results.map(option)
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">{t("phoneNoCountry")}</p>
            )
          ) : (
            <>
              {group(t("phoneCountriesCommon"))}
              {common.map(option)}
              {group(t("phoneCountriesAll"))}
              {all.map((c, i) => option(c, common.length + i))}
            </>
          )}
        </div>
      </div>
    </>
  );
}
