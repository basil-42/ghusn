import { variantLabel } from "@ghusn/core";
import { prisma } from "@ghusn/db";

/** صاحب باركود (D-175): لفحص التكرار عند الكتابة أو المسح، ولفتح المنتج من البحث بالكاميرا. */
export interface BarcodeOwner {
  productId: string;
  variantId: string;
  name: string;
  sku: string;
  variant: string;
  stockQty: string;
  /** الباركود لا يُعاد استخدامه حتى بعد الأرشفة (D-71) */
  archived: boolean;
}

export async function findBarcodeOwner(code: string): Promise<BarcodeOwner | null> {
  const v = await prisma.productVariant.findUnique({
    where: { barcode: code },
    select: {
      id: true,
      sku: true,
      size: true,
      color: true,
      volume: true,
      deletedAt: true,
      stockLevel: { select: { qty: true } },
      product: { select: { id: true, nameAr: true, deletedAt: true } },
    },
  });
  if (!v) return null;
  return {
    productId: v.product.id,
    variantId: v.id,
    name: v.product.nameAr,
    sku: v.sku,
    variant: variantLabel(v),
    stockQty: v.stockLevel?.qty.toString() ?? "0",
    archived: !!(v.deletedAt || v.product.deletedAt),
  };
}

/** باركود مصنع مكرر بين ألوان منتج (D-178): لا يُباع به ولا يُسجَّل لصنف — صاحب المنتج ليُعرض في الرسالة. */
export async function findSharedBarcode(code: string): Promise<{ productId: string; name: string } | null> {
  const b = await prisma.sharedBarcode.findUnique({
    where: { code },
    select: { product: { select: { id: true, nameAr: true } } },
  });
  return b ? { productId: b.product.id, name: b.product.nameAr } : null;
}
