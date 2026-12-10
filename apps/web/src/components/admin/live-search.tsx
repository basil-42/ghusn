"use client";

import { X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Input } from "@/components/ui/input";

const DEBOUNCE_MS = 300;
const MIN_CHARS = 2;

/**
 * البحث الفوري (D-202): النتائج تتحدث بعد ثلث ثانية من آخر حرف (من حرفين)، بلا زر. Enter يبحث فوراً
 * ويضيف `go=1`: الخادم يفتح المنتج مباشرة إن كان النص باركوداً مسجّلاً — وهو ما يفعله قارئ الباركود
 * (يكتب الأرقام بسرعة ثم Enter، فلا ينطلق البحث الفوري في منتصف المسح). الكتابة اليدوية بلا Enter تبحث فقط.
 */
export function LiveSearch({
  initial,
  placeholder = "ابحثي بالاسم أو الباركود أو SKU",
}: {
  initial: string;
  placeholder?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [value, setValue] = useState(initial);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const last = useRef(initial.trim());

  // تغيّر البحث من خارج الخانة (رابط فلتر، رجوع) ← الخانة تتبعه ما لم تكن المستخدمة تكتب فيها
  useEffect(() => {
    if (document.activeElement !== input.current) setValue(initial);
    last.current = initial.trim();
  }, [initial]);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  function go(q: string, open = false) {
    const form = input.current?.form;
    const params = new URLSearchParams();
    if (form) {
      for (const [k, v] of new FormData(form)) {
        if (k !== "q" && k !== "go" && typeof v === "string" && v) params.set(k, v);
      }
    }
    if (q) params.set("q", q);
    if (open && q) params.set("go", "1");
    // «الأحدث» افتراضي — لا داعي له في الرابط
    if (params.get("sort") === "new") params.delete("sort");
    last.current = q;
    const qs = params.toString();
    startTransition(() => router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false }));
  }

  function onChange(next: string) {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    const q = next.trim();
    if (q.length > 0 && q.length < MIN_CHARS) return;
    if (q === last.current) return;
    timer.current = setTimeout(() => go(q), DEBOUNCE_MS);
  }

  return (
    <div className="relative min-w-0 flex-1">
      <Input
        ref={input}
        name="q"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (timer.current) clearTimeout(timer.current);
          go(value.trim(), true);
        }}
        placeholder={placeholder}
        aria-label="بحث"
        aria-busy={pending || undefined}
        autoComplete="off"
        enterKeyHint="search"
        className="w-full pe-10"
      />
      {value ? (
        <button
          type="button"
          aria-label="مسح البحث"
          onClick={() => {
            if (timer.current) clearTimeout(timer.current);
            setValue("");
            go("");
            input.current?.focus();
          }}
          className="absolute inset-y-0 end-0 flex w-10 items-center justify-center text-muted-foreground hover:text-forest"
        >
          <X aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
