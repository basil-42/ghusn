"use client";

import { useSyncExternalStore } from "react";
import type { NavCount, NavCounts } from "@/lib/admin-nav-model";

/**
 * أرقام «يحتاج إجراء» على القائمة (D-172؛ كانت «طلبات المتجر» وحدها — D-109): يحدّثها استطلاع الجرس كل
 * 30 ثانية، وتقرؤها القائمة الجانبية والتبويبات والشريط السفلي.
 */
let counts: NavCounts = {};
const listeners = new Set<() => void>();

export function setNavCounts(next: NavCounts) {
  if (JSON.stringify(next) === JSON.stringify(counts)) return;
  counts = next;
  for (const l of listeners) l();
}

const EMPTY: NavCounts = {};

export function useNavCounts(): NavCounts {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => counts,
    () => EMPTY,
  );
}

/** مجموع أرقام عدة مفاتيح (زر «المزيد» على الجوال): عاجل إن كان أيٌّ منها عاجلاً. */
export function sumCounts(all: NavCounts, keys: string[]): NavCount | null {
  let n = 0;
  let urgent = false;
  for (const k of keys) {
    const c = all[k];
    if (!c) continue;
    n += c.flag ? 0 : c.n;
    urgent ||= c.urgent;
  }
  return n > 0 || urgent ? { n, urgent, flag: n === 0 } : null;
}
