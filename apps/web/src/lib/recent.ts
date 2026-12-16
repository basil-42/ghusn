/**
 * «آخر ما فتحته» (D-121، D-209): على جهاز المستخدم فقط (localStorage). يُسجَّل من البحث الشامل ومن فتح
 * صفحة طلب أو منتج مباشرة، ويظهر في البحث قبل الكتابة.
 */
export interface Recent {
  href: string;
  title: string;
  sub?: string;
}

const RECENT_KEY = "ghusn_recent_search";
const RECENT_MAX = 6;

export function readRecent(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? (v as Recent[]).filter((r) => typeof r?.href === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function saveRecent(item: Recent) {
  try {
    const next = [item, ...readRecent().filter((r) => r.href !== item.href)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // التخزين المحلي غير متاح (نافذة خاصة) — «آخر ما فتحته» ميزة إضافية فقط
  }
}
