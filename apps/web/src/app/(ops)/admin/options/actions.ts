"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { refreshSearchText } from "@/lib/catalog";
import {
  OptionError,
  createOptionValue,
  moveOptionValue,
  optionValueInput,
  updateOptionValue,
  type OptionValueView,
} from "@/lib/options";

export type OptionActionResult = { ok: true; value?: OptionValueView } | { ok: false; error: string };

const fail = (error: unknown): OptionActionResult => {
  if (error instanceof OptionError) return { ok: false, error: error.message };
  throw error;
};

function refresh() {
  revalidatePath("/admin/options");
  revalidatePath("/admin/products", "layout");
  // أسماء الخيارات ودرجاتها تظهر في المتجر
  revalidatePath("/", "layout");
}

/** قيمة جديدة — من صفحة الخيارات أو من نموذج المنتج («+ إضافة كلون جديد»). */
export async function createOptionValueAction(input: unknown): Promise<OptionActionResult> {
  await requirePermission({ product: ["update"] });
  const parsed = optionValueInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة." };
  try {
    const value = await createOptionValue(parsed.data);
    refresh();
    return { ok: true, value };
  } catch (error) {
    return fail(error);
  }
}

export async function updateOptionValueAction(id: string, input: unknown): Promise<OptionActionResult> {
  await requirePermission({ product: ["update"] });
  const parsed = optionValueInput.omit({ kind: true }).extend({ isActive: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة." };
  try {
    await updateOptionValue(String(id), parsed.data, refreshSearchText);
    refresh();
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function moveOptionValueAction(id: string, direction: -1 | 1): Promise<void> {
  await requirePermission({ product: ["update"] });
  await moveOptionValue(String(id), direction === -1 ? -1 : 1);
  refresh();
}
