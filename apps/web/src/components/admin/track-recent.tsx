"use client";

import { useEffect } from "react";
import { saveRecent } from "@/lib/recent";

/** يسجّل السجل المفتوح في «آخر ما فتحته» (D-209) — بلا عرض. */
export function TrackRecent({ href, title, sub }: { href: string; title: string; sub?: string }) {
  useEffect(() => {
    saveRecent({ href, title, sub });
  }, [href, title, sub]);
  return null;
}
