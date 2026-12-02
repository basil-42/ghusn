"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Phase = "idle" | "loading" | "done";

/**
 * شريط التنقل الذهبي أعلى المتجر (D-167): يبدأ لحظة الضغط على رابط داخلي، ويكتمل عند وصول محتوى الصفحة
 * الجديدة — الرابط يتغيّر لحظة ظهور هيكل التحميل، فننتظر حتى يختفي الهيكل (`data-skeleton`).
 * لا يظهر لروابط تفتح في نافذة جديدة أو لنفس الصفحة، ويختفي وحده بعد 12 ثانية إن لم تصل الصفحة.
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [phase, setPhase] = useState<Phase>("idle");
  const [arrived, setArrived] = useState(false);
  const safety = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setArrived(false);
      setPhase("loading");
      if (safety.current) clearTimeout(safety.current);
      safety.current = setTimeout(() => setPhase("idle"), 12_000);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // تغيّر الرابط (المقارنة أثناء العرض بدل setState داخل effect)
  const key = `${pathname}?${search}`;
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setArrived(true);
  }

  // وصل الرابط الجديد: انتظر اختفاء هيكل التحميل إن وُجد، ثم أكمل الشريط
  useEffect(() => {
    if (phase !== "loading" || !arrived) return;
    const finish = () => {
      if (safety.current) clearTimeout(safety.current);
      setPhase("done");
    };
    if (!document.querySelector("[data-skeleton]")) {
      finish();
      return;
    }
    const observer = new MutationObserver(() => {
      if (document.querySelector("[data-skeleton]")) return;
      observer.disconnect();
      finish();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [phase, arrived]);

  useEffect(() => {
    if (phase !== "done") return;
    const t = setTimeout(() => setPhase("idle"), 350);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === "idle") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px]">
      <div
        className={`h-full origin-[left_center] bg-linear-to-r from-gold to-sand rtl:origin-[right_center] ${
          phase === "loading"
            ? "animate-[nav-progress_8s_cubic-bezier(0.1,0.7,0.2,1)_forwards] motion-reduce:animate-none motion-reduce:scale-x-[0.6]"
            : "scale-x-100 opacity-0 transition-[transform,opacity] duration-300"
        }`}
      />
    </div>
  );
}
