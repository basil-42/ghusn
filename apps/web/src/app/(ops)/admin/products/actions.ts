"use server";

import { checkBarcode, isInternalBarcode } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { changesLine, diffFields, recordAudit } from "@/lib/audit";
import {
  CatalogError,
  PRODUCT_FIELD_LABELS,
  archiveProduct,
  restoreProduct,
  setProductsWebVisible,
  createProduct,
  productAuditSnapshot,
  productInput,
  updateProduct,
  type Relabel,
} from "@/lib/catalog";
import { requirePermission } from "@/lib/auth/session";
import { findBarcodeOwner, findSharedBarcode, type BarcodeOwner } from "@/lib/barcode-lookup";
import { flash } from "@/lib/flash";

export type ProductFormState = {
  error?: string;
  success?: string;
  /** أصناف صار لها باركود غصن لأن المصنع كرّر رقمها — ملصقات لمخزونها (D-178) */
  relabel?: Relabel[];
};

function firstIssue(error: { issues: { message: string }[] }) {
  return error.issues[0]?.message ?? "تحقّقي من البيانات.";
}

export async function saveProduct(
  productId: string | null,
  _prev: ProductFormState,
  payload: unknown,
): Promise<ProductFormState> {
  const session = await requirePermission({ product: [productId ? "update" : "create"] });
  const parsed = productInput.safeParse(payload);
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  let id = productId;
  let relabel: Relabel[] = [];
  try {
    if (id) {
      const before = await productAuditSnapshot(id);
      ({ relabel } = await updateProduct(id, parsed.data));
      const after = await productAuditSnapshot(id);
      const changes = before && after ? diffFields(before, after, PRODUCT_FIELD_LABELS) : [];
      if (changes.length) {
        await recordAudit({
          type: "PRODUCT_UPDATED",
          actorId: session.user.id,
          title: `تعديل منتج · ${String(after?.nameAr ?? "")}`,
          detail: changesLine(changes),
          href: `/admin/products/${id}`,
          changes,
          // تغيير الباركود قد يربك المبيعات والجرد
          sensitive: changes.some((c) => c.field === PRODUCT_FIELD_LABELS.variants),
        });
      }
    } else id = await createProduct(parsed.data, session.user.id);
  } catch (error) {
    if (error instanceof CatalogError) return { error: error.message };
    throw error;
  }

  revalidatePath("/admin/products");
  if (!productId) redirect(`/admin/products/${id}?created=1`);
  revalidatePath(`/admin/products/${id}`);
  return { success: "تم حفظ التعديلات.", relabel };
}

export async function archiveProductAction(formData: FormData): Promise<void> {
  const session = await requirePermission({ product: ["delete"] });
  const id = String(formData.get("productId") ?? "");
  if (id) {
    const snap = await productAuditSnapshot(id);
    await archiveProduct(id);
    if (snap) {
      await recordAudit({
        type: "PRODUCT_ARCHIVED",
        actorId: session.user.id,
        title: `أرشفة منتج · ${String(snap.nameAr)}`,
        detail: String(snap.category ?? ""),
        href: `/admin/products/${id}`,
      });
    }
  }
  revalidatePath("/admin/products");
  await flash("أُرشف المنتج — يبقى في السجلات والتقارير.");
  redirect("/admin/products");
}

/** استرجاع منتج مؤرشف (D-201) — بصلاحية الأرشفة نفسها. */
export async function restoreProductAction(_prev: { error?: string }, formData: FormData): Promise<{ error?: string }> {
  const session = await requirePermission({ product: ["delete"] });
  const id = String(formData.get("productId") ?? "");
  const show = formData.get("showInStore") === "on";
  const product = id ? await prisma.product.findUnique({ where: { id }, select: { nameAr: true } }) : null;
  if (!product || !(await restoreProduct(id, show))) return { error: "المنتج غير مؤرشف أو غير موجود." };
  await recordAudit({
    type: "PRODUCT_RESTORED",
    actorId: session.user.id,
    title: `استرجاع منتج · ${product.nameAr}`,
    detail: show ? "ظاهر في المتجر" : "مخفي من المتجر",
    href: `/admin/products/${id}`,
  });
  revalidatePath("/admin/products");
  await flash(`استُرجع «${product.nameAr}».`);
  redirect(`/admin/products/${id}`);
}

export type BarcodeCheckResult =
  | { ok: false; error: string }
  | {
      ok: true;
      code: string;
      internal: boolean;
      /** مسجّل لمنتج آخر ← «مسجّل مسبقاً» */
      owner: BarcodeOwner | null;
      /** مسجّل لصنف آخر من نفس المنتج ← المصنع كرّره (D-178) */
      sibling: { variant: string } | null;
      /** رقم سُجّل مكرراً بين ألوان منتج (D-178) */
      shared: { productId: string; name: string; sameProduct: boolean } | null;
      /** طول EAN/UPC ورقم التحقق لا يطابق — تنبيه فقط (D-178) */
      checkDigitMismatch: boolean;
    };

/**
 * فحص باركود مكتوب أو ممسوح قبل الحفظ (D-175/D-178): الصيغة، ورقم التحقق (تنبيه)، ومن يملكه: منتج آخر،
 * أو صنف آخر من نفس المنتج (المصنع كرّره)، أو رقم مكرر سابقاً. يُستخدم أيضاً في البحث بالكاميرا.
 */
export async function checkBarcodeAction(
  input: string,
  productId: string | null,
  variantId: string | null = null,
): Promise<BarcodeCheckResult> {
  await requirePermission({ product: ["read"] });
  const check = checkBarcode(String(input ?? "").slice(0, 64));
  if (!check.ok) return { ok: false, error: "الباركود أرقام أو حروف لاتينية (من 4 إلى 32)." };
  const [owner, shared] = await Promise.all([findBarcodeOwner(check.value), findSharedBarcode(check.value)]);
  const sameProduct = !!owner && !!productId && owner.productId === productId;
  return {
    ok: true,
    code: check.value,
    internal: isInternalBarcode(check.value),
    owner: owner && !sameProduct ? owner : null,
    sibling: sameProduct && owner && owner.variantId !== variantId ? { variant: owner.variant } : null,
    shared: shared ? { ...shared, sameProduct: shared.productId === productId } : null,
    checkDigitMismatch: !!check.checkDigitMismatch,
  };
}

const bulkIds = z
  .array(z.string().regex(/^[a-z0-9]{10,40}$/))
  .min(1)
  .max(200);

/**
 * إخفاء/إظهار المحدد في المتجر (D-209) — بصلاحية تعديل المنتج. يُسجَّل في التدقيق لكل منتج تغيّر،
 * ويعيد المعرّفات التي تغيّرت فعلاً فيعكسها «تراجع» وحدها.
 */
export async function bulkWebVisibilityAction(
  ids: unknown,
  visible: boolean,
): Promise<{ changed: string[]; error?: string }> {
  const session = await requirePermission({ product: ["update"] });
  const parsed = bulkIds.safeParse(ids);
  if (!parsed.success) return { changed: [], error: "اختاري منتجاً واحداً على الأقل." };
  const changed = await setProductsWebVisible(parsed.data, visible === true);
  for (const p of changed) {
    await recordAudit({
      type: "PRODUCT_UPDATED",
      actorId: session.user.id,
      title: `${visible ? "إظهار في المتجر" : "إخفاء من المتجر"} · ${p.nameAr}`,
      detail: "إجراء جماعي من قائمة المنتجات",
      href: `/admin/products/${p.id}`,
    });
  }
  revalidatePath("/admin/products", "layout");
  revalidatePath("/", "layout");
  return { changed: changed.map((p) => p.id) };
}
