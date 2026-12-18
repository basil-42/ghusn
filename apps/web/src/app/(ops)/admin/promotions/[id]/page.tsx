import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { requirePermission } from "@/lib/auth/session";
import { listCategoryOptions } from "@/lib/catalog";
import { getPromotionForEdit, promotionFormOptions } from "@/lib/promotions";
import { PromotionForm } from "../promotion-form";

export const metadata: Metadata = { title: "تعديل عرض | غصن" };

/** تعديل عرض قبل بدايته فقط (D-212) — الجاري يُوقف، والمنتهي يبقى كما هو. */
export default async function EditPromotionPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission({ promotion: ["manage"] });
  const { id } = await params;
  const p = await getPromotionForEdit(id);
  if (!p) notFound();
  if (p.status !== "scheduled") redirect("/admin/promotions");
  const [categories, { products, occasions }] = await Promise.all([listCategoryOptions(), promotionFormOptions()]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`تعديل «${p.input.nameAr}»`} back={{ href: "/admin/promotions", label: "العروض" }} />
      <PromotionForm
        id={p.id}
        categories={categories.map((c) => ({ id: c.id, nameAr: c.nameAr }))}
        products={products}
        occasions={occasions}
        initial={p.input}
      />
    </div>
  );
}
