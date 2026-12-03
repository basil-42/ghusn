import { variantLabel } from "@ghusn/core";
import { prisma } from "@ghusn/db";

/** صاحب باركود (D-175): لفحص التكرار عند الكتابة أو المسح، ولفتح المنتج من البحث بالكاميرا. */
export interface BarcodeOwner {
  productId: string;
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
    name: v.product.nameAr,
    sku: v.sku,
    variant: variantLabel(v),
    stockQty: v.stockLevel?.qty.toString() ?? "0",
    archived: !!(v.deletedAt || v.product.deletedAt),
  };
}
