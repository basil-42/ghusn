"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { plainKey } from "@/lib/shortcuts";

/**
 * التنقل بين سجلات قائمة من صفحة السجل (D-210): J التالي، K السابق، Esc رجوع للقائمة — من لوحة المفاتيح فقط.
 * السابق/التالي يستبدلان الصفحة في السجل (replace) فيعود «رجوع» المتصفح للقائمة مباشرة.
 */
export function RecordKeys({
  backHref,
  nextHref,
  prevHref,
}: {
  backHref: string;
  nextHref: string | null;
  prevHref: string | null;
}) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // نافذة مفتوحة (تأكيد، بحث) تأخذ Esc والأسهم لنفسها
      if (document.querySelector("dialog[open], [role=dialog][aria-modal=true]")) return;
      const k = plainKey(e);
      if (k === "Escape") {
        e.preventDefault();
        router.push(backHref);
        return;
      }
      const to = k === "j" ? nextHref : k === "k" ? prevHref : null;
      if (!to) return;
      e.preventDefault();
      router.replace(to);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [backHref, nextHref, prevHref, router]);
  return null;
}
