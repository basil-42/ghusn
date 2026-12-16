"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { plainKey } from "@/lib/shortcuts";

/** العرض المقسوم (D-209): J التالي، K السابق، Esc يغلق اللوحة — من لوحة المفاتيح فقط. */
export function SplitKeys({
  closeHref,
  nextHref,
  prevHref,
}: {
  closeHref: string;
  nextHref: string | null;
  prevHref: string | null;
}) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // نافذة مفتوحة (تأكيد، بحث) تأخذ Esc والأسهم لنفسها
      if (document.querySelector("dialog[open], [role=dialog][aria-modal=true]")) return;
      const k = plainKey(e);
      const to = k === "j" ? nextHref : k === "k" ? prevHref : k === "Escape" ? closeHref : null;
      if (!to) return;
      e.preventDefault();
      router.push(to, { scroll: false });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [closeHref, nextHref, prevHref, router]);
  return null;
}
