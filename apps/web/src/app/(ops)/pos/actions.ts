"use server";

import { CUSTOMER_SEGMENT_LABELS, dec, normalizePhone, toLatinDigits } from "@ghusn/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { findSharedBarcode } from "@/lib/barcode-lookup";
import { flash } from "@/lib/flash";
import { customerCardByPhone } from "@/lib/customers";
import { saleSchema } from "@/lib/sale-schema";
import { SaleError, createSale, findPosItems } from "@/lib/sales";
import { RETURN_REASONS } from "@/lib/return-reasons";
import {
  ReturnError,
  cancelReturnRequest,
  cashOutCredit,
  createReturn,
  findSaleForReturn,
  requestLateReturn,
} from "@/lib/returns";
import { ShiftError, closeShift, openShift } from "@/lib/shifts";

export type FormState = { error?: string; success?: string };

const clean = (v: string) =>
  toLatinDigits(v)
    .replace(/[,\s٬]/g, "")
    .replace("٫", ".");
const whole = (label: string) =>
  z
    .string()
    .transform(clean)
    .refine((v) => /^\d{1,12}$/.test(v), `${label}: رقم صحيح بالجنيه`);

export async function openShiftAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission({ pos: ["sell"] });
  // D-146: البداية رصيد الخزنة في النظام؛ المعدود اختياري («عددتُ الدرج ووجدت غير ذلك»)
  const raw = formData.get("countedCash");
  let count: { countedSdg: string; note: string | null } | null = null;
  if (raw !== null) {
    const parsed = whole("المعدود في الدرج").safeParse(String(raw));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message };
    const note =
      String(formData.get("note") ?? "")
        .trim()
        .slice(0, 300) || null;
    count = { countedSdg: dec(parsed.data).toFixed(2), note };
  }
  try {
    await openShift(session.user.id, count);
  } catch (e) {
    if (e instanceof ShiftError) return { error: e.message };
    throw e;
  }
  revalidatePath("/pos");
  redirect("/pos");
}

export async function closeShiftAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission({ pos: ["sell"] });
  // D-147: «عددتُ الدرج — المبلغ مطابق» يرسل المتوقع الذي رأته؛ وإلا المعدود والملاحظة
  let count: { countedSdg: string; note: string | null } | { matchedExpected: string };
  if (formData.get("matched") === "1") {
    const seen = whole("النقد المتوقع").safeParse(String(formData.get("expectedSeen") ?? ""));
    if (!seen.success) return { error: "حدّثي الصفحة ثم أعيدي المحاولة." };
    count = { matchedExpected: dec(seen.data).toFixed(2) };
  } else {
    const counted = whole("النقد المعدود").safeParse(String(formData.get("countedCash") ?? ""));
    if (!counted.success) return { error: counted.error.issues[0]?.message };
    const note =
      String(formData.get("note") ?? "")
        .trim()
        .slice(0, 300) || null;
    count = { countedSdg: dec(counted.data).toFixed(2), note };
  }
  try {
    await closeShift(String(formData.get("shiftId") ?? ""), { id: session.user.id, role: session.user.role }, count);
  } catch (e) {
    if (e instanceof ShiftError) return { error: e.message };
    throw e;
  }
  revalidatePath("/pos");
  await flash("أُغلقت الوردية — هذا ملخصها.");
  redirect(`/pos/shift?closed=${String(formData.get("shiftId"))}`);
}

export type CustomerCard = { name: string | null; badge: string | null; purchases: number; lastNote: string | null };

/** عند كتابة رقم مسجّل في نقطة البيع: اسمه وتصنيفه وآخر ملاحظة (D-116). */
export async function lookupCustomerAction(phoneInput: string): Promise<CustomerCard | null> {
  await requirePermission({ pos: ["sell"] });
  const phone = normalizePhone(String(phoneInput).slice(0, 20), "SD");
  if (!phone) return null;
  const card = await customerCardByPhone(phone);
  return card
    ? {
        name: card.name,
        badge: card.segment ? CUSTOMER_SEGMENT_LABELS[card.segment] : null,
        purchases: card.purchases,
        lastNote: card.lastNote,
      }
    : null;
}

export async function findItemsAction(query: string) {
  await requirePermission({ pos: ["sell"] });
  return findPosItems(String(query).slice(0, 80));
}

/** باركود مصنع مكرر بين ألوان (D-178): لا يُباع به — نص الرسالة للبائعة، أو null. */
export async function sharedBarcodeMessageAction(code: string): Promise<string | null> {
  await requirePermission({ pos: ["sell"] });
  const shared = await findSharedBarcode(String(code).trim().slice(0, 64));
  return shared
    ? `«${String(code).trim()}» باركود مصنع مكرر بين ألوان «${shared.name}» — امسحي ملصقة غصن على العلبة.`
    : null;
}

export type SaleResult = { ok: true; id: string } | { error: string };

export async function createSaleAction(input: unknown): Promise<SaleResult> {
  const session = await requirePermission({ pos: ["sell"] });
  const parsed = saleSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  try {
    const sale = await createSale(
      { ...parsed.data, creditReturnId: parsed.data.creditReturnId ?? null },
      session.user.id,
    );
    revalidatePath("/pos/shift");
    return { ok: true, id: sale.id };
  } catch (e) {
    if (e instanceof SaleError) return { error: e.message };
    throw e;
  }
}

// ---------- المرتجعات (D-81) ----------

export async function findSaleForReturnAction(number: string) {
  await requirePermission({ pos: ["sell"] });
  return findSaleForReturn(String(number).slice(0, 30));
}

const returnSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]{20,32}$/),
    saleId: z.string().min(1),
    lines: z
      .array(
        z.object({
          saleLineId: z.string().min(1),
          qty: z
            .string()
            .transform(clean)
            .refine((v) => /^\d{1,6}(\.\d{1,3})?$/.test(v), "الكمية غير صحيحة"),
          damagedQty: z
            .string()
            .transform(clean)
            .refine((v) => /^\d{1,6}(\.\d{1,3})?$/.test(v), "التالف غير صحيح"),
        }),
      )
      .min(1)
      .max(100),
    mode: z.enum(["REFUND", "EXCHANGE"]),
    refundMethod: z.enum(["CASH", "BANKAK"]),
    reference: z
      .string()
      .trim()
      .max(60)
      .nullish()
      .transform((v) => v || null),
    reasonCode: z.enum(RETURN_REASONS, { message: "اختاري سبب المرتجع" }),
    reason: z
      .string()
      .trim()
      .max(200)
      .nullish()
      .transform((v) => v || null),
  })
  .refine((v) => v.reasonCode !== "OTHER" || v.reason, { message: "اكتبي السبب مع «أخرى»", path: ["reason"] });

export async function createReturnAction(input: unknown): Promise<SaleResult> {
  const session = await requirePermission({ pos: ["sell"] });
  const parsed = returnSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  try {
    const r = await createReturn(parsed.data, session.user.id);
    revalidatePath("/pos/shift");
    return { ok: true, id: r.id };
  } catch (e) {
    if (e instanceof ReturnError || e instanceof SaleError) return { error: e.message };
    throw e;
  }
}

/** مرتجع بعد المدة: طلب اعتماد يصل للمالك (D-150). */
export async function requestLateReturnAction(input: unknown): Promise<{ ok: true } | { error: string }> {
  const session = await requirePermission({ pos: ["sell"] });
  const parsed = z
    .object({
      saleId: z.string().min(1).max(40),
      reason: z.string().trim().min(3, "اكتبي سبب المرتجع للمالك").max(200),
    })
    .safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  try {
    await requestLateReturn(parsed.data.saleId, parsed.data.reason, session.user);
  } catch (e) {
    if (e instanceof ReturnError) return { error: e.message };
    throw e;
  }
  revalidatePath("/admin/return-requests");
  return { ok: true };
}

export async function cancelReturnRequestAction(id: unknown): Promise<{ ok: true } | { error: string }> {
  const session = await requirePermission({ pos: ["sell"] });
  try {
    await cancelReturnRequest(String(id ?? "").slice(0, 40), session.user);
  } catch (e) {
    if (e instanceof ReturnError) return { error: e.message };
    throw e;
  }
  revalidatePath("/admin/return-requests");
  return { ok: true };
}

export async function cashOutCreditAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requirePermission({ pos: ["sell"] });
  const id = String(formData.get("returnId") ?? "");
  try {
    await cashOutCredit(id);
  } catch (e) {
    if (e instanceof ReturnError || e instanceof SaleError) return { error: e.message };
    throw e;
  }
  revalidatePath(`/pos/returns/${id}`);
  return { success: "سُجّل الرد النقدي — سلّمي المبلغ للعميل من الدرج." };
}
