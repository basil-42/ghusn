"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useHydrated } from "@/components/store/cart-store";
import { HOLD_KEY, type StoredHold } from "@/app/[locale]/o/[token]/pay-step";
import { Price } from "@/components/store/price";
import { Link, usePathname } from "@/i18n/navigation";

/**
 * «لديك طلب لم يكتمل» (D-187): العميل بدأ الدفع وخرج قبل إرفاق الإشعار — يظهر أعلى المتجر من نفس الجهاز
 * حتى ينتهي الحجز. لا يظهر في إتمام الطلب ولا في رابط الطلب نفسه.
 */
function readHold(): StoredHold | null {
  try {
    const raw = localStorage.getItem(HOLD_KEY);
    return raw ? (JSON.parse(raw) as StoredHold) : null;
  } catch {
    return null;
  }
}

export function HoldBanner({ locale }: { locale: string }) {
  const t = useTranslations("pay");
  const pathname = usePathname();
  const hydrated = useHydrated();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const hold = hydrated ? readHold() : null;

  if (!hold || pathname.startsWith("/checkout") || pathname.startsWith("/o/")) return null;
  const left = new Date(hold.holdUntil).getTime() - now;
  if (left <= 0) return null;
  return (
    <div className="bg-forest text-ivory">
      <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-4 py-2.5 text-sm md:px-6">
        <span className="min-w-0">
          {t("bannerText", { minutes: Math.ceil(left / 60_000) })} ·{" "}
          <Price value={hold.totalSdg} locale={locale} className="font-bold" />
        </span>
        <Link
          href={`/o/${hold.token}`}
          className="shrink-0 rounded-full bg-ivory px-3 py-1 font-bold text-forest hover:bg-sand"
        >
          {t("bannerCta")}
        </Link>
      </div>
    </div>
  );
}
