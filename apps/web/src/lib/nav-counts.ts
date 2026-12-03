import { prisma } from "@ghusn/db";
import type { NavCounts } from "./admin-nav-model";
import { roleCan } from "./auth/permissions";
import { isSellingRateStale } from "./exchange-rates";
import { countPriceReview } from "./pricing";
import { countPendingReturnRequests } from "./returns";
import { countSalesToReview } from "./sales";
import { listDueSoon } from "./shipments";
import { countMissingEnglish } from "./options";
import { countPendingFor } from "./stock-adjustments";

/**
 * أرقام «يحتاج إجراء» على قائمة الإدارة (D-172): نفس شارات الرئيسية (D-136)، بمفتاح القسم وبمسار التبويب.
 * كل رقم بصلاحية من يراه فقط. يستطلعها الجرس كل 30 ثانية مع الإشعارات.
 */
// مراجعة الأسعار تحسب كل المنتجات: تُخزَّن دقيقتين بدل كل استطلاع (30 ثانية لكل شاشة مفتوحة)
const PRICING_TTL_MS = 2 * 60 * 1000;
let pricingCache: { at: number; value: Promise<number> } | null = null;
function cachedPriceReview(): Promise<number> {
  const now = Date.now();
  if (!pricingCache || now - pricingCache.at > PRICING_TTL_MS) {
    const value = countPriceReview().then(
      (n) => n ?? 0,
      () => 0,
    );
    pricingCache = { at: now, value };
  }
  return pricingCache.value;
}

export async function navCounts(user: { id: string; role?: string | null }): Promise<NavCounts> {
  const can = (p: Parameters<typeof roleCan>[1]) => roleCan(user.role, p);
  const [orders, salesReview, returns, pricing, adjustments, due, rateStale, optionsEn] = await Promise.all([
    can({ order: ["read"] }) ? prisma.order.count({ where: { status: { in: ["NEW", "PAYMENT_REVIEW"] } } }) : 0,
    can({ sale: ["read"] }) ? countSalesToReview() : 0,
    can({ saleReturn: ["approveLate"] }) ? countPendingReturnRequests() : 0,
    can({ price: ["approve"] }) ? cachedPriceReview() : 0,
    can({ stock: ["approve"] }) ? countPendingFor({ id: user.id, role: user.role }) : 0,
    can({ supplier: ["read"] }) ? listDueSoon(7) : [],
    can({ exchangeRate: ["update"] }) ? isSellingRateStale(new Date()) : false,
    can({ product: ["update"] }) ? countMissingEnglish() : 0,
  ]);
  const counts: NavCounts = {};
  const put = (key: string, n: number, urgent = false) => {
    if (n > 0) counts[key] = { n, urgent };
  };
  put("orders", orders);
  put("sales", salesReview + returns, true);
  put("/admin/sales", salesReview, true);
  put("/admin/return-requests", returns, true);
  put("catalog", pricing + optionsEn);
  put("/admin/options", optionsEn);
  put("/admin/pricing", pricing);
  put("stock", adjustments);
  const overdue = due.some((d) => d.overdue);
  put("purchasing", due.length, overdue);
  put("/admin/suppliers", due.length, overdue);
  if (rateStale) counts.rates = { n: 1, urgent: true, flag: true };
  return counts;
}
