/**
 * بنود الصلاحيات التي يختارها المالك عند إنشاء دور (D-194). كل بند يمنح صلاحية أو أكثر من صلاحيات
 * النظام (resource → actions)، وقد يحتاج بنوداً أخرى تُفعَّل معه تلقائياً.
 *
 * ما ليس هنا للمالك وحده دائماً ولا يُمنح لأي دور: المستخدمون والأدوار، المحافظ ورأس المال، الإعدادات،
 * سجل التدقيق، اعتماد تسويات المخزون ونتيجة الجرد، المرتجع بعد المدة، الدفع من خارج المحل،
 * وبطاقة سعر الصرف في الرئيسية.
 */

export type Grants = Readonly<Record<string, readonly string[]>>;

export interface RoleItem {
  key: string;
  group: RoleGroup;
  label: string;
  hint: string;
  grants: Grants;
  /** بنود تُفعَّل معه تلقائياً (مثل «العرض» قبل «التعديل») */
  requires?: readonly string[];
  /** يكشف أرقاماً مالية أو يعتمد مالاً — علامة «حساس» */
  sensitive?: boolean;
}

export const ROLE_GROUPS = ["pos", "orders", "products", "stock", "purchasing", "finance", "reports"] as const;
export type RoleGroup = (typeof ROLE_GROUPS)[number];

export const ROLE_GROUP_LABELS: Record<RoleGroup, string> = {
  pos: "نقطة البيع",
  orders: "طلبات المتجر",
  products: "المنتجات",
  stock: "المخزون",
  purchasing: "المشتريات",
  finance: "المالية",
  reports: "التقارير والعملاء",
};

export const ROLE_ITEMS: readonly RoleItem[] = [
  {
    key: "pos.sell",
    group: "pos",
    label: "البيع",
    hint: "فتح الوردية والبيع والخصم حتى الحد",
    grants: { pos: ["sell"] },
  },
  {
    key: "pos.approve",
    group: "pos",
    label: "الإشراف على نقطة البيع",
    hint: "مراجعة فواتير دون اتصال وورديات الأخريات",
    grants: { pos: ["approve"] },
  },
  { key: "sale.read", group: "pos", label: "سجل المبيعات", hint: "كل الفواتير والمرتجعات", grants: { sale: ["read"] } },

  { key: "order.read", group: "orders", label: "العرض", hint: "قائمة الطلبات وتفاصيلها", grants: { order: ["read"] } },
  {
    key: "order.update",
    group: "orders",
    label: "التجهيز والتسليم",
    hint: "تغيير حالة الطلب حتى التسليم",
    grants: { order: ["update"] },
    requires: ["order.read"],
  },
  {
    key: "order.cancel",
    group: "orders",
    label: "الإلغاء",
    hint: "إلغاء الطلب مع السبب",
    grants: { order: ["cancel"] },
    requires: ["order.read"],
  },
  {
    key: "order.payment",
    group: "orders",
    label: "اعتماد الدفع",
    hint: "مطابقة إشعار بنكك وتأكيد الطلب",
    grants: { order: ["payment"] },
    requires: ["order.read"],
    sensitive: true,
  },

  {
    key: "product.read",
    group: "products",
    label: "العرض",
    hint: "البحث والباركود والمخزون المتاح",
    grants: { product: ["read"] },
  },
  {
    key: "product.edit",
    group: "products",
    label: "الإضافة والتعديل",
    hint: "الاسم والصور والمقاسات والباركود",
    grants: { product: ["create", "update"] },
    requires: ["product.read"],
  },
  {
    key: "product.archive",
    group: "products",
    label: "الأرشفة",
    hint: "إخفاء المنتج نهائياً من القوائم",
    grants: { product: ["delete"] },
    requires: ["product.read"],
  },
  {
    key: "category.edit",
    group: "products",
    label: "الأقسام",
    hint: "إضافة الأقسام وتعديلها",
    grants: { category: ["create", "update"] },
  },
  {
    key: "price.approve",
    group: "products",
    label: "اعتماد الأسعار",
    hint: "الموافقة على السعر المقترح",
    grants: { price: ["approve"] },
    requires: ["product.read"],
    sensitive: true,
  },
  {
    key: "promotion",
    group: "products",
    label: "العروض والتخفيضات",
    hint: "إنشاء العروض وتعديلها وإيقافها — تغيّر أسعار البيع",
    grants: { promotion: ["manage"] },
    requires: ["product.read"],
    sensitive: true,
  },

  { key: "stock.read", group: "stock", label: "العرض", hint: "الكميات وحركة المخزون", grants: { stock: ["read"] } },
  {
    key: "stock.adjust",
    group: "stock",
    label: "تسجيل التسوية",
    hint: "تالف أو مفقود أو زيادة — تنتظر اعتماد المالك",
    grants: { stock: ["adjust"] },
    requires: ["stock.read"],
  },
  {
    key: "stock.manage",
    group: "stock",
    label: "إدارة الجرد",
    hint: "بدء الجرد وإعادة العدّ والإلغاء",
    grants: { stock: ["manage"] },
    requires: ["stock.read"],
  },

  {
    key: "supplier.read",
    group: "purchasing",
    label: "عرض الموردين",
    hint: "قائمة الموردين وكشوف حساباتهم",
    grants: { supplier: ["read"] },
  },
  {
    key: "supplier.edit",
    group: "purchasing",
    label: "إضافة الموردين وتعديلهم",
    hint: "بيانات المورد",
    grants: { supplier: ["create", "update"] },
    requires: ["supplier.read"],
  },
  {
    key: "supplierPayment",
    group: "purchasing",
    label: "دفعات الموردين",
    hint: "تسجيل دفعة لمورد وإلغاؤها",
    grants: { supplierPayment: ["create", "void"] },
    requires: ["supplier.read"],
    sensitive: true,
  },
  {
    key: "shipment.read",
    group: "purchasing",
    label: "عرض الشحنات",
    hint: "الشحنات وتكلفتها",
    grants: { shipment: ["read"] },
    requires: ["cost.read"],
  },
  {
    key: "shipment.edit",
    group: "purchasing",
    label: "إنشاء الشحنات وتعديلها",
    hint: "الأصناف والكميات وأسعار الشراء",
    grants: { shipment: ["create", "update"] },
    requires: ["shipment.read"],
  },
  {
    key: "shipment.receive",
    group: "purchasing",
    label: "استلام الشحنات",
    hint: "إدخال الكميات المستلمة للمخزون",
    grants: { shipment: ["receive"] },
    requires: ["shipment.read"],
  },
  {
    key: "shipmentCost",
    group: "purchasing",
    label: "تكاليف الشحن",
    hint: "تسجيل تكاليف الشحنة وإلغاؤها",
    grants: { shipmentCost: ["create", "void"] },
    requires: ["shipment.read"],
    sensitive: true,
  },

  {
    key: "cost.read",
    group: "finance",
    label: "رؤية التكاليف والأرباح",
    hint: "تكلفة الوحدة والربح في كل الشاشات",
    grants: { cost: ["read"] },
    sensitive: true,
  },
  {
    key: "margin",
    group: "finance",
    label: "الهوامش",
    hint: "عرض هامش الربح وتعديله",
    grants: { margin: ["read", "update"] },
    requires: ["cost.read"],
    sensitive: true,
  },
  {
    key: "exchangeRate.read",
    group: "finance",
    label: "عرض سعر الصرف",
    hint: "سعر اليوم في الشاشات",
    grants: { exchangeRate: ["read"] },
  },
  {
    key: "exchangeRate.update",
    group: "finance",
    label: "تعديل سعر الصرف",
    hint: "تسجيل سعر الصرف اليومي",
    grants: { exchangeRate: ["update"] },
    requires: ["exchangeRate.read"],
    sensitive: true,
  },
  {
    key: "expense.create",
    group: "finance",
    label: "تسجيل مصروف",
    hint: "من درج الوردية، حتى الحد وفي الأقسام المسموحة",
    grants: { expense: ["create"] },
  },
  {
    key: "expense.manage",
    group: "finance",
    label: "إدارة كل المصاريف",
    hint: "عرض كل المصاريف وإلغاؤها، ومن أي محفظة بلا حد",
    grants: { expense: ["read", "void"] },
    requires: ["expense.create"],
    sensitive: true,
  },

  {
    key: "report.daily",
    group: "reports",
    label: "إغلاق اليوم",
    hint: "تقرير اليوم بلا تكلفة ولا ربح",
    grants: { report: ["daily"] },
  },
  {
    key: "report.read",
    group: "reports",
    label: "كل التقارير",
    hint: "الأرباح والمخزون والقنوات والعملاء",
    grants: { report: ["read"] },
    requires: ["report.daily", "cost.read"],
    sensitive: true,
  },
  {
    key: "customer",
    group: "reports",
    label: "العملاء",
    hint: "العرض والملاحظات وتعديل الاسم",
    grants: { customer: ["read", "update"] },
  },
  {
    key: "customer.value",
    group: "reports",
    label: "قيمة إنفاق العملاء",
    hint: "الإنفاق والمتوسط والتصدير",
    grants: { customer: ["value"] },
    requires: ["customer"],
    sensitive: true,
  },
];

const BY_KEY = new Map(ROLE_ITEMS.map((i) => [i.key, i]));

export function isRoleItemKey(key: string): boolean {
  return BY_KEY.has(key);
}

/** البنود المختارة مع كل ما تحتاجه (متعدٍّ)، بلا مفاتيح غير معروفة، بترتيب الكتالوج. */
export function expandRoleItems(keys: readonly string[]): string[] {
  const out = new Set<string>();
  const visit = (k: string) => {
    const item = BY_KEY.get(k);
    if (!item || out.has(k)) return;
    out.add(k);
    for (const r of item.requires ?? []) visit(r);
  };
  for (const k of keys) visit(k);
  return ROLE_ITEMS.filter((i) => out.has(i.key)).map((i) => i.key);
}

/** الصلاحيات (resource → actions) التي تمنحها البنود بعد إكمال ما تحتاجه. */
export function roleItemsToPermissions(keys: readonly string[]): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const k of expandRoleItems(keys)) {
    for (const [resource, actions] of Object.entries(BY_KEY.get(k)?.grants ?? {})) {
      const set = (out[resource] ??= new Set());
      for (const a of actions) set.add(a);
    }
  }
  return Object.fromEntries(Object.entries(out).map(([r, s]) => [r, [...s].sort()]));
}

/** هل تمنح هذه الصلاحيات كل المطلوب؟ */
export function permissionsAllow(
  granted: Readonly<Record<string, readonly string[]>>,
  required: Readonly<Record<string, readonly string[] | undefined>>,
): boolean {
  return Object.entries(required).every(([resource, actions]) =>
    (actions ?? []).every((a) => granted[resource]?.includes(a)),
  );
}

/** بنود دوري «مديرة» و«موظفة» عند الانتقال للأدوار المخصّصة (D-194) — نفس صلاحياتهما السابقة تماماً. */
export const DEFAULT_ROLE_ITEMS = {
  manager: [
    "pos.sell",
    "pos.approve",
    "sale.read",
    "order.read",
    "order.update",
    "order.cancel",
    "order.payment",
    "product.read",
    "product.edit",
    "product.archive",
    "category.edit",
    "price.approve",
    "stock.read",
    "stock.adjust",
    "stock.manage",
    "supplier.read",
    "supplier.edit",
    "supplierPayment",
    "shipment.read",
    "shipment.edit",
    "shipment.receive",
    "shipmentCost",
    "cost.read",
    "margin",
    "exchangeRate.read",
    "exchangeRate.update",
    "expense.create",
    "expense.manage",
    "report.daily",
    "report.read",
    "customer",
    "customer.value",
  ],
  staff: [
    "pos.sell",
    "order.read",
    "order.update",
    "product.read",
    "stock.read",
    "stock.adjust",
    "exchangeRate.read",
    "expense.create",
    "report.daily",
    "customer",
  ],
} as const;
