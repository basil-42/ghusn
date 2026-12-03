import { optionKey, suggestOptionEn, type OptionValueKind } from "@ghusn/core";
import { Prisma, prisma } from "@ghusn/db";
import { z } from "zod";

/**
 * خيارات المنتجات (D-177): قيم الألوان والمقاسات والأحجام، معرّفة مرة بالعربي والإنجليزي.
 * الصنف يحمل معرّف القيمة، ونصّه العربي (color/size/volume) نسخة من اسمها تبقى عليها كل الشاشات
 * والإيصالات؛ تعديل الاسم يحدّث النسخ في نفس المعاملة.
 */

type Tx = Prisma.TransactionClient;

export const KIND_LABELS: Record<OptionValueKind, string> = { COLOR: "اللون", SIZE: "المقاس", VOLUME: "الحجم" };

/** عمود النص وعلاقة القيمة في الصنف لكل نوع. */
export const KIND_FIELDS = {
  COLOR: { text: "color", id: "colorValueId" },
  SIZE: { text: "size", id: "sizeValueId" },
  VOLUME: { text: "volume", id: "volumeValueId" },
} as const satisfies Record<OptionValueKind, { text: string; id: string }>;

export class OptionError extends Error {}

export interface OptionValueView {
  id: string;
  kind: OptionValueKind;
  nameAr: string;
  nameEn: string | null;
  hex: string | null;
  isActive: boolean;
}

const toView = (v: {
  id: string;
  kind: OptionValueKind;
  nameAr: string;
  nameEn: string | null;
  colorHex: string | null;
  isActive: boolean;
}): OptionValueView => ({
  id: v.id,
  kind: v.kind,
  nameAr: v.nameAr,
  nameEn: v.nameEn,
  hex: v.colorHex,
  isActive: v.isActive,
});

const ORDER = [{ sortOrder: "asc" }, { createdAt: "asc" }] satisfies Prisma.OptionValueOrderByWithRelationInput[];

/** كل القيم لقوائم الاختيار في نموذج المنتج (الموقوفة تُرسل ليظهر اسمها في الأصناف القديمة). */
export async function optionValuesForForm(): Promise<Record<OptionValueKind, OptionValueView[]>> {
  const rows = await prisma.optionValue.findMany({ orderBy: ORDER });
  const out: Record<OptionValueKind, OptionValueView[]> = { COLOR: [], SIZE: [], VOLUME: [] };
  for (const r of rows) out[r.kind].push(toView(r));
  return out;
}

const liveVariant = { deletedAt: null, product: { deletedAt: null } } satisfies Prisma.ProductVariantWhereInput;

/** قيم نوع واحد بعدد المنتجات التي تستخدم كل قيمة (صفحة «الخيارات»). */
export async function listOptionValues(kind: OptionValueKind) {
  const rows = await prisma.optionValue.findMany({ where: { kind }, orderBy: ORDER });
  const field = KIND_FIELDS[kind].id;
  // عدد المنتجات (لا الأصناف): منتج بلون أحمر في مقاسين = منتج واحد
  const products = await prisma.productVariant.findMany({
    where: { ...liveVariant, [field]: { in: rows.map((r) => r.id) } },
    select: { productId: true, [field]: true },
    distinct: ["productId", field],
  });
  const counts = new Map<string, number>();
  for (const p of products as unknown as Record<string, string>[]) {
    const id = p[field];
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return rows.map((r) => ({ ...toView(r), products: counts.get(r.id) ?? 0 }));
}

/** عدد القيم المستخدمة بلا اسم إنجليزي — رقم تبويب «الخيارات» (D-177). */
export const missingEnglishWhere = {
  isActive: true,
  OR: [{ nameEn: null }, { nameEn: "" }],
  AND: [
    {
      OR: [
        { colorVariants: { some: liveVariant } },
        { sizeVariants: { some: liveVariant } },
        { volumeVariants: { some: liveVariant } },
      ],
    },
  ],
} satisfies Prisma.OptionValueWhereInput;

export async function countMissingEnglish(): Promise<number> {
  return prisma.optionValue.count({ where: missingEnglishWhere });
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export const optionValueInput = z.object({
  kind: z.enum(["COLOR", "SIZE", "VOLUME"]),
  nameAr: z.string().trim().min(1, "اكتبي الاسم بالعربي").max(40, "الاسم أطول من 40 حرفاً"),
  nameEn: z
    .string()
    .trim()
    .max(40, "الاسم الإنجليزي أطول من 40 حرفاً")
    .nullish()
    .transform((v) => v || null),
  hex: z
    .string()
    .trim()
    .regex(HEX, "درجة اللون غير صحيحة")
    .nullish()
    .transform((v) => v?.toUpperCase() || null),
});
export type OptionValueInput = z.infer<typeof optionValueInput>;

const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

async function findByKey(tx: Tx, kind: OptionValueKind, name: string, exceptId?: string) {
  const key = optionKey(name);
  const all = await tx.optionValue.findMany({ where: { kind } });
  return all.find((v) => v.id !== exceptId && optionKey(v.nameAr) === key) ?? null;
}

async function nextSort(tx: Tx, kind: OptionValueKind) {
  const last = await tx.optionValue.findFirst({ where: { kind }, orderBy: { sortOrder: "desc" } });
  return (last?.sortOrder ?? 0) + 1;
}

/** قيمة جديدة من صفحة الخيارات أو من نموذج المنتج. اسم موجود (ولو بإملاء آخر) ← خطأ واضح. */
export async function createOptionValue(input: OptionValueInput): Promise<OptionValueView> {
  const nameAr = cleanName(input.nameAr);
  return prisma.$transaction(async (tx) => {
    const dup = await findByKey(tx, input.kind, nameAr);
    if (dup)
      throw new OptionError(`«${dup.nameAr}» موجود مسبقاً${dup.isActive ? "" : " (موقوف — فعّليه من صفحة الخيارات)"}.`);
    const created = await tx.optionValue.create({
      data: {
        kind: input.kind,
        nameAr,
        nameEn: input.nameEn ?? suggestOptionEn(input.kind, nameAr),
        colorHex: input.kind === "COLOR" ? input.hex : null,
        sortOrder: await nextSort(tx, input.kind),
      },
    });
    return toView(created);
  });
}

/**
 * قيمة بالنص (الاستيراد من Excel والإنشاء السريع): الموجودة بأي إملاء، وإلا تُنشأ بالعربي
 * مع اقتراح الإنجليزي من القاموس (وإلا تظهر في «بلا إنجليزي»).
 */
export async function findOrCreateOptionValue(tx: Tx, kind: OptionValueKind, name: string) {
  const nameAr = cleanName(name);
  const found = await findByKey(tx, kind, nameAr);
  if (found) return found;
  return tx.optionValue.create({
    data: { kind, nameAr, nameEn: suggestOptionEn(kind, nameAr), sortOrder: await nextSort(tx, kind) },
  });
}

/** تعديل الاسمين والدرجة والإيقاف؛ تغيير الاسم العربي يحدّث نص الأصناف ونص البحث لمنتجاتها. */
export async function updateOptionValue(
  id: string,
  input: Omit<OptionValueInput, "kind"> & { isActive: boolean },
  refreshSearch: (tx: Tx, productId: string) => Promise<void>,
): Promise<void> {
  const nameAr = cleanName(input.nameAr);
  await prisma.$transaction(async (tx) => {
    const current = await tx.optionValue.findUnique({ where: { id } });
    if (!current) throw new OptionError("القيمة غير موجودة.");
    const dup = await findByKey(tx, current.kind, nameAr, id);
    if (dup) throw new OptionError(`«${dup.nameAr}» موجود مسبقاً.`);
    await tx.optionValue.update({
      where: { id },
      data: {
        nameAr,
        nameEn: input.nameEn,
        colorHex: current.kind === "COLOR" ? input.hex : null,
        isActive: input.isActive,
      },
    });
    const { text, id: field } = KIND_FIELDS[current.kind];
    if (nameAr !== current.nameAr || input.nameEn !== current.nameEn) {
      const variants = await tx.productVariant.findMany({ where: { [field]: id }, select: { productId: true } });
      if (nameAr !== current.nameAr) {
        await tx.productVariant.updateMany({ where: { [field]: id }, data: { [text]: nameAr } });
      }
      for (const productId of new Set(variants.map((v) => v.productId))) await refreshSearch(tx, productId);
    }
  });
}

/** نقل القيمة خطوة لأعلى أو لأسفل في ترتيب نوعها (يعيد ترقيم النوع كله 1..n). */
export async function moveOptionValue(id: string, direction: -1 | 1): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const current = await tx.optionValue.findUnique({ where: { id } });
    if (!current) return;
    const list = await tx.optionValue.findMany({ where: { kind: current.kind }, orderBy: ORDER });
    const i = list.findIndex((v) => v.id === id);
    const j = i + direction;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    for (const [n, v] of list.entries()) {
      if (v.sortOrder !== n + 1) await tx.optionValue.update({ where: { id: v.id }, data: { sortOrder: n + 1 } });
    }
  });
}
