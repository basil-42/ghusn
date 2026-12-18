import type { NavIcon, NavModel, NavSection, QuickAction } from "./admin-nav-model";
import { roleCan } from "./auth/permissions";

export { NAV_COOKIE, activeSection } from "./admin-nav-model";
export type { NavModel, NavSection, QuickAction } from "./admin-nav-model";

/**
 * قائمة الإدارة (D-119): مجموعات بعناوين، وكل رابط «قسم» قد يضم صفحات شقيقة تظهر تبويبات أعلى الصفحة.
 * الرابط يظهر إن كان للدور صلاحية أي من صفحاته، ويذهب لأول صفحة مسموحة. لا صلاحيات هنا تُفحص للحماية —
 * كل صفحة تفحص صلاحيتها بنفسها (requirePermission)؛ هذا للعرض فقط.
 */

type Permissions = Parameters<typeof roleCan>[1];

interface Page {
  href: string;
  label: string;
  permission?: Permissions;
}

interface Section {
  key: string;
  label: string;
  icon: NavIcon;
  /** الصفحات بالترتيب؛ أكثر من صفحة = تبويبات */
  pages: Page[];
  /** الاسم حين لا يرى الدور كل صفحات القسم (الموظفة: «المنتجات» بلا الأسعار) */
  partialLabel?: string;
}

interface Group {
  label: string | null;
  sections: Section[];
}

const GROUPS: Group[] = [
  {
    label: null,
    sections: [{ key: "home", label: "الرئيسية", icon: "dashboard", pages: [{ href: "/admin", label: "الرئيسية" }] }],
  },
  {
    label: "البيع",
    sections: [
      {
        key: "pos",
        label: "نقطة البيع",
        icon: "pos",
        pages: [{ href: "/pos", label: "نقطة البيع", permission: { pos: ["sell"] } }],
      },
      {
        key: "orders",
        label: "طلبات المتجر",
        icon: "orders",
        pages: [{ href: "/admin/orders", label: "طلبات المتجر", permission: { order: ["read"] } }],
      },
      {
        key: "sales",
        label: "المبيعات والمرتجعات",
        icon: "sales",
        pages: [
          { href: "/admin/sales", label: "المبيعات", permission: { sale: ["read"] } },
          // مرتجع بعد المدة: اعتماد المالك (D-150)
          { href: "/admin/return-requests", label: "طلبات المرتجع", permission: { saleReturn: ["approveLate"] } },
        ],
      },
      {
        key: "customers",
        label: "العملاء",
        icon: "customers",
        pages: [{ href: "/admin/customers", label: "العملاء", permission: { customer: ["read"] } }],
      },
    ],
  },
  {
    label: "المخزون والمشتريات",
    sections: [
      {
        key: "catalog",
        label: "المنتجات والأسعار",
        partialLabel: "المنتجات",
        icon: "products",
        pages: [
          { href: "/admin/products", label: "المنتجات", permission: { product: ["read"] } },
          // الأقسام هنا لا في «واجهة المتجر»: تحمل الهوامش وتخدم المحل والمتجر (D-172)
          { href: "/admin/categories", label: "الأقسام", permission: { category: ["update"] } },
          // الألوان والمقاسات والأحجام بالعربي والإنجليزي (D-177)
          { href: "/admin/options", label: "الخيارات", permission: { product: ["update"] } },
          { href: "/admin/pricing", label: "الأسعار", permission: { price: ["approve"] } },
          // العروض والتخفيضات (D-212)
          { href: "/admin/promotions", label: "العروض", permission: { promotion: ["manage"] } },
          { href: "/admin/labels", label: "الملصقات", permission: { product: ["read"] } },
        ],
      },
      {
        key: "stock",
        label: "المخزون والجرد",
        icon: "stock",
        pages: [{ href: "/admin/stock", label: "المخزون", permission: { stock: ["read"] } }],
      },
      {
        key: "purchasing",
        label: "الشحنات والموردون",
        icon: "shipments",
        pages: [
          { href: "/admin/shipments", label: "الشحنات", permission: { shipment: ["read"] } },
          { href: "/admin/suppliers", label: "الموردون", permission: { supplier: ["read"] } },
        ],
      },
    ],
  },
  {
    label: "المال",
    sections: [
      {
        key: "expenses",
        label: "المصاريف",
        icon: "expenses",
        pages: [{ href: "/admin/expenses", label: "المصاريف", permission: { expense: ["create"] } }],
      },
      {
        key: "wallets",
        label: "الخزنة والمحافظ",
        icon: "wallets",
        pages: [{ href: "/admin/wallets", label: "الخزنة والمحافظ", permission: { wallet: ["update"] } }],
      },
      {
        key: "rates",
        label: "سعر الصرف",
        icon: "rates",
        pages: [{ href: "/admin/exchange-rates", label: "سعر الصرف", permission: { exchangeRate: ["read"] } }],
      },
    ],
  },
  {
    label: "التقارير",
    sections: [
      {
        key: "reports",
        label: "التقارير",
        icon: "reports",
        // D-127: مركز التقارير أولاً، ثم الشهري والاتجاه والنقد والتحليلات كتبويبات
        pages: [
          { href: "/admin/reports/overview", label: "المركز", permission: { report: ["read"] } },
          { href: "/admin/reports/day", label: "اليوم", permission: { report: ["daily"] } },
          { href: "/admin/reports", label: "الأرباح", permission: { report: ["read"] } },
          { href: "/admin/reports/trend", label: "الاتجاه", permission: { report: ["read"] } },
          { href: "/admin/reports/cash", label: "النقد", permission: { report: ["read"], wallet: ["update"] } },
          { href: "/admin/reports/shipments", label: "الشحنات", permission: { report: ["read"], cost: ["read"] } },
          { href: "/admin/reports/times", label: "الأوقات", permission: { report: ["read"] } },
          { href: "/admin/reports/discounts", label: "الخصومات", permission: { report: ["read"] } },
          { href: "/admin/insights", label: "التحليلات", permission: { report: ["read"], cost: ["read"] } },
          { href: "/admin/reports/abc", label: "ABC", permission: { report: ["read"], cost: ["read"] } },
          { href: "/admin/reports/stock", label: "المخزون", permission: { report: ["read"], cost: ["read"] } },
          { href: "/admin/reports/customers", label: "العملاء", permission: { report: ["read"], customer: ["value"] } },
          { href: "/admin/reports/channels", label: "المحل والمتجر", permission: { report: ["read"], cost: ["read"] } },
          { href: "/admin/reports/orders", label: "الطلبات", permission: { report: ["read"], order: ["read"] } },
        ],
      },
    ],
  },
  {
    label: "المتجر الإلكتروني",
    sections: [
      {
        key: "storefront",
        label: "واجهة المتجر",
        icon: "store",
        pages: [
          { href: "/admin/banners", label: "البانرات", permission: { settings: ["update"] } },
          { href: "/admin/occasions", label: "المناسبات", permission: { category: ["update"] } },
          { href: "/admin/wrapping", label: "التغليف", permission: { settings: ["update"] } },
        ],
      },
    ],
  },
];

/** أسفل القائمة */
const FOOTER: Section = {
  key: "admin",
  label: "الإعدادات",
  icon: "settings",
  pages: [
    { href: "/admin/settings", label: "الضبط", permission: { settings: ["update"] } },
    { href: "/admin/users", label: "المستخدمون", permission: { user: ["list"] } },
    { href: "/admin/roles", label: "الأدوار", permission: { user: ["set-role"] } },
    { href: "/admin/audit", label: "سجل التدقيق", permission: { audit: ["read"] } },
  ],
};

function visible(section: Section, role: unknown): NavSection | null {
  const pages = section.pages.filter((p) => !p.permission || roleCan(role, p.permission));
  const first = pages[0];
  if (!first) return null;
  return {
    key: section.key,
    label: pages.length < section.pages.length && section.partialLabel ? section.partialLabel : section.label,
    icon: section.icon,
    href: first.href,
    pages: pages.map(({ href, label }) => ({ href, label })),
  };
}

/** القائمة كما يراها الدور: المجموعات الفارغة تختفي. بيانات بسيطة تُمرَّر للمتصفح. */
export function navFor(role: unknown): NavModel {
  return {
    groups: GROUPS.map((g) => ({
      label: g.label,
      sections: g.sections.map((s) => visible(s, role)).filter((s): s is NavSection => s !== null),
    })).filter((g) => g.sections.length > 0),
    footer: visible(FOOTER, role),
  };
}

/** زر «+ جديد»: أكثر ما يُنشأ يومياً، حسب الصلاحية. */
export function quickActionsFor(role: unknown): QuickAction[] {
  const all: (QuickAction & { permission: Permissions })[] = [
    { href: "/pos", label: "بيع جديد", permission: { pos: ["sell"] } },
    { href: "/admin/expenses?new=1", label: "مصروف", permission: { expense: ["create"] } },
    { href: "/admin/stock/adjustments/new", label: "تسوية مخزون", permission: { stock: ["adjust"] } },
    { href: "/admin/products/new", label: "منتج", permission: { product: ["create"] } },
    { href: "/admin/shipments/new", label: "شحنة", permission: { shipment: ["create"] } },
    { href: "/admin/exchange-rates", label: "سعر الجنيه لليوم", permission: { exchangeRate: ["update"] } },
  ];
  return all.filter((a) => roleCan(role, a.permission)).map(({ href, label }) => ({ href, label }));
}
