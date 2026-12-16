"use client";

import {
  ArrowLeftRight,
  ChartColumn,
  ChevronsLeft,
  ChevronsRight,
  Contact,
  ExternalLink,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  Wallet,
  Warehouse,
  X,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { logout } from "@/app/(ops)/login/actions";
import {
  NAV_COOKIE,
  activeSection,
  bottomNav,
  type NavCount,
  type NavIcon,
  type NavModel,
  type NavSection,
  type QuickAction,
} from "@/lib/admin-nav-model";
import { cn } from "@/lib/utils";
import { plainKey } from "@/lib/shortcuts";
import { GlobalSearch } from "./global-search";
import { NotificationBell } from "./notification-bell";
import { sumCounts, useNavCounts } from "./nav-counts";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  pos: ShoppingCart,
  orders: ShoppingBag,
  sales: Receipt,
  customers: Contact,
  products: Package,
  stock: Warehouse,
  shipments: Truck,
  expenses: Wallet,
  wallets: Landmark,
  rates: ArrowLeftRight,
  reports: ChartColumn,
  store: Store,
  settings: Settings,
};

/**
 * إطار الإدارة (D-119): قائمة جانبية داكنة ثابتة بمجموعات (تُطوى إلى أيقونات)، وشريط علوي ثابت،
 * والمحتوى وحده يتمرر. على الجوال تُفتح القائمة درجاً من زر القائمة.
 */
export function AdminShell({
  nav,
  user,
  quick,
  initialCollapsed,
  notice,
  storeUrl,
  children,
}: {
  nav: NavModel;
  user: { name: string; roleLabel: string };
  quick: QuickAction[];
  initialCollapsed: boolean;
  /** «عرض المتجر»: «/» أو رابط المتجر المطلق حين تكون الإدارة على نطاقها (D-197) */
  storeUrl: string;
  /** شريط تحت الرأس (تنبيه سعر الصرف، تفعيل الإشعارات) */
  notice?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [drawer, setDrawer] = useState(false);
  const [drawerPath, setDrawerPath] = useState(pathname);
  // إغلاق الدرج عند الانتقال لصفحة أخرى
  if (drawer && drawerPath !== pathname) {
    setDrawer(false);
    setDrawerPath(pathname);
  }
  const current = activeSection(nav, pathname);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${NAV_COOKIE}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <div className="min-h-screen">
      <aside
        aria-label="القائمة"
        className={cn(
          "fixed inset-y-0 start-0 z-40 hidden flex-col bg-forest text-ivory md:flex print:hidden",
          collapsed ? "w-[4.5rem]" : "w-60",
        )}
      >
        <Sidebar
          nav={nav}
          user={user}
          current={current}
          collapsed={collapsed}
          onToggle={toggleCollapsed}
          storeUrl={storeUrl}
        />
      </aside>

      {drawer ? (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="القائمة">
          <button
            type="button"
            aria-label="إغلاق القائمة"
            className="absolute inset-0 bg-forest/50"
            onClick={() => setDrawer(false)}
          />
          <aside className="absolute inset-y-0 start-0 flex w-72 max-w-[85vw] flex-col bg-forest text-ivory shadow-xl">
            <Sidebar
              nav={nav}
              user={user}
              current={current}
              collapsed={false}
              onClose={() => setDrawer(false)}
              storeUrl={storeUrl}
            />
          </aside>
        </div>
      ) : null}

      <div className={cn("flex min-h-screen min-w-0 flex-col print:ps-0", collapsed ? "md:ps-[4.5rem]" : "md:ps-60")}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-card px-3 md:px-6 print:hidden">
          <Link href="/admin" aria-label="الرئيسية" className="md:hidden">
            <Image src="/brand/logo-ar-mark-forest.svg" alt="غصن" width={74} height={38} loading="eager" />
          </Link>
          <div className="flex flex-1 justify-end md:justify-start">
            <GlobalSearch quick={quick} />
          </div>
          {/* «عرض المتجر» (D-172): يفتح المتجر في تبويب جديد لمعاينة التعديلات؛ على الجوال في القائمة */}
          <a
            href={storeUrl}
            target="_blank"
            rel="noopener"
            className="hidden min-h-11 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-muted sm:flex"
          >
            <ExternalLink aria-hidden className="size-4" />
            عرض المتجر
          </a>
          {quick.length ? <QuickMenu actions={quick} /> : null}
          <NotificationBell />
        </header>
        {notice ? <div className="print:hidden">{notice}</div> : null}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 md:px-8 md:py-8 print:max-w-none print:p-0">
          {current && current.pages.length > 1 && current.pages.some((p) => p.href === pathname) ? (
            <SectionTabs section={current} pathname={pathname} />
          ) : null}
          {children}
        </main>
        <BottomNav
          sections={bottomNav(nav)}
          allKeys={[
            ...nav.groups.flatMap((g) => g.sections.map((x) => x.key)),
            ...(nav.footer ? [nav.footer.key] : []),
          ]}
          current={current}
          onMore={() => {
            setDrawerPath(pathname);
            setDrawer(true);
          }}
        />
      </div>
    </div>
  );
}

function Sidebar({
  nav,
  user,
  current,
  collapsed,
  onToggle,
  onClose,
  storeUrl,
}: {
  nav: NavModel;
  user: { name: string; roleLabel: string };
  current: NavSection | null;
  collapsed: boolean;
  onToggle?: () => void;
  onClose?: () => void;
  storeUrl: string;
}) {
  return (
    <>
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-ivory/10",
          collapsed ? "justify-center" : "justify-between px-4",
        )}
      >
        <Link href="/admin" aria-label="الرئيسية">
          {collapsed ? (
            <Image src="/brand/mark-cream.svg" alt="غصن" width={31} height={40} loading="eager" />
          ) : (
            <Image src="/brand/logo-ar-mark-cream.svg" alt="غصن" width={86} height={44} loading="eager" />
          )}
        </Link>
        {onClose ? (
          <button
            type="button"
            aria-label="إغلاق القائمة"
            onClick={onClose}
            className="flex size-10 items-center justify-center rounded-xl bg-ivory/10"
          >
            <X aria-hidden className="size-5" />
          </button>
        ) : null}
      </div>

      <nav aria-label="القائمة الرئيسية" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 py-3">
        {nav.groups.map((g, i) => (
          <div key={g.label ?? i} className="flex flex-col gap-0.5">
            {g.label ? (
              collapsed ? (
                <span aria-hidden className="mx-3 my-2 border-t border-ivory/10" />
              ) : (
                <span className="mx-3 mt-4 mb-1 text-[11px] font-bold text-ivory/60">{g.label}</span>
              )
            ) : null}
            {g.sections.map((s) => (
              <NavLink key={s.key} section={s} active={current?.key === s.key} collapsed={collapsed} />
            ))}
          </div>
        ))}
        {onClose ? (
          <a
            href={storeUrl}
            target="_blank"
            rel="noopener"
            className="mt-2 flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-ivory/85 hover:bg-ivory/10 sm:hidden"
          >
            <ExternalLink aria-hidden className="size-[1.15rem] shrink-0" />
            عرض المتجر
          </a>
        ) : null}
      </nav>

      <div className="flex shrink-0 flex-col gap-0.5 border-t border-ivory/10 p-2.5">
        {nav.footer ? (
          <NavLink section={nav.footer} active={current?.key === nav.footer.key} collapsed={collapsed} />
        ) : null}
        <div className={cn("flex items-center gap-2 py-1.5", collapsed ? "flex-col" : "px-2")}>
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sage font-bold text-ivory"
          >
            {user.name.trim().charAt(0)}
          </span>
          {collapsed ? null : (
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <b className="truncate text-sm">{user.name}</b>
              <span className="text-xs text-ivory/60">{user.roleLabel}</span>
            </span>
          )}
          <Link
            href="/admin/security"
            aria-label="الأمان"
            title="الأمان والتحقق بخطوتين"
            className="flex size-10 items-center justify-center rounded-xl text-ivory/80 hover:bg-ivory/10 hover:text-ivory"
          >
            <ShieldCheck aria-hidden className="size-5" />
          </Link>
          <form action={logout}>
            <button
              type="submit"
              aria-label="خروج"
              title="خروج"
              className="flex size-10 items-center justify-center rounded-xl text-ivory/80 hover:bg-ivory/10 hover:text-ivory"
            >
              <LogOut aria-hidden className="size-5" />
            </button>
          </form>
        </div>
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? "توسيع القائمة" : "طي القائمة"}
            title={collapsed ? "توسيع القائمة" : "طي القائمة"}
            className={cn(
              "flex min-h-10 items-center gap-2 rounded-xl text-sm text-ivory/70 hover:bg-ivory/10 hover:text-ivory",
              collapsed ? "justify-center" : "px-3",
            )}
          >
            {/* في العربية القائمة يميناً: الطي يشير لليمين */}
            {collapsed ? (
              <ChevronsLeft aria-hidden className="size-5" />
            ) : (
              <ChevronsRight aria-hidden className="size-5" />
            )}
            {collapsed ? null : "طي القائمة"}
          </button>
        ) : null}
      </div>
    </>
  );
}

function NavLink({ section, active, collapsed }: { section: NavSection; active: boolean; collapsed: boolean }) {
  const Icon = ICONS[section.icon];
  const badge = useNavCounts()[section.key] ?? null;
  return (
    <Link
      href={section.href}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? section.label : undefined}
      title={collapsed ? section.label : undefined}
      className={cn(
        "relative flex min-h-10 items-center gap-3 rounded-xl text-sm font-semibold transition-colors",
        collapsed ? "justify-center" : "px-3",
        active ? "bg-ivory text-forest" : "text-ivory/85 hover:bg-ivory/10 hover:text-ivory",
      )}
    >
      <Icon aria-hidden className="size-[1.15rem] shrink-0" />
      {collapsed ? null : <span className="min-w-0 flex-1 truncate">{section.label}</span>}
      {badge ? <CountBadge count={badge} className={collapsed ? "absolute -top-1 start-1" : undefined} /> : null}
    </Link>
  );
}

/** رقم «يحتاج إجراء» (D-172): ذهبي، وأحمر للعاجل، و«!» بلا عدد (سعر الصرف لم يُدخل اليوم). */
function CountBadge({ count, className }: { count: NavCount; className?: string }) {
  return (
    <span
      className={cn(
        "flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums",
        count.urgent ? "bg-danger text-ivory" : "bg-gold text-forest",
        className,
      )}
    >
      <span className="sr-only">{count.flag ? "يحتاج إجراء" : "بانتظار المتابعة: "}</span>
      {count.flag ? "!" : count.n}
    </span>
  );
}

/** تبويبات صفحات القسم الواحد (المنتجات · الأسعار · الملصقات…). */
function SectionTabs({ section, pathname }: { section: NavSection; pathname: string }) {
  const counts = useNavCounts();
  return (
    <nav
      aria-label={section.label}
      className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-border px-1 print:hidden"
    >
      {section.pages.map((p) => (
        <Link
          key={p.href}
          href={p.href}
          aria-current={p.href === pathname ? "page" : undefined}
          className={cn(
            "shrink-0 border-b-[3px] px-4 py-2.5 text-sm",
            p.href === pathname
              ? "border-primary font-bold"
              : "border-transparent font-semibold text-muted-foreground hover:text-foreground",
          )}
        >
          <span className="flex items-center gap-1.5">
            {p.label}
            {counts[p.href] ? <CountBadge count={counts[p.href]!} /> : null}
          </span>
        </Link>
      ))}
    </nav>
  );
}

/** «+ جديد»: قائمة منسدلة بأكثر ما يُنشأ. */
function QuickMenu({ actions }: { actions: QuickAction[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // «N» يفتح القائمة من أي صفحة (D-209)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (plainKey(e) === "n") {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
      >
        <Plus aria-hidden className="size-4" /> جديد
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute end-0 top-full z-40 mt-2 flex w-52 flex-col rounded-2xl border border-border bg-card p-1.5 shadow-lg"
        >
          {actions.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold hover:bg-muted"
            >
              {a.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * الشريط السفلي على الجوال (D-123): أهم 4 أقسام حسب الدور + «المزيد» يفتح القائمة كاملة. أهداف لمس كبيرة،
 * ومسافة لشريط الإيماءات أسفل الآيفون.
 */
function BottomNav({
  sections,
  allKeys,
  current,
  onMore,
}: {
  sections: NavSection[];
  /** كل أقسام القائمة: «المزيد» يجمع أرقام ما ليس في الشريط */
  allKeys: string[];
  current: NavSection | null;
  onMore: () => void;
}) {
  const counts = useNavCounts();
  const shown = new Set(sections.map((s) => s.key));
  const more = sumCounts(
    counts,
    allKeys.filter((k) => !shown.has(k)),
  );
  const item = "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold";
  return (
    <nav
      aria-label="التنقل السفلي"
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgb(47_59_44/0.06)] md:hidden print:hidden"
    >
      {sections.map((s) => {
        const Icon = ICONS[s.icon];
        const active = current?.key === s.key;
        const badge = counts[s.key] ?? null;
        return (
          <Link
            key={s.key}
            href={s.href}
            aria-current={active ? "page" : undefined}
            className={cn(item, active ? "text-forest" : "text-muted-foreground")}
          >
            <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", active && "bg-sage/20")}>
              <Icon aria-hidden className="size-5" />
            </span>
            {s.label}
            {badge ? <CountBadge count={badge} className="absolute top-1 start-[calc(50%+6px)]" /> : null}
          </Link>
        );
      })}
      <button type="button" onClick={onMore} className={cn(item, "text-muted-foreground")}>
        <span className="flex h-7 w-12 items-center justify-center rounded-full">
          <Menu aria-hidden className="size-5" />
        </span>
        المزيد
        {more ? <CountBadge count={more} className="absolute top-1 start-[calc(50%+6px)]" /> : null}
      </button>
    </nav>
  );
}
