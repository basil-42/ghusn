"use client";

import { useSyncExternalStore } from "react";

/**
 * «التالي تلقائياً» (D-209): في العرض المقسوم، بعد إجراء على طلب يُفتح الطلب التالي في نفس العرض.
 * التفضيل على جهاز المستخدم (افتراضياً مفعّل).
 */
const KEY = "ghusn_auto_next";
const listeners = new Set<() => void>();

export function autoNextEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

function setAutoNext(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // التخزين غير متاح — يبقى الافتراضي
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function AutoNextToggle({ hasNext }: { hasNext: boolean }) {
  const on = useSyncExternalStore(subscribe, autoNextEnabled, () => true);
  return (
    <label className="flex min-h-9 items-center gap-2 text-sm text-muted-foreground">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => setAutoNext(e.target.checked)}
        className="size-4 accent-forest"
      />
      بعد الإجراء افتحي الطلب التالي في هذا العرض{hasNext ? "" : " (هذا آخر طلب)"}
    </label>
  );
}
