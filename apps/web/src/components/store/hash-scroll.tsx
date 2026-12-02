"use client";

import { useEffect } from "react";

/**
 * يمرّر إلى العنصر المذكور في الرابط (#occasions) بعد ظهور المحتوى — الصفحة تصل بعد هيكل التحميل،
 * فلا يجد المتصفح العنصر وقت قراءة الرابط (مسار التنقل في صفحة المناسبة، D-171).
 */
export function HashScroll() {
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, []);
  return null;
}
