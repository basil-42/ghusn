import { shopDay } from "@ghusn/core";
import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { requirePermission } from "@/lib/auth/session";
import { listCategoryOptions } from "@/lib/catalog";
import { promotionFormOptions } from "@/lib/promotions";
import { PromotionForm } from "../promotion-form";

export const metadata: Metadata = { title: "عرض جديد | غصن" };

export default async function NewPromotionPage() {
  await requirePermission({ promotion: ["manage"] });
  const [categories, { products, occasions }] = await Promise.all([listCategoryOptions(), promotionFormOptions()]);
  const today = shopDay(new Date());
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="عرض جديد" back={{ href: "/admin/promotions", label: "العروض" }} />
      <PromotionForm
        id={null}
        categories={categories.map((c) => ({ id: c.id, nameAr: c.nameAr }))}
        products={products}
        occasions={occasions}
        initial={{
          nameAr: "",
          nameEn: "",
          kind: "PERCENT",
          percent: "",
          minTotalSdg: "",
          maxWrapSize: "MEDIUM",
          scope: "CATEGORY",
          categoryIds: [],
          productIds: [],
          from: today,
          to: today,
          inStore: true,
          online: true,
          occasion: "",
        }}
      />
    </div>
  );
}
