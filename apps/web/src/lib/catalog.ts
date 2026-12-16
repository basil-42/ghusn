import {
  buildSearchText,
  checkBarcode,
  sharedBarcodes,
  cleanOptions,
  formatSku,
  internalBarcode,
  normalizeArabic,
  priceRange,
  productStockState,
  searchTerms,
  storeReadiness,
  validateVariants,
  variantLabel,
  type StoreReadinessItem,
  type VariantIssue,
} from "@ghusn/core";
import { Prisma, prisma, type ProductType, type StockUnit } from "@ghusn/db";
import { z } from "zod";
import { setProductOccasions } from "./occasions";
import { getStockSettings } from "./settings";
import { KIND_LABELS, findOrCreateOptionValue } from "./options";

export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  STOCK: "بضاعة للبيع",
  MATERIAL: "مادة تغليف (داخلية)",
};
export const STOCK_UNIT_LABELS: Record<StockUnit, string> = { PIECE: "حبة", METER: "متر", SHEET: "ورقة" };

export const PAGE_SIZE = 30;

// ---------- القراءة ----------

export async function listCategories() {
  return prisma.category.findMany({ orderBy: { sortOrder: "asc" } });
}

/**
 * خيارات الأقسام للنماذج في المتصفح: الاسم والمعرّف فقط.
 * لا تُمرَّر سجلات الأقسام الكاملة لمكوّنات المتصفح — فيها الهوامش (للمالك والمديرة فقط).
 */
export async function listCategoryOptions(includeId?: string) {
  return prisma.category.findMany({
    where: { OR: [{ isActive: true }, ...(includeId ? [{ id: includeId }] : [])] },
    orderBy: { sortOrder: "asc" },
    select: { id: true, nameAr: true, defaultWrapSize: true },
  });
}

/** منتج يظهر في المتجر (نشط، بضاعة، «ظاهر في المتجر») وينقصه شيء من قائمة الجاهزية (D-106). */
const incompleteForStore = {
  isActive: true,
  isWebVisible: true,
  type: "STOCK",
  OR: [
    { variants: { none: { deletedAt: null, isActive: true, priceSdg: { not: null } } } },
    { images: { none: {} } },
    { nameEn: null },
    { nameEn: "" },
    { descriptionAr: null },
    { descriptionAr: "" },
    { descriptionEn: null },
    { descriptionEn: "" },
    { occasions: { none: {} } },
  ],
} satisfies Prisma.ProductWhereInput;

/** عدد منتجات المتجر الناقصة — للرابط أعلى قائمة المنتجات. */
export const countIncompleteForStore = () =>
  prisma.product.count({ where: { deletedAt: null, ...incompleteForStore } });

/** نواقص المنتج للمتجر، أو null إن لم يكن ظاهراً فيه (لا معنى للجاهزية عندها). */
export function productReadiness(p: {
  isActive: boolean;
  isWebVisible: boolean;
  type: string;
  nameEn: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  variants: { isActive: boolean; priceSdg: unknown }[];
  _count: { images: number; occasions: number };
}): StoreReadinessItem[] | null {
  if (!p.isActive || !p.isWebVisible || p.type !== "STOCK") return null;
  return storeReadiness({
    hasPrice: p.variants.some((v) => v.isActive && v.priceSdg !== null),
    imageCount: p._count.images,
    nameEn: p.nameEn,
    descriptionAr: p.descriptionAr,
    descriptionEn: p.descriptionEn,
    occasionCount: p._count.occasions,
  });
}

export const READINESS_LABELS: Record<StoreReadinessItem, string> = {
  price: "سعر",
  image: "صورة",
  nameEn: "اسم إنجليزي",
  descriptionAr: "وصف عربي",
  descriptionEn: "وصف إنجليزي",
  occasion: "مناسبة",
};

export type ProductStatusFilter = "out" | "low" | "noprice" | "web" | "hidden" | "incomplete";
export type ProductSort = "new" | "name" | "stock" | "sales";
export const PRODUCT_STATUS_FILTERS: readonly ProductStatusFilter[] = [
  "out",
  "low",
  "noprice",
  "web",
  "hidden",
  "incomplete",
];
export const PRODUCT_SORTS: readonly ProductSort[] = ["new", "name", "stock", "sales"];

/** كمية كل منتج بضاعة (مجموع متغيراته النشطة) وحدّ نفاده — للفلاتر والترتيب (D-201). */
async function productStock(): Promise<Map<string, { qty: Prisma.Decimal; threshold: Prisma.Decimal }>> {
  const { lowStockQty } = await getStockSettings();
  const rows = await prisma.$queryRaw<{ id: string; qty: Prisma.Decimal; threshold: Prisma.Decimal }[]>`
    SELECT p."id", COALESCE(SUM(l."qty"), 0) AS "qty", COALESCE(p."lowStockQty", ${lowStockQty}) AS "threshold"
      FROM "Product" p
      LEFT JOIN "ProductVariant" v ON v."productId" = p."id" AND v."deletedAt" IS NULL AND v."isActive"
      LEFT JOIN "StockLevel" l ON l."variantId" = v."id"
     WHERE p."deletedAt" IS NULL AND p."type" = 'STOCK'
     GROUP BY p."id"`;
  return new Map(rows.map((r) => [r.id, { qty: r.qty, threshold: r.threshold }]));
}

/** المبيع خلال 30 يوماً لكل منتج: البيع ناقص المرتجع من دفتر الحركات (محل ومتجر). */
async function productSales30(): Promise<Map<string, number>> {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await prisma.$queryRaw<{ id: string; sold: Prisma.Decimal }[]>`
    SELECT v."productId" AS "id", -SUM(m."qty") AS "sold"
      FROM "StockMovement" m JOIN "ProductVariant" v ON v."id" = m."variantId"
     WHERE m."kind" IN ('SALE', 'RETURN') AND m."createdAt" >= ${since}
     GROUP BY v."productId"`;
  return new Map(rows.map((r) => [r.id, Number(r.sold)]));
}

function idsByState(stock: Awaited<ReturnType<typeof productStock>>, state: "OUT" | "LOW"): string[] {
  return [...stock]
    .filter(([, s]) => productStockState(s.qty.toString(), s.threshold.toString()) === state)
    .map(([id]) => id);
}

function statusWhere(
  status: ProductStatusFilter | undefined,
  stock: Awaited<ReturnType<typeof productStock>>,
): Prisma.ProductWhereInput {
  switch (status) {
    case "out":
      return { id: { in: idsByState(stock, "OUT") } };
    case "low":
      return { id: { in: idsByState(stock, "LOW") } };
    case "noprice":
      return { type: "STOCK", variants: { some: { deletedAt: null, isActive: true, priceSdg: null } } };
    case "web":
      return { isWebVisible: true, isActive: true };
    case "hidden":
      return { isWebVisible: false };
    case "incomplete":
      return incompleteForStore;
    default:
      return {};
  }
}

/**
 * قائمة المنتجات (D-201): بحث وقسم وحالة وترتيب، أو المؤرشفة. كل منتج معه كمية كل متغير ومجموعها وحالته،
 * والعدّادات لكل حالة (بنفس البحث والقسم).
 */
export async function listProducts({
  q,
  categoryId,
  status,
  sort = "new",
  archived = false,
  page = 1,
}: {
  q?: string;
  categoryId?: string;
  status?: ProductStatusFilter;
  sort?: ProductSort;
  archived?: boolean;
  page?: number;
}) {
  const terms = searchTerms(q ?? "");
  const base: Prisma.ProductWhereInput = {
    ...(categoryId ? { categoryId } : {}),
    // كل كلمة يجب أن توجد في نص البحث الموحّد (فهرس trigram يسرّع ILIKE)
    AND: terms.map((t) => ({ searchText: { contains: t } })),
  };
  const stock = await productStock();
  const active = { ...base, deletedAt: null };
  const where: Prisma.ProductWhereInput = archived
    ? { ...base, deletedAt: { not: null } }
    : { ...active, ...statusWhere(status, stock) };

  // ترتيب بالكمية أو المبيع يُحسب في الذاكرة (الكتالوج مئات لا آلاف)
  let pageIds: string[] | null = null;
  let total: number;
  if (!archived && (sort === "stock" || sort === "sales")) {
    const ids = (await prisma.product.findMany({ where, select: { id: true, nameAr: true } })).sort((a, b) =>
      a.nameAr.localeCompare(b.nameAr, "ar"),
    );
    const sales = sort === "sales" ? await productSales30() : null;
    const metric = (id: string) =>
      sales ? -(sales.get(id) ?? 0) : Number(stock.get(id)?.qty ?? Number.POSITIVE_INFINITY);
    ids.sort((a, b) => metric(a.id) - metric(b.id));
    total = ids.length;
    pageIds = ids.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => p.id);
  } else {
    total = await prisma.product.count({ where });
  }

  const orderBy: Prisma.ProductOrderByWithRelationInput = archived
    ? { deletedAt: "desc" }
    : sort === "name"
      ? { nameAr: "asc" }
      : { createdAt: "desc" };
  const rows = await prisma.product.findMany({
    where: pageIds ? { id: { in: pageIds } } : where,
    ...(pageIds ? {} : { orderBy, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    include: {
      category: { select: { nameAr: true } },
      variants: {
        where: { deletedAt: null },
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          sku: true,
          barcode: true,
          size: true,
          color: true,
          volume: true,
          isActive: true,
          priceSdg: true,
          stockLevel: { select: { qty: true } },
        },
      },
      images: { orderBy: { sortOrder: "asc" }, take: 1, select: { key: true } },
      _count: { select: { images: true, occasions: true } },
    },
  });
  const items = pageIds ? pageIds.map((id) => rows.find((r) => r.id === id)).filter((r) => r !== undefined) : rows;
  const { lowStockQty } = await getStockSettings();
  return {
    total,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    items: items.map((p) => {
      const live = p.variants.filter((v) => v.isActive);
      const qty = live.reduce((sum, v) => sum.plus(v.stockLevel?.qty ?? 0), new Prisma.Decimal(0));
      return {
        ...p,
        stockQty: p.type === "STOCK" ? qty.toString() : null,
        stockState:
          p.type === "STOCK" ? productStockState(qty.toString(), (p.lowStockQty ?? lowStockQty).toString()) : null,
        price: priceRange(live.map((v) => v.priceSdg?.toString() ?? null)),
      };
    }),
  };
}

/** عدّاد كل حالة بنفس البحث والقسم، والمؤرشفة (D-201). */
export async function productStatusCounts({ q, categoryId }: { q?: string; categoryId?: string }) {
  const terms = searchTerms(q ?? "");
  const base: Prisma.ProductWhereInput = {
    deletedAt: null,
    ...(categoryId ? { categoryId } : {}),
    AND: terms.map((t) => ({ searchText: { contains: t } })),
  };
  const stock = await productStock();
  const count = (status?: ProductStatusFilter) =>
    prisma.product.count({ where: { ...base, ...statusWhere(status, stock) } });
  const [all, out, low, noprice, web, hidden, incomplete, archived] = await Promise.all([
    count(),
    count("out"),
    count("low"),
    count("noprice"),
    count("web"),
    count("hidden"),
    count("incomplete"),
    prisma.product.count({ where: { ...base, deletedAt: { not: null } } }),
  ]);
  return { all, out, low, noprice, web, hidden, incomplete, archived };
}

export async function getProduct(id: string) {
  return prisma.product.findFirst({
    where: { id, deletedAt: null },
    include: {
      category: { select: { nameAr: true } },
      variants: {
        where: { deletedAt: null },
        orderBy: { sortOrder: "asc" },
        include: { colorValue: { select: { colorHex: true } } },
      },
      images: { orderBy: { sortOrder: "asc" } },
      occasions: { select: { occasionId: true } },
    },
  });
}

// ---------- التحقق ----------

// حقل نصي اختياري: فارغ أو null أو غائب ← null
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `النص أطول من ${max} حرفاً`)
    .nullish()
    .transform((v) => v || null);

const variantInput = z.object({
  id: z.string().optional(),
  size: optional(40),
  color: optional(40),
  volume: optional(40),
  /**
   * خيارات المنتجات (D-177): معرّف القيمة من القائمة (نموذج المنتج). بدونه يُستعمل النص أعلاه
   * (الاستيراد والإنشاء السريع) فتُطابق قيمة موجودة بأي إملاء أو تُنشأ.
   */
  colorId: z.string().max(40).nullish(),
  sizeId: z.string().max(40).nullish(),
  volumeId: z.string().max(40).nullish(),
  barcode: optional(40),
  isActive: z.boolean().default(true),
});

export const productInput = z.object({
  nameAr: z.string().trim().min(2, "اكتبي اسم المنتج بالعربي").max(120, "الاسم طويل جداً"),
  nameEn: optional(120),
  descriptionAr: optional(2000),
  descriptionEn: optional(2000),
  categoryId: z.string().min(1, "اختاري القسم"),
  type: z.enum(["STOCK", "MATERIAL"]),
  unit: z.enum(["PIECE", "METER", "SHEET"]),
  trackExpiry: z.boolean(),
  isActive: z.boolean(),
  isWebVisible: z.boolean(),
  /** المناسبات (D-92) — غير موجودة = لا تغيير (الإنشاء السريع والاستيراد). */
  occasionIds: z.array(z.string().min(1).max(40)).max(30).optional(),
  /** حد «قارب على النفاد» لهذا المنتج (D-94) — غير موجود = لا تغيير، null = الحد العام. */
  lowStockQty: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,3})?$/)
    .nullable()
    .optional(),
  /** حجم التغليف (D-165) — غير موجود = لا تغيير، null = حجم القسم. */
  wrapSize: z.enum(["SMALL", "MEDIUM", "LARGE", "NONE"]).nullable().optional(),
  variants: z.array(variantInput),
});
export type ProductInput = z.infer<typeof productInput>;

const ISSUE_MESSAGES: Record<VariantIssue["code"], (i: VariantIssue) => string> = {
  NO_VARIANTS: () => "أضيفي متغيّراً واحداً على الأقل.",
  TOO_MANY_VARIANTS: () => "عدد المتغيرات أكبر من المسموح (50).",
  MISSING_OPTIONS: (i) => `المتغيّر رقم ${"index" in i ? i.index + 1 : ""}: اكتبي المقاس أو اللون أو الحجم.`,
  DUPLICATE_OPTIONS: (i) => `المتغيّر رقم ${"index" in i ? i.index + 1 : ""} مكرر.`,
  DUPLICATE_BARCODE: (i) => `الباركود في المتغيّر رقم ${"index" in i ? i.index + 1 : ""} مكرر.`,
};

export class CatalogError extends Error {}

type VariantOptionsResolved = ProductInput["variants"][number] & {
  colorValueId: string | null;
  sizeValueId: string | null;
  volumeValueId: string | null;
};

/**
 * يحوّل خيارات كل صنف إلى قيم (D-177) ويملأ النص العربي من اسم القيمة. القيمة الموقوفة مقبولة فقط
 * لصنف كان يحملها أصلاً (لا تُختار لصنف جديد).
 */
async function resolveVariantOptions(
  tx: Tx,
  variants: ProductInput["variants"],
  existing: {
    id: string;
    colorValueId: string | null;
    sizeValueId: string | null;
    volumeValueId: string | null;
  }[] = [],
): Promise<VariantOptionsResolved[]> {
  const ids = variants.flatMap((v) => [v.colorId, v.sizeId, v.volumeId].filter((x): x is string => !!x));
  const values = new Map(
    (await tx.optionValue.findMany({ where: { id: { in: ids } } })).map((v) => [v.id, v] as const),
  );
  const kinds = [
    { kind: "COLOR", text: "color", id: "colorId", field: "colorValueId" },
    { kind: "SIZE", text: "size", id: "sizeId", field: "sizeValueId" },
    { kind: "VOLUME", text: "volume", id: "volumeId", field: "volumeValueId" },
  ] as const;
  const out: VariantOptionsResolved[] = [];
  for (const v of variants) {
    const prev = v.id ? existing.find((e) => e.id === v.id) : undefined;
    const resolved = { ...v, colorValueId: null, sizeValueId: null, volumeValueId: null } as VariantOptionsResolved;
    for (const k of kinds) {
      const id = v[k.id];
      if (id) {
        const value = values.get(id);
        if (!value || value.kind !== k.kind) throw new CatalogError(`${KIND_LABELS[k.kind]}: قيمة غير معروفة.`);
        if (!value.isActive && prev?.[k.field] !== value.id) {
          throw new CatalogError(`«${value.nameAr}» موقوف — فعّليه من صفحة الخيارات أو اختاري غيره.`);
        }
        resolved[k.text] = value.nameAr;
        resolved[k.field] = value.id;
      } else if (v[k.text]?.trim()) {
        const value = await findOrCreateOptionValue(tx, k.kind, v[k.text]!);
        resolved[k.text] = value.nameAr;
        resolved[k.field] = value.id;
      } else {
        resolved[k.text] = null;
      }
    }
    out.push(resolved);
  }
  return out;
}

function checkVariants<T extends ProductInput["variants"][number]>(variants: T[]) {
  const issue = validateVariants(variants)[0];
  if (issue) throw new CatalogError(ISSUE_MESSAGES[issue.code](issue));
  return variants.map((v, index) => {
    if (!v.barcode) return { ...cleanOptions(v), index };
    const check = checkBarcode(v.barcode);
    // كل أنواع الباركود مقبولة (D-178): رقم التحقق تنبيه في النموذج فقط، والصيغة وحدها تمنع
    if (!check.ok) throw new CatalogError(`باركود المتغيّر رقم ${index + 1}: أرقام وحروف لاتينية فقط.`);
    return { ...cleanOptions(v), barcode: check.value, index };
  });
}

/** صنف تغيّر باركوده إلى باركود غصن لأن المصنع كرّر رقمه (D-178) — تُطبع ملصقات لمخزونه الموجود. */
export interface Relabel {
  variantId: string;
  label: string;
  qty: string;
}

/**
 * باركود المصنع المكرر بين أصناف المنتج (D-178): نفس الرقم على صنفين في النموذج، أو على صنف محفوظ
 * من قبل، أو رقم سُجّل مكرراً لهذا المنتج ← تُفرَّغ خاناته (فتأخذ باركود غصن) ويُعاد الرقم ليُمنع.
 * رقم مكرر مسجّل لمنتج آخر ← خطأ واضح.
 */
async function splitSharedBarcodes<T extends { id?: string; barcode?: string | null }>(
  tx: Tx,
  productId: string | null,
  variants: T[],
  existing: { id: string; barcode: string }[] = [],
): Promise<{ variants: T[]; shared: Set<string> }> {
  const normalized = variants.map((v) => {
    const check = v.barcode ? checkBarcode(v.barcode) : null;
    return check?.ok ? { ...v, barcode: check.value } : v;
  });
  const shared = new Set(sharedBarcodes(normalized.map((v) => v.barcode)).keys());
  for (const v of normalized) {
    if (v.barcode && existing.some((e) => e.id !== v.id && e.barcode === v.barcode)) shared.add(v.barcode);
  }
  const codes = normalized.flatMap((v) => (v.barcode ? [v.barcode] : []));
  const blocked = codes.length
    ? await tx.sharedBarcode.findMany({
        where: { code: { in: codes } },
        include: { product: { select: { nameAr: true } } },
      })
    : [];
  for (const b of blocked) {
    if (b.productId !== productId) {
      throw new CatalogError(
        `«${b.code}» باركود مصنع مكرر بين ألوان «${b.product.nameAr}» — اتركي الخانة فارغة ليأخذ باركود غصن وملصقة.`,
      );
    }
    shared.add(b.code);
  }
  return {
    variants: normalized.map((v) => (v.barcode && shared.has(v.barcode) ? { ...v, barcode: null } : v)),
    shared,
  };
}

/** يسجّل الأرقام المكررة للمنتج، ويعطي أي صنف محفوظ يحملها باركود غصن (مع ملصقات بقدر مخزونه). */
async function blockSharedBarcodes(tx: Tx, productId: string, shared: Set<string>): Promise<Relabel[]> {
  if (shared.size === 0) return [];
  for (const code of shared) {
    await tx.sharedBarcode.upsert({ where: { code }, create: { code, productId }, update: {} });
  }
  const holders = await tx.productVariant.findMany({
    where: { productId, barcode: { in: [...shared] } },
    include: { product: { select: { nameAr: true } }, stockLevel: { select: { qty: true } } },
  });
  const relabel: Relabel[] = [];
  for (const v of holders) {
    await tx.productVariant.update({ where: { id: v.id }, data: { barcode: await nextInternalBarcode(tx) } });
    if (v.deletedAt) continue;
    const qty = v.stockLevel?.qty;
    relabel.push({
      variantId: v.id,
      label: [v.product.nameAr, variantLabel(v)].filter(Boolean).join(" · "),
      qty: qty && qty.gt(0) ? qty.toFixed(0) : "0",
    });
  }
  return relabel;
}

// ---------- الكتابة ----------

type Tx = Prisma.TransactionClient;

async function nextSequence(tx: Tx, name: "sku_seq" | "internal_barcode_seq"): Promise<bigint> {
  const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval(${name}::regclass) AS n`;
  if (!row) throw new Error(`sequence ${name} failed`);
  return row.n;
}

async function nextInternalBarcode(tx: Tx): Promise<string> {
  // نادر جداً: باركود مصنع يبدأ بـ 200 بنفس الرقم — نتخطاه
  for (;;) {
    const code = internalBarcode(await nextSequence(tx, "internal_barcode_seq"));
    if (!(await tx.productVariant.findUnique({ where: { barcode: code }, select: { id: true } }))) return code;
  }
}

/** نص البحث الموحّد: الاسمان والقسم والمناسبات والمتغيّرات (يبحث به المتجر ولوحة الإدارة). */
export async function refreshSearchText(tx: Tx, productId: string) {
  const p = await tx.product.findUniqueOrThrow({
    where: { id: productId },
    include: {
      category: true,
      variants: {
        where: { deletedAt: null },
        include: {
          colorValue: { select: { nameEn: true } },
          sizeValue: { select: { nameEn: true } },
          volumeValue: { select: { nameEn: true } },
        },
      },
      occasions: { include: { occasion: { select: { nameAr: true, nameEn: true } } } },
    },
  });
  const searchText = buildSearchText([
    p.nameAr,
    p.nameEn,
    p.category.nameAr,
    p.category.nameEn,
    ...p.occasions.flatMap((o) => [o.occasion.nameAr, o.occasion.nameEn]),
    // الاسم الإنجليزي للخيارات (D-177) — «red» يجد المنتج الأحمر في المتجر الإنجليزي
    ...p.variants.flatMap((v) => [
      v.sku,
      v.barcode,
      v.size,
      v.color,
      v.volume,
      v.sizeValue?.nameEn,
      v.colorValue?.nameEn,
      v.volumeValue?.nameEn,
    ]),
  ]);
  await tx.product.update({ where: { id: productId }, data: { searchText } });
}

function productData(input: ProductInput) {
  return {
    nameAr: input.nameAr,
    nameEn: input.nameEn,
    descriptionAr: input.descriptionAr,
    descriptionEn: input.descriptionEn,
    categoryId: input.categoryId,
    type: input.type,
    unit: input.unit,
    trackExpiry: input.trackExpiry,
    isActive: input.isActive,
    // مواد التغليف داخلية ولا تظهر في المتجر
    isWebVisible: input.type === "STOCK" && input.isWebVisible,
    ...(input.lowStockQty !== undefined ? { lowStockQty: input.lowStockQty } : {}),
    ...(input.wrapSize !== undefined ? { wrapSize: input.wrapSize } : {}),
  };
}

/** تحويل أخطاء التفرّد في قاعدة البيانات إلى رسالة واضحة. */
function mapDbError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new CatalogError("هذا الباركود مستخدم لمنتج آخر.");
  }
  throw error;
}

export async function createProduct(input: ProductInput, userId: string): Promise<string> {
  try {
    return await prisma.$transaction(async (tx) => {
      const split = await splitSharedBarcodes(tx, null, await resolveVariantOptions(tx, input.variants));
      const variants = checkVariants(split.variants);
      const product = await tx.product.create({ data: { ...productData(input), createdById: userId } });
      for (const v of variants) {
        await tx.productVariant.create({
          data: {
            productId: product.id,
            sku: formatSku(await nextSequence(tx, "sku_seq")),
            barcode: v.barcode ?? (await nextInternalBarcode(tx)),
            size: v.size,
            color: v.color,
            volume: v.volume,
            sizeValueId: v.sizeValueId,
            colorValueId: v.colorValueId,
            volumeValueId: v.volumeValueId,
            isActive: v.isActive,
            sortOrder: v.index,
          },
        });
      }
      await blockSharedBarcodes(tx, product.id, split.shared);
      if (input.occasionIds) await setProductOccasions(tx, product.id, input.occasionIds);
      await refreshSearchText(tx, product.id);
      return product.id;
    });
  } catch (error) {
    mapDbError(error);
  }
}

export const OPTION_KINDS = ["volume", "size", "color"] as const;
export type OptionKind = (typeof OPTION_KINDS)[number];

/**
 * إنشاء سريع من شاشة الشحنة (D-84): الاسم والقسم والنوع والوحدة، ومتغيّرات اختيارية من نوع
 * واحد (مثل الحجم: 50ml، 100ml). يمر بنفس createProduct (SKU، الباركود، البحث)، والصور
 * والوصف تُكمَّل لاحقاً من صفحة المنتج. يعيد المتغيّرات لإضافتها للبنود مباشرة.
 */
export async function quickCreateProduct(
  input: {
    nameAr: string;
    categoryId: string;
    type: "STOCK" | "MATERIAL";
    unit: "PIECE" | "METER" | "SHEET";
    trackExpiry: boolean;
    optionKind: OptionKind;
    options: string[];
    barcode: string | null;
  },
  userId: string,
) {
  const options = [...new Set(input.options.map((o) => o.trim()).filter(Boolean))];
  if (options.length > 1 && input.barcode) {
    throw new CatalogError("باركود المصنع لمتغيّر واحد فقط — أضيفي باركودات المتغيرات من صفحة المنتج.");
  }
  const variants = (options.length ? options : [null]).map((o) => ({
    size: input.optionKind === "size" ? o : null,
    color: input.optionKind === "color" ? o : null,
    volume: input.optionKind === "volume" ? o : null,
    barcode: options.length <= 1 ? input.barcode : null,
    isActive: true,
  }));
  const category = await prisma.category.findFirst({ where: { id: input.categoryId, isActive: true } });
  if (!category) throw new CatalogError("اختاري القسم.");
  const productId = await createProduct(
    {
      nameAr: input.nameAr,
      nameEn: null,
      descriptionAr: null,
      descriptionEn: null,
      categoryId: input.categoryId,
      type: input.type,
      unit: input.unit,
      trackExpiry: input.trackExpiry,
      isActive: true,
      isWebVisible: false,
      variants,
    },
    userId,
  );
  const created = await prisma.productVariant.findMany({
    where: { productId },
    orderBy: { sortOrder: "asc" },
    select: { id: true, sku: true, size: true, color: true, volume: true },
  });
  return created.map((v) => ({
    variantId: v.id,
    label: [input.nameAr, variantLabel(v)].filter(Boolean).join(" · "),
    sku: v.sku,
    unit: input.unit,
  }));
}

export async function updateProduct(id: string, input: ProductInput): Promise<{ relabel: Relabel[] }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id, deletedAt: null },
        include: { variants: { where: { deletedAt: null } } },
      });
      if (!existing) throw new CatalogError("المنتج غير موجود.");
      const split = await splitSharedBarcodes(
        tx,
        id,
        await resolveVariantOptions(tx, input.variants, existing.variants),
        existing.variants,
      );
      const variants = checkVariants(split.variants);
      await tx.product.update({ where: { id }, data: productData(input) });

      const ownIds = new Set(existing.variants.map((v) => v.id));
      const keptIds = new Set(variants.flatMap((v) => (v.id ? [v.id] : [])));
      for (const keptId of keptIds) {
        if (!ownIds.has(keptId)) throw new CatalogError("متغيّر غير معروف.");
      }

      // المتغيّر المحذوف يُؤرشف (قد يكون له مخزون أو مبيعات لاحقاً) — لا يُحذف فعلياً
      const removed = existing.variants.filter((v) => !keptIds.has(v.id)).map((v) => v.id);
      if (removed.length) {
        await tx.productVariant.updateMany({ where: { id: { in: removed } }, data: { deletedAt: new Date() } });
        // صور لون صنف حُذف تصير «لكل الألوان» (D-176)
        await tx.productImage.updateMany({ where: { variantId: { in: removed } }, data: { variantId: null } });
      }

      for (const v of variants) {
        const data = {
          size: v.size,
          color: v.color,
          volume: v.volume,
          sizeValueId: v.sizeValueId,
          colorValueId: v.colorValueId,
          volumeValueId: v.volumeValueId,
          isActive: v.isActive,
          sortOrder: v.index,
        };
        if (v.id) {
          // باركود فارغ عند التعديل = إبقاء الحالي
          await tx.productVariant.update({
            where: { id: v.id },
            data: v.barcode ? { ...data, barcode: v.barcode } : data,
          });
        } else {
          await tx.productVariant.create({
            data: {
              ...data,
              productId: id,
              sku: formatSku(await nextSequence(tx, "sku_seq")),
              barcode: v.barcode ?? (await nextInternalBarcode(tx)),
            },
          });
        }
      }
      const relabel = await blockSharedBarcodes(tx, id, split.shared);
      if (input.occasionIds) await setProductOccasions(tx, id, input.occasionIds);
      await refreshSearchText(tx, id);
      return { relabel };
    });
  } catch (error) {
    if (error instanceof CatalogError) throw error;
    mapDbError(error);
  }
}

/** لقطة المنتج لسجل التدقيق (D-114): الحقول الأساسية والمتغيّرات وباركوداتها. */
export async function productAuditSnapshot(id: string): Promise<Record<string, unknown> | null> {
  const p = await prisma.product.findUnique({
    where: { id },
    include: {
      category: { select: { nameAr: true } },
      variants: { where: { deletedAt: null }, orderBy: { sortOrder: "asc" } },
    },
  });
  if (!p) return null;
  return {
    nameAr: p.nameAr,
    nameEn: p.nameEn,
    category: p.category.nameAr,
    type: p.type === "MATERIAL" ? "مادة تغليف" : "بضاعة",
    unit: p.unit,
    isActive: p.isActive,
    isWebVisible: p.isWebVisible,
    trackExpiry: p.trackExpiry,
    lowStockQty: p.lowStockQty?.toString() ?? null,
    wrapSize: p.wrapSize ? WRAP_LABELS[p.wrapSize] : "حسب القسم",
    variants: p.variants
      .map((v) => [variantLabel(v) || "أساسي", v.barcode, v.isActive ? "" : "موقوف"].filter(Boolean).join(" "))
      .join("، "),
  };
}

const WRAP_LABELS = { SMALL: "صغير", MEDIUM: "وسط", LARGE: "كبير", NONE: "لا يُغلّف" } as const;

export const PRODUCT_FIELD_LABELS: Record<string, string> = {
  nameAr: "الاسم",
  nameEn: "الاسم بالإنجليزي",
  category: "القسم",
  type: "النوع",
  unit: "الوحدة",
  isActive: "نشط",
  isWebVisible: "يظهر في المتجر",
  trackExpiry: "يتتبع الصلاحية",
  lowStockQty: "حد النفاد",
  wrapSize: "حجم التغليف",
  variants: "المتغيّرات والباركود",
};

/** استرجاع منتج مؤرشف (D-201): يعود نشطاً، ومخفياً من المتجر إلا إن طُلب إظهاره. */
export async function restoreProduct(id: string, showInStore: boolean): Promise<boolean> {
  const { count } = await prisma.product.updateMany({
    where: { id, deletedAt: { not: null } },
    data: { deletedAt: null, isActive: true, isWebVisible: showInStore },
  });
  return count > 0;
}

/**
 * إظهار/إخفاء منتجات في المتجر دفعة واحدة (D-209): منتجات البيع النشطة غير المؤرشفة فقط، وما حالته
 * كالمطلوب أصلاً لا يُلمس. يعيد ما تغيّر فعلاً (للتدقيق و«تراجع»).
 */
export async function setProductsWebVisible(
  ids: string[],
  visible: boolean,
): Promise<{ id: string; nameAr: string }[]> {
  return prisma.$transaction(async (tx) => {
    const targets = await tx.product.findMany({
      where: { id: { in: ids }, deletedAt: null, isActive: true, type: "STOCK", isWebVisible: !visible },
      select: { id: true, nameAr: true },
    });
    if (targets.length) {
      await tx.product.updateMany({
        where: { id: { in: targets.map((t) => t.id) } },
        data: { isWebVisible: visible },
      });
    }
    return targets;
  });
}

/** أرشفة (حذف منطقي) — يختفي من القوائم ويبقى في السجلات. */
export async function archiveProduct(id: string): Promise<void> {
  await prisma.product.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), isActive: false } });
}

/**
 * «هل تقصدين؟» (D-202): أقرب 3 أسماء منتجات نشطة لبحث بلا نتيجة، بتشابه الحروف (pg_trgm) على نص البحث
 * الموحّد (عربي وإنجليزي بعد توحيد الحروف) — «بابيا» ← «لوشن بابايا».
 */
export async function suggestProductNames(q: string): Promise<{ id: string; name: string }[]> {
  const term = normalizeArabic(q).slice(0, 60);
  if (term.length < 3) return [];
  return prisma.$queryRaw<{ id: string; name: string }[]>`
    SELECT p."id", p."nameAr" AS "name"
      FROM "Product" p
     WHERE p."deletedAt" IS NULL AND word_similarity(${term}, p."searchText") >= 0.4
     ORDER BY word_similarity(${term}, p."searchText") DESC, p."nameAr"
     LIMIT 3`;
}
