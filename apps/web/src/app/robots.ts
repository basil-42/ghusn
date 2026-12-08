import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { hostKind } from "@/lib/hosts";
import { siteUrl } from "@/lib/site";

// صفحات المتجر الخاصة بالعميل (بالعربية وتحت /en) — لا تُفهرس
const STORE_PRIVATE = ["/o/", "/cart", "/checkout", "/search", "/track"];

/** المتجر يُفهرس؛ الإدارة ونقطة البيع والطلبات والسلة والبحث لا (D-93). */
export default async function robots(): Promise<MetadataRoute.Robots> {
  // نطاق الإدارة (D-197): لا يُفهرس أي شيء فيه
  const h = await headers();
  if (hostKind(h.get("x-forwarded-host") ?? h.get("host")) === "admin") {
    return { rules: [{ userAgent: "*", disallow: ["/"] }] };
  }
  return {
    rules: [
      {
        userAgent: "*",
        // صور معاينة الروابط (D-126): زواحف فيسبوك وغيرها تحترم robots — مسموحة رغم منع /api/
        allow: ["/", "/api/v1/og/"],
        disallow: [
          "/admin",
          "/pos",
          "/print",
          "/login",
          "/api/",
          ...STORE_PRIVATE,
          ...STORE_PRIVATE.map((p) => `/en${p}`),
        ],
      },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
