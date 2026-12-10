import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";
import { roleCan } from "./permissions";
import { accessKey, loadRoles } from "./roles";

/**
 * طبقة الوصول (DAL): الفحص الحقيقي للجلسة من قاعدة البيانات.
 * proxy.ts يفحص الكوكي فقط (فحص متفائل)؛ كل صفحة وعملية محمية تستدعي هذه الدوال.
 */
export const getSession = cache(async () => {
  // الكوكيز من cookies() لا من ترويسة الطلب: بعد عملية تستبدل الجلسة (تفعيل التحقق بخطوتين D-198) يُعاد عرض
  // الصفحة في نفس الطلب، وcookies() وحدها تحمل الكوكي الجديد
  const h = new Headers(await headers());
  h.set("cookie", (await cookies()).toString());
  const session = await auth.api.getSession({ headers: h });
  if (!session) return session;
  // الأدوار المخصّصة في الذاكرة قبل أي فحص، و«role» يصير مفتاح الوصول: OWNER أو معرّف الدور (D-194)
  await loadRoles();
  session.user.role = accessKey(session.user);
  return session;
});

/**
 * الجلسة لروابط التحميل (Route Handlers: تصدير، مرفقات، PDF): مثل getSession لكن حساب كلمة سره مؤقتة
 * لا يُعدّ مسجّلاً حتى يغيّرها (D-200) — كما تفعل requireSession للصفحات وapiSession لواجهات API.
 */
export async function routeSession() {
  const session = await getSession();
  if (!session || session.user.mustChangePassword) return null;
  return session;
}

/** صفحة تغيير كلمة السر الإجباري (D-200) — لا تُفتح غيرها حتى تُغيَّر. */
export const CHANGE_PASSWORD_PATH = "/login/password";

export async function requireSession() {
  const session = await getSession();
  if (!session) redirect("/login");
  // كلمة سر عيّنها المالك: لا شيء قبل اختيار كلمة سر خاصة (D-200)
  if (session.user.mustChangePassword) redirect(CHANGE_PASSWORD_PATH);
  return session;
}

export async function requirePermission(permissions: Parameters<typeof roleCan>[1]) {
  const session = await requireSession();
  // بلا صلاحية ← لوحة الإدارة الرئيسية (لا نكشف وجود الصفحة)
  if (!roleCan(session.user.role, permissions)) redirect("/admin");
  return session;
}
