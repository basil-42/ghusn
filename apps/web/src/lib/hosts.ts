/**
 * نطاق الإدارة (D-197): حين يُضبط ADMIN_HOST (مثل admin.ghusn.store) تعمل الإدارة ونقطة البيع والدخول
 * عليه وحده، وتختفي من نطاق المتجر (404 بلا تحويل). بلا ADMIN_HOST كل شيء كما كان — المتغير هو مفتاح التحويل.
 * النطاقات الأخرى (الطلب الداخلي لملفات PDF من 127.0.0.1، والتطوير المحلي) لا تتأثر.
 */
export type HostKind = "store" | "admin" | "other";

const clean = (host: string) => host.trim().toLowerCase().split(":")[0] ?? "";

export function adminHost(): string | null {
  const h = process.env.ADMIN_HOST?.trim();
  return h ? clean(h) : null;
}

export function hostKind(rawHost: string | null): HostKind {
  const admin = adminHost();
  if (!admin || !rawHost) return "other";
  const host = clean(rawHost);
  if (host === admin) return "admin";
  let store: string | null = null;
  try {
    store = process.env.APP_URL ? new URL(process.env.APP_URL).hostname.toLowerCase() : null;
  } catch {
    store = null;
  }
  if (store && (host === store || host === `www.${store}` || `www.${host}` === store)) return "store";
  return "other";
}

/** واجهات الإدارة: الصفحات وواجهات API الخاصة بها. */
const ADMIN_ONLY = [
  "/admin",
  "/pos",
  "/print",
  "/login",
  "/api/v1/pos",
  "/api/v1/notifications",
  "/api/v1/push",
  "/api/v1/search/global",
];
/** مشتركة بين النطاقين: الدخول، والصحة، وصفحات PDF الموقّعة وروابط الكشوف (D-130). */
const SHARED = ["/api/auth", "/api/health", "/doc", "/d"];

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

export const isAdminOnlyPath = (pathname: string) => ADMIN_ONLY.some((b) => under(pathname, b));
export const isSharedPath = (pathname: string) => SHARED.some((b) => under(pathname, b));

/** رابط المتجر من الإدارة (عرض المتجر، معاينة البانرات): مطلق حين تكون الإدارة على نطاقها. */
export function storeHref(path = "/"): string {
  if (!adminHost()) return path;
  return `${(process.env.APP_URL ?? "").replace(/\/$/, "")}${path}`;
}
