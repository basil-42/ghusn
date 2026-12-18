"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { textAtStart, textScrim } from "@/lib/banner-side";
import type { StoreBanner } from "@/lib/banners";

const INTERVAL_MS = 6000;

type Connection = { saveData?: boolean; effectiveType?: string };

/**
 * بانرات الرئيسية المتبدلة (D-101). الأداء على شبكات السودان:
 * - صورة البانر الأول فقط تُحمَّل مع الصفحة (أولوية عالية)؛ البقية بعد اكتمال تحميل الصفحة.
 * - وضع توفير البيانات أو اتصال 2G: لا تبديل تلقائي ولا تحميل مسبق (البانر يُحمَّل عند فتحه يدوياً).
 * - «تقليل الحركة» في الجهاز: بلا تبديل تلقائي. التبديل يتوقف في الخلفية وعند المرور أو التركيز.
 * - الجوال يأخذ صورة الجوال بمقاس 800px، في إطار 4:5 يطابق مقاسها المقترح (1080×1350).
 *
 * D-152: «الصورة فيها الكلام» (تصميم Canva بعنوانه) ← لا عنوان ولا تظليل ولا زر فوقها، والبانر كله رابط.
 * ومثلها بلا صورة جوال ← تُعرض على الجوال كاملة بلا قص، فوق نسخة مموّهة منها تملأ الإطار.
 *
 * D-155: على الكمبيوتر الكلام والتظليل والشارة في جهة البانر (`textSide`) باللغتين — الصورة لا تنعكس،
 * فالجهة الفارغة منها ثابتة. النقاط تحت الكلام والأسهم في الجهة المقابلة. الجوال كما هو (الكلام أسفل).
 */
export function HeroCarousel({
  banners,
  locale,
  labels,
}: {
  banners: StoreBanner[];
  locale: string;
  labels: { region: string; prev: string; next: string; slide: string };
}) {
  const [index, setIndex] = useState(0);
  const [loadRest, setLoadRest] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const touchX = useRef<number | null>(null);
  const count = banners.length;
  const rtl = locale === "ar";

  useEffect(() => {
    const c = (navigator as Navigator & { connection?: Connection }).connection;
    const lite = !!c?.saveData || /(^|-)2g$/.test(c?.effectiveType ?? "");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (lite) return;
    const start = () => {
      setLoadRest(true);
      setAutoplay(!reduce);
    };
    if (document.readyState === "complete") {
      start();
      return;
    }
    window.addEventListener("load", start, { once: true });
    return () => window.removeEventListener("load", start);
  }, []);

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (count < 2 || !autoplay || paused || hidden) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), INTERVAL_MS);
    return () => clearInterval(timer);
  }, [count, autoplay, paused, hidden]);

  const go = (n: number) => setIndex(((n % count) + count) % count);
  const Prev = rtl ? ChevronRight : ChevronLeft;
  const Next = rtl ? ChevronLeft : ChevronRight;
  // النقاط والأسهم تتبع جهة كلام البانر الظاهر
  const activeAtStart = textAtStart(banners[index]?.textSide ?? "RIGHT", rtl);

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={labels.region}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={(e) => {
        touchX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const x0 = touchX.current;
        touchX.current = null;
        const x1 = e.changedTouches[0]?.clientX;
        if (x0 === null || x1 === undefined || count < 2) return;
        const dx = x1 - x0;
        // السحب باتجاه القراءة يعرض التالي
        if (Math.abs(dx) > 40) go(index + (dx > 0 === rtl ? 1 : -1));
      }}
      className="relative isolate aspect-[4/5] max-h-[560px] w-full overflow-hidden rounded-[14px] bg-forest text-ivory md:aspect-auto md:h-[360px] md:max-h-none"
    >
      {banners.map((b, i) => {
        const active = i === index;
        const showImage = i === 0 || loadRest || active;
        // تصميم بكلامه بلا نسخة جوال: لا يُقص على الجوال (D-152)
        const fitMobile = b.imageHasText && !b.hasMobileImage;
        const atStart = textAtStart(b.textSide, rtl);
        return (
          <div
            key={b.id}
            role="group"
            aria-roledescription="slide"
            aria-label={labels.slide.replace("{n}", String(i + 1)).replace("{total}", String(count))}
            aria-hidden={!active}
            inert={!active}
            className={`absolute inset-0 flex items-end ${atStart ? "" : "md:justify-end"} transition-opacity duration-700 motion-reduce:transition-none ${active ? "opacity-100" : "opacity-0"}`}
          >
            {showImage ? (
              <picture>
                <source media="(max-width: 767px)" srcSet={b.mobileSrc} />
                <img
                  src={b.desktopSrc}
                  alt=""
                  fetchPriority={i === 0 ? "high" : "low"}
                  loading={i === 0 ? "eager" : "lazy"}
                  decoding="async"
                  className={`absolute inset-0 -z-20 size-full ${fitMobile ? "object-contain md:object-cover" : "object-cover"}`}
                />
              </picture>
            ) : null}
            {showImage && fitMobile ? (
              // للبانر الأول بلا تأجيل: تغطي الإطار كله فقد تكون هي «أكبر عنصر» (LCP) — ونفس ملف صورة الجوال
              // eslint-disable-next-line @next/next/no-img-element -- خلفية مموّهة من نفس صورة الجوال (لا تحسين مطلوب)
              <img
                src={b.mobileSrc}
                alt=""
                aria-hidden
                loading={i === 0 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : "low"}
                decoding="async"
                className="absolute inset-0 -z-30 size-full scale-110 object-cover opacity-60 blur-2xl md:hidden"
              />
            ) : null}
            {b.imageHasText ? (
              // التصميم يحمل كلامه وزره: البانر كله رابط، والعنوان لقارئ الشاشة فقط
              <Link href={b.href} tabIndex={active ? undefined : -1} className="absolute inset-0">
                <span className="sr-only">{b.title}</span>
              </Link>
            ) : (
              <>
                {/* تظليل جهة النص (D-155، D-214): أخضر صافٍ خلف الكلام ثم انتقال قصير ينتهي قبل الصورة —
                    الجوال من الأسفل، والكمبيوتر من جهة الكلام الثابتة */}
                <span
                  aria-hidden
                  className="absolute inset-0 -z-10 md:hidden"
                  style={{ backgroundImage: textScrim("to top", 34, 66) }}
                />
                <span
                  aria-hidden
                  className="absolute inset-0 -z-10 hidden md:block"
                  style={{ backgroundImage: textScrim(b.textSide === "LEFT" ? "to right" : "to left", 44, 68) }}
                />
                {/* الشارة في الزاوية العليا من جهة النص، بخلفية داكنة تُقرأ فوق أي صورة */}
                {b.badge ? (
                  <span
                    className={`absolute start-4 top-4 rounded-full border border-ivory/25 bg-forest/75 px-3 py-1 text-xs font-semibold backdrop-blur-sm md:top-5 ${atStart ? "md:start-6" : "md:start-auto md:end-6"}`}
                  >
                    {b.badge}
                  </span>
                ) : null}
                <div className="flex w-full flex-col items-start gap-2.5 px-5 pt-6 pb-12 md:max-w-[56%] md:px-9 md:pb-12">
                  <h2 className="font-display text-3xl leading-tight font-bold text-balance md:text-[40px]">
                    {b.title}
                  </h2>
                  {b.text ? <p className="text-[15px] leading-relaxed text-ivory/85">{b.text}</p> : null}
                  <Link
                    href={b.href}
                    tabIndex={active ? undefined : -1}
                    className="mt-1 inline-flex min-h-11 items-center rounded-[10px] bg-ivory px-6 text-sm font-bold text-forest after:absolute after:inset-0 hover:bg-sand"
                  >
                    {b.cta}
                  </Link>
                </div>
              </>
            )}
          </div>
        );
      })}

      {count > 1 ? (
        <>
          <div
            className={`absolute start-3 bottom-4 z-10 flex ${activeAtStart ? "md:start-7" : "md:start-auto md:end-7"}`}
          >
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                aria-label={labels.slide.replace("{n}", String(i + 1)).replace("{total}", String(count))}
                aria-current={i === index}
                onClick={() => go(i)}
                className="group/dot flex h-6 min-w-6 items-center justify-center px-0.5"
              >
                <span
                  className={`block h-2 rounded-full transition-all ${i === index ? "w-6 bg-ivory" : "w-2 bg-ivory/45 group-hover/dot:bg-ivory/70"}`}
                />
              </button>
            ))}
          </div>
          <div className={`absolute bottom-3 z-10 hidden gap-1.5 md:flex ${activeAtStart ? "end-3.5" : "start-3.5"}`}>
            <button
              type="button"
              aria-label={labels.prev}
              onClick={() => go(index - 1)}
              className="flex size-9 items-center justify-center rounded-full bg-card/85 text-forest hover:bg-card"
            >
              <Prev aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={labels.next}
              onClick={() => go(index + 1)}
              className="flex size-9 items-center justify-center rounded-full bg-card/85 text-forest hover:bg-card"
            >
              <Next aria-hidden className="size-4" />
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
