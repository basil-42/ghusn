import { shopDay } from "@ghusn/core";
import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { requirePermission } from "@/lib/auth/session";
import { listCategoryOptions } from "@/lib/catalog";
import { getPromotionForEdit, promotionFormOptions } from "@/lib/promotions";
import { PromotionForm } from "../promotion-form";

export const metadata: Metadata = { title: "عرض جديد | غصن" };

const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** عرض جديد، أو نسخة من عرض سابق (D-216): نفس الإعدادات، والمدة نفسها تبدأ اليوم. */
export default async function NewPromotionPage({ searchParams }: { searchParams: Promise<{ copy?: string }> }) {
  await requirePermission({ promotion: ["manage"] });
  const { copy } = await searchParams;
  const [categories, { products, occasions }, source] = await Promise.all([
    listCategoryOptions(),
    promotionFormOptions(),
    copy && /^[a-z0-9]{10,40}$/.test(copy) ? getPromotionForEdit(copy) : null,
  ]);
  const today = shopDay(new Date());
  const days = source
    ? Math.max(0, Math.round((Date.parse(source.input.to) - Date.parse(source.input.from)) / 86_400_000))
    : 0;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={source ? `نسخة من «${source.input.nameAr}»` : "عرض جديد"}
        description={source ? "نفس الإعدادات والمدة تبدأ اليوم — غيّري ما تريدين ثم احفظي." : undefined}
        back={{ href: "/admin/promotions", label: "العروض" }}
      />
      <PromotionForm
        id={null}
        categories={categories.map((c) => ({ id: c.id, nameAr: c.nameAr }))}
        products={products}
        occasions={occasions}
        initial={
          source
            ? { ...source.input, from: today, to: addDays(today, days) }
            : {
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
              }
        }
      />
    </div>
  );
}
