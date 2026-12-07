/**
 * الأدوار المخصّصة في الذاكرة (D-194) — بلا قاعدة بيانات هنا حتى يبقى فحص الصلاحية متزامناً (roleCan).
 * تُملأ من lib/auth/roles.ts قبل أي فحص (getSession وجامع مستلمي الإشعارات)، وتُعاد قراءتها متى تغيّرت
 * بصمة الأدوار في قاعدة البيانات — فحفظ دور يسري فوراً على كل الطلبات.
 */
export interface RoleDef {
  id: string;
  name: string;
  description: string | null;
  items: string[];
  permissions: Record<string, string[]>;
  maxDiscountPercent: number;
  expenseLimitSdg: number;
  expenseCategoryIds: string[];
}

// على globalThis: Next يحمّل الوحدات أكثر من مرة (الصفحات، الإجراءات، مسارات API) في نفس العملية
const store = globalThis as typeof globalThis & { __ghusnRoles?: { defs: Map<string, RoleDef>; signature: string } };

export function setRoleDefs(defs: RoleDef[], signature: string) {
  store.__ghusnRoles = { defs: new Map(defs.map((d) => [d.id, d])), signature };
}

export function clearRoleDefs() {
  store.__ghusnRoles = undefined;
}

/** بصمة النسخة المحمّلة (العدد + آخر تعديل) — تُقارن ببصمة قاعدة البيانات مع كل طلب. */
export function loadedSignature(): string | null {
  return store.__ghusnRoles?.signature ?? null;
}

export function getRoleDef(id: string): RoleDef | undefined {
  return store.__ghusnRoles?.defs.get(id);
}

export function allRoleDefs(): RoleDef[] {
  return store.__ghusnRoles ? [...store.__ghusnRoles.defs.values()] : [];
}
