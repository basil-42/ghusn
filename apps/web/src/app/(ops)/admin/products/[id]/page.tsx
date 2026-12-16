import { ChartColumn } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { listOccasionOptions } from "@/lib/occasions";
import { optionValuesForForm } from "@/lib/options";
import {
  PRODUCT_TYPE_LABELS,
  READINESS_LABELS,
  STOCK_UNIT_LABELS,
  getProduct,
  listCategoryOptions,
  productReadiness,
} from "@/lib/catalog";
import { MAX_IMAGES_PER_PRODUCT, imageUrl } from "@/lib/product-images";
import { formatDateTime } from "@/lib/format";
import { colorSwatches, plainNumber } from "@ghusn/core";
import { ArchiveProductForm } from "../archive-product-form";
import { ProductForm } from "../product-form";
import { PricingCard } from "../pricing-card";
import { ProductImages } from "../product-images";
import { PageHeader } from "@/components/admin/page-header";
import { TrackRecent } from "@/components/admin/track-recent";
import { StoreLinkActions } from "@/components/admin/store-link-actions";
import { Button } from "@/components/ui/button";
import { siteUrl } from "@/lib/site";

export const metadata: Metadata = { title: "منتج | غصن" };

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const session = await requirePermission({ product: ["read"] });
  const [{ id }, { created }] = await Promise.all([params, searchParams]);
  const product = await getProduct(id);
  if (!product) notFound();
  const [categories, occasions, options] = await Promise.all([
    listCategoryOptions(product.categoryId),
    listOccasionOptions(),
    optionValuesForForm(),
  ]);

  const canEdit = roleCan(session.user.role, { product: ["update"] });
  const canArchive = roleCan(session.user.role, { product: ["delete"] });
  const missing = productReadiness({
    ...product,
    _count: { images: product.images.length, occasions: product.occasions.length },
  });

  return (
    <div className="flex flex-col gap-6">
      <TrackRecent
        href={`/admin/products/${product.id}`}
        title={product.nameAr}
        sub={`${product.category.nameAr} · منتج`}
      />
      <PageHeader
        title={product.nameAr}
        back={{ href: "/admin/products", label: "المنتجات" }}
        description={`${product.category.nameAr} · آخر تعديل ${formatDateTime(product.updatedAt)}`}
        actions={
          <>
            {roleCan(session.user.role, { report: ["read"], cost: ["read"] }) ? (
              <Button asChild variant="outline">
                <Link href={`/admin/reports/products/${product.id}`}>
                  <ChartColumn aria-hidden /> التقرير
                </Link>
              </Button>
            ) : null}
            {product.isActive && product.isWebVisible && product.type === "STOCK" ? (
              <StoreLinkActions url={`${siteUrl()}/p/${product.id}`} name={product.nameAr} />
            ) : null}
          </>
        }
      />

      {/* جاهزية المتجر (D-106): ما ينقص المنتج الظاهر في المتجر */}
      {missing?.length ? (
        <section
          aria-label="جاهزية المتجر"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-gold/40 bg-gold/10 p-4 text-sm"
        >
          <span className="font-semibold text-warning">ينقص هذا المنتج في المتجر:</span>
          {missing.map((k) => (
            <span key={k} className="rounded-full bg-card px-2.5 py-0.5 font-semibold text-warning">
              {READINESS_LABELS[k]}
            </span>
          ))}
        </section>
      ) : missing ? (
        <p className="rounded-2xl bg-sage/15 p-3 text-sm font-semibold text-forest">مكتمل للمتجر ✓</p>
      ) : null}

      <ProductImages
        productId={product.id}
        canEdit={canEdit}
        max={MAX_IMAGES_PER_PRODUCT}
        images={product.images.map((img) => ({
          id: img.id,
          thumbUrl: imageUrl(img.key, "thumb"),
          fullUrl: imageUrl(img.key, "full"),
          fullBleed: img.fullBleed,
          variantId: img.variantId,
        }))}
        colors={colorSwatches(product.variants.map((v) => ({ ...v, colorHex: v.colorValue?.colorHex ?? null })))}
      />

      <ProductForm
        productId={product.id}
        categories={categories}
        occasions={occasions}
        typeLabels={PRODUCT_TYPE_LABELS}
        unitLabels={STOCK_UNIT_LABELS}
        canEdit={canEdit}
        options={options}
        notice={created ? "تمت إضافة المنتج." : undefined}
        initial={{
          nameAr: product.nameAr,
          nameEn: product.nameEn,
          descriptionAr: product.descriptionAr,
          descriptionEn: product.descriptionEn,
          categoryId: product.categoryId,
          type: product.type,
          unit: product.unit,
          trackExpiry: product.trackExpiry,
          isActive: product.isActive,
          isWebVisible: product.isWebVisible,
          occasionIds: product.occasions.map((o) => o.occasionId),
          lowStockQty: product.lowStockQty ? plainNumber(product.lowStockQty.toString()) : null,
          wrapSize: product.wrapSize,
          variants: product.variants.map((v) => ({
            key: v.id,
            id: v.id,
            sku: v.sku,
            barcode: v.barcode,
            size: v.size,
            color: v.color,
            volume: v.volume,
            colorId: v.colorValueId,
            sizeId: v.sizeValueId,
            volumeId: v.volumeValueId,
            isActive: v.isActive,
          })),
        }}
      />

      <PricingCard productId={product.id} role={session.user.role} />

      {canArchive ? <ArchiveProductForm productId={product.id} name={product.nameAr} /> : null}
    </div>
  );
}
