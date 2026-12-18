"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { currentSellingRate } from "@/lib/pricing";
import {
  PromotionError,
  createPromotion,
  deletePromotion,
  previewPromotion,
  promotionInput,
  stopPromotion,
  updatePromotion,
} from "@/lib/promotions";

export type FormState = { error?: string; success?: string };

const idField = z.string().min(1).max(40);

function refresh() {
  revalidatePath("/admin/promotions");
  // نقطة البيع تقرأ العروض عند البحث وتحديث الكتالوج
  revalidatePath("/pos");
}

/** إنشاء أو تعديل (القادم فقط). القيم من النموذج كـ JSON — الخادم يتحقق من كل شيء. */
export async function savePromotionAction(id: string | null, raw: unknown): Promise<FormState> {
  const session = await requirePermission({ promotion: ["manage"] });
  const parsed = promotionInput.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "تحققي من البيانات." };
  try {
    if (id) await updatePromotion(idField.parse(id), parsed.data, session.user.id);
    else await createPromotion(parsed.data, session.user.id);
  } catch (e) {
    if (e instanceof PromotionError) return { error: e.message };
    throw e;
  }
  refresh();
  redirect("/admin/promotions");
}

export async function stopPromotionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission({ promotion: ["manage"] });
  const id = idField.safeParse(formData.get("id"));
  if (!id.success) return { error: "عرض غير معروف." };
  try {
    await stopPromotion(id.data, session.user.id);
  } catch (e) {
    if (e instanceof PromotionError) return { error: e.message };
    throw e;
  }
  refresh();
  return { success: "أُوقف العرض — الأسعار عادت لأصلها." };
}

export async function deletePromotionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission({ promotion: ["manage"] });
  const id = idField.safeParse(formData.get("id"));
  if (!id.success) return { error: "عرض غير معروف." };
  try {
    await deletePromotion(id.data, session.user.id);
  } catch (e) {
    if (e instanceof PromotionError) return { error: e.message };
    throw e;
  }
  refresh();
  return { success: "حُذف العرض." };
}

const previewInput = z.object({
  scope: z.enum(["ALL", "CATEGORY", "PRODUCTS"]),
  categoryIds: z.array(z.string().max(40)).max(50),
  productIds: z.array(z.string().max(40)).max(500),
  percent: z.number(),
});

/** فحص الهامش قبل الحفظ. الهامش لمن يرى التكاليف فقط؛ غيره يرى الحالة (سليم/منخفض/مستثنى). */
export async function previewPromotionAction(raw: unknown) {
  const session = await requirePermission({ promotion: ["manage"] });
  const parsed = previewInput.safeParse(raw);
  if (!parsed.success) return null;
  const preview = await previewPromotion(parsed.data, await currentSellingRate());
  if (!preview) return null;
  const showMargin = roleCan(session.user.role, { cost: ["read"] });
  return { ...preview, rows: preview.rows.map((r) => ({ ...r, margin: showMargin ? r.margin : null })) };
}
