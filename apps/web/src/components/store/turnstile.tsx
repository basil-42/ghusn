"use client";

import Script from "next/script";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileHandle {
  /** رمز جديد بعد محاولة فاشلة — كل رمز يُستخدم مرة واحدة. */
  reset: () => void;
}

/**
 * ويدجت Cloudflare Turnstile (D-186) — «Managed»: غالباً بلا أي ضغطة، وأحياناً مربع «تحقق».
 * يُحمَّل السكربت في صفحة إتمام الطلب فقط، والرمز يُرسل مع الطلب ويُتحقق منه في الخادم.
 */
export function Turnstile({
  siteKey,
  action,
  locale,
  onToken,
  ref,
}: {
  siteKey: string;
  action: string;
  locale: string;
  onToken: (token: string | null) => void;
  ref?: Ref<TurnstileHandle>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [loaded, setLoaded] = useState(() => typeof window !== "undefined" && !!window.turnstile);
  const cb = useRef(onToken);
  useEffect(() => {
    cb.current = onToken;
  }, [onToken]);

  useImperativeHandle(ref, () => ({
    reset: () => {
      cb.current(null);
      if (widget.current && window.turnstile) window.turnstile.reset(widget.current);
    },
  }));

  useEffect(() => {
    if (!loaded || !box.current || !window.turnstile || widget.current) return;
    widget.current = window.turnstile.render(box.current, {
      sitekey: siteKey,
      action,
      language: locale === "en" ? "en" : "ar",
      theme: "light",
      size: "flexible",
      callback: (t: string) => cb.current(t),
      "expired-callback": () => cb.current(null),
      "error-callback": () => cb.current(null),
    });
    return () => {
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [loaded, siteKey, action, locale]);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setLoaded(true)}
      />
      <div ref={box} className="min-h-[65px]" />
    </>
  );
}
