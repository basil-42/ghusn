import { permissionsAllow } from "@ghusn/core";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";
import { getRoleDef } from "./role-store";

/**
 * الصلاحيات التفصيلية (D-62). كل شاشة وعملية تفحص «صلاحية» وليس اسم الدور،
 * حتى يمكن إضافة أدوار لاحقاً (مغلّف، مندوب) بتعريف صلاحياتها فقط.
 */
export const statements = {
  ...defaultStatements,
  // «dashboard»: بطاقة سعر الصرف في الرئيسية — للمالك فقط (D-133)
  exchangeRate: ["read", "update", "dashboard"],
  margin: ["read", "update"],
  cost: ["read"],
  product: ["read", "create", "update", "delete"],
  category: ["create", "update"],
  supplier: ["read", "create", "update"],
  // «outside»: دُفع من خارج المحل — لا تنقص أي محفظة (المالك، D-143)
  supplierPayment: ["create", "void", "outside"],
  shipment: ["read", "create", "update", "receive"],
  shipmentCost: ["create", "void", "outside"],
  // المخزون (D-111، D-150): «adjust» تسجيل التسوية، «manage» إدارة الجرد (بدء، إعادة عدّ، إلغاء)،
  // «approve»/«approveAll» اعتماد التسويات ونتيجة الجرد — للمالك وحده
  stock: ["read", "adjust", "manage", "approve", "approveAll"],
  price: ["approve"],
  // العروض والتخفيضات (D-212): إنشاؤها وتعديلها وإيقافها
  promotion: ["manage"],
  // «approve»: الإشراف على نقطة البيع (مراجعة فواتير دون اتصال، ورديات الآخرين) — لا موافقات على البيع (D-150)
  pos: ["sell", "approve"],
  sale: ["read"],
  // مرتجع بعد المدة: اعتماد الطلب — للمالك وحده (D-150)
  saleReturn: ["approveLate"],
  settings: ["update"],
  expense: ["read", "create", "void"],
  // «daily»: تقرير إغلاق اليوم — الموظفة تراه بلا تكلفة ولا ربح (D-182)
  report: ["read", "daily"],
  capital: ["update"],
  wallet: ["update"],
  order: ["read", "update", "cancel", "payment"],
  // سجل التدقيق (D-114) — للمالك فقط
  audit: ["read"],
  // العملاء (D-115): القائمة والملف والملاحظات وتعديل الاسم، و«value» للإنفاق والمتوسط والتصدير
  customer: ["read", "update", "value"],
} as const;

export const ac = createAccessControl(statements);

export const roles = {
  // المالك: كل شيء عدا الحذف النهائي (الإيقاف بدل الحذف) وانتحال الحسابات
  OWNER: ac.newRole({
    user: ["create", "list", "set-role", "ban", "set-password", "get", "update"],
    session: ["list", "revoke"],
    exchangeRate: ["read", "update", "dashboard"],
    margin: ["read", "update"],
    cost: ["read"],
    product: ["read", "create", "update", "delete"],
    category: ["create", "update"],
    supplier: ["read", "create", "update"],
    supplierPayment: ["create", "void", "outside"],
    shipment: ["read", "create", "update", "receive"],
    shipmentCost: ["create", "void", "outside"],
    stock: ["read", "adjust", "manage", "approve", "approveAll"],
    price: ["approve"],
    promotion: ["manage"],
    pos: ["sell", "approve"],
    sale: ["read"],
    saleReturn: ["approveLate"],
    settings: ["update"],
    expense: ["read", "create", "void"],
    report: ["read", "daily"],
    capital: ["update"],
    // المحافظ: الأرصدة والتحويلات والتسويات — للمالك فقط (D-86)
    wallet: ["update"],
    order: ["read", "update", "cancel", "payment"],
    audit: ["read"],
    customer: ["read", "update", "value"],
  }),
  // المديرة: سعر الصرف والهوامش (D-29) وترى التكاليف، وتدير الكتالوج (D-69)
  MANAGER: ac.newRole({
    exchangeRate: ["read", "update"],
    margin: ["read", "update"],
    cost: ["read"],
    product: ["read", "create", "update", "delete"],
    category: ["create", "update"],
    supplier: ["read", "create", "update"],
    supplierPayment: ["create", "void"],
    shipment: ["read", "create", "update", "receive"],
    shipmentCost: ["create", "void"],
    // تسجّل التسويات وتدير الجرد، والاعتماد للمالك وحده (D-150)
    stock: ["read", "adjust", "manage"],
    price: ["approve"],
    pos: ["sell", "approve"],
    sale: ["read"],
    expense: ["read", "create", "void"],
    report: ["read", "daily"],
    // طلبات المتجر: التجهيز والتسليم والإلغاء (D-88)
    order: ["read", "update", "cancel", "payment"],
    customer: ["read", "update", "value"],
  }),
  // الموظفة: ترى سعر الصرف فقط، ولا ترى التكاليف ولا الهوامش (system-design §4.9)
  STAFF: ac.newRole({
    exchangeRate: ["read"],
    product: ["read"],
    // تسجّل التسوية وتنتظر الاعتماد (D-111)
    stock: ["read", "adjust"],
    // تبيع وتخصم حتى الحد وتفتح ورديتها وتغلقها (D-80)
    pos: ["sell"],
    // مصاريف الأقسام المسموحة لها فقط، من درج الوردية وحتى الحد (D-83)
    expense: ["create"],
    // إغلاق اليوم بلا تكلفة ولا ربح (D-182)
    report: ["daily"],
    // تجهّز الطلبات وتسلّمها؛ الإلغاء للمديرة والمالك
    order: ["read", "update"],
    // ترى العميل وتضيف الملاحظات — بلا مبالغ الإنفاق (D-115)
    customer: ["read", "update"],
  }),
};

export type RoleName = keyof typeof roles;

export type Permissions = { [K in keyof typeof statements]?: (typeof statements)[K][number][] };

/** اسم دور المالك في الواجهة. الأدوار الأخرى يسمّيها المالك (D-194). */
export const OWNER_LABEL = "المالك";

/**
 * هل يملك صاحب مفتاح الوصول هذه الصلاحيات؟ (فحص محلي بلا قاعدة بيانات)
 * المفتاح «OWNER» أو معرّف دور مخصّص (D-194) — كما في session.user.role بعد getSession.
 * MANAGER/STAFF القديمان لم يعودا مفاتيح: صلاحيات غير المالك من دوره المخصّص فقط.
 */
export function roleCan(role: unknown, permissions: Permissions): boolean {
  if (role === "OWNER") return roles.OWNER.authorize(permissions).success;
  if (typeof role !== "string") return false;
  const def = getRoleDef(role);
  return def ? permissionsAllow(def.permissions, permissions) : false;
}

/** اسم الدور للعرض. */
export function roleLabel(role: unknown): string {
  if (role === "OWNER") return OWNER_LABEL;
  return (typeof role === "string" && getRoleDef(role)?.name) || "بلا دور";
}
