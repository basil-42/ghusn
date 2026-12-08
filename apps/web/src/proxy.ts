import { getSessionCookie } from "better-auth/cookies";
import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { hostKind, isAdminOnlyPath, isSharedPath } from "./lib/hosts";
import { pageSecurityHeaders } from "./lib/security-headers";

const intl = createMiddleware(routing);

/** مسارات التشغيل (عربية دائماً، لا تمر بتوجيه اللغات). */
const PROTECTED = ["/admin", "/print", "/pos"];
/** /doc: صفحات تُحوَّل PDF داخل الخادم، و/d: روابط الكشوف المرسلة — كلاهما برمز موقّع لا بكوكي (D-130). */
const OPS = [...PROTECTED, "/login", "/doc", "/d"];
const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/**
 * - الإدارة ونقطة البيع والطباعة: فحص متفائل — من لا يملك كوكي جلسة يُحوَّل لصفحة الدخول. ليس خط
 *   الدفاع الوحيد؛ الصفحات تتحقق من الجلسة فعلياً عبر lib/auth/session.ts.
 * - المتجر: توجيه اللغات (next-intl) — العربية بلا بادئة، والإنجليزية تحت /en.
 * - كل الصفحات: رؤوس الحماية (D-110).
 */
export default function proxy(request: NextRequest) {
  const split = byHost(request);
  if (split) return split;
  // واجهات API كانت خارج هذا الملف قبل D-197 — تمر كما هي
  if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.next();
  return withSecurityHeaders(route(request));
}

/**
 * نطاق الإدارة (D-197، lib/hosts.ts): على نطاق المتجر لا وجود للإدارة ونقطة البيع والدخول (404 بلا تحويل)؛
 * على نطاق الإدارة: «/» ← لوحة الإدارة، وصفحات المتجر ← نطاق المتجر.
 */
function byHost(request: NextRequest): NextResponse | null {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const kind = hostKind(host);
  if (kind === "other") return null;
  const { pathname, search } = request.nextUrl;
  if (kind === "store") {
    if (!isAdminOnlyPath(pathname)) return null;
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    // صفحة «غير موجودة» بقالب المتجر (D-197): مسار عربي لا يطابق شيئاً ← [locale]/[...rest]
    return withSecurityHeaders(NextResponse.rewrite(new URL("/ar/__not-found", request.url)));
  }
  if (isAdminOnlyPath(pathname) || isSharedPath(pathname)) return null;
  if (pathname === "/") {
    // مطلق من النطاق العام — request.url قد يحمل العنوان الداخلي خلف الوكيل
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    return NextResponse.redirect(`${proto}://${host}/admin`);
  }
  const store = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return store ? NextResponse.redirect(`${store}${pathname}${search}`) : null;
}

function route(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (PROTECTED.some((base) => under(pathname, base))) {
    if (!getSessionCookie(request)) return NextResponse.redirect(new URL("/login", request.url));
    return NextResponse.next();
  }
  if (OPS.some((base) => under(pathname, base))) return NextResponse.next();
  return intl(request);
}

/** سياسة المحتوى وHSTS لكل صفحة (D-110) — تُحسب من البيئة عند التشغيل. */
function withSecurityHeaders(res: NextResponse): NextResponse {
  for (const [name, value] of pageSecurityHeaders()) res.headers.set(name, value);
  return res;
}

export const config = {
  // كل شيء عدا الملفات الثابتة والوسائط وملفات لها امتداد (sw.js، الصور…). الـ API يمر لفصل النطاقات فقط (D-197)
  matcher: ["/((?!_next|_vercel|media|brand|.*\\..*).*)"],
};
