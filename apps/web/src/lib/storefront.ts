import { createHash } from "node:crypto";
import {
  dec,
  isBannerDay,
  isLowStock,
  normalizeArabic,
  pickSeasonTile,
  searchTerms,
  shopDay,
  type SeasonTileState,
} from "@ghusn/core";
import { prisma, type Prisma } from "@ghusn/db";
import type { Locale } from "@/i18n/routing";
import { availableQtyByVariant, availableVariantIds } from "./orders";
import { imageFileKey, imageUrl } from "./product-images";
import { storeVariantLabel } from "./option-labels";
import { formatAmount } from "./format";
import { getStockSettings } from "./settings";
import { onlinePromoPrices, type PricedPromotion } from "./promotions";

/**
 * بيانات المتجر العام. ما يظهر: منتج بضاعة نشط «ظاهر في المتجر» في قسم نشط، وله متغيّر واحد
 * على الأقل نشط ومسعّر ومتوفر. لا تُعاد التكلفة ولا الهوامش ولا الكميات — «متوفر» فقط.
 * المتاح = الرصيد − المحجوز لطلبات لم يبدأ تجهيزها (lib/orders).
 */

const visibleProduct = {
  deletedAt: null,
  isActive: true,
  isWebVisible: true,
  type: "STOCK",
  category: { isActive: true },
} satisfies Prisma.ProductWhereInput;

/** متغيّر متاح للبيع أونلاين: نشط ومسعّر ومتاحه (الرصيد − المحجوز) أكبر من صفر. */
async function sellableVariant(): Promise<Prisma.ProductVariantWhereInput> {
  return { deletedAt: null, isActive: true, priceSdg: { not: null }, id: { in: await availableVariantIds() } };
}

const nameOf = (locale: Locale, ar: string, en: string | null) => (locale === "en" && en ? en : ar);

export interface StoreCategory {
  slug: string;
  name: string;
  count: number;
  imageUrl: string | null;
  /** الصورة بمقاسها الكبير (1200px) — لصور «عن غصن» الكبيرة (D-162) */
  photoUrl: string | null;
}

/** الأقسام التي فيها منتج متاح واحد على الأقل، بترتيبها في الإدارة. */
export async function listStoreCategories(locale: Locale): Promise<StoreCategory[]> {
  const sellable = await sellableVariant();
  const categories = await prisma.category.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
    select: {
      slug: true,
      nameAr: true,
      nameEn: true,
      imageKey: true,
      products: { where: { ...visibleProduct, variants: { some: sellable } }, select: { id: true } },
    },
  });
  return categories
    .filter((c) => c.products.length > 0)
    .map((c) => {
      // الصورة المرفوعة للقسم فقط — لا تُستعار صورة منتج (D-168)؛ بدونها يظهر رمز غصن
      const key = c.imageKey;
      return {
        slug: c.slug,
        name: locale === "en" ? c.nameEn : c.nameAr,
        count: c.products.length,
        imageUrl: key ? imageUrl(key, "thumb") : null,
        photoUrl: key ? imageUrl(key, "full") : null,
      };
    });
}

export interface StoreProductCard {
  id: string;
  name: string;
  category: string;
  /** أقل سعر بين المتغيّرات المتاحة بعد العروض (بالجنيه، عدد صحيح كنص). */
  priceSdg: string;
  /** عرض جارٍ على هذا السعر (D-212): السعر قبله ونسبته — null بلا عرض */
  listPriceSdg: string | null;
  promoPercent: string | null;
  hasOptions: boolean;
  /** المتغيّر الوحيد (أو الأرخص) — زر «+» في البطاقة يضيفه مباشرة إن لم تكن هناك خيارات. */
  defaultVariantId: string;
  imageUrl: string | null;
  /** صورة كاملة بلا منصة (D-148). */
  imageFull: boolean;
  /** ألوان المنتج المتوفرة (D-176): عددها ودرجات أول 5 لها درجة — null إن كان لوناً واحداً أو بلا ألوان. */
  colors: { count: number; dots: string[] } | null;
  createdAt: Date;
}

/** حقول البطاقة من قاعدة البيانات — مشتركة بين القوائم و«قد يعجبك أيضاً». */
function cardSelect(sellable: Prisma.ProductVariantWhereInput) {
  return {
    id: true,
    nameAr: true,
    nameEn: true,
    createdAt: true,
    categoryId: true,
    category: { select: { nameAr: true, nameEn: true } },
    images: { orderBy: { sortOrder: "asc" }, take: 1, select: { key: true, fullBleed: true } },
    variants: {
      where: sellable,
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        priceSdg: true,
        // للعروض فقط (استثناء ما تحت التكلفة) — لا تخرج من الخادم
        stockLevel: { select: { avgCostUsd: true } },
        colorValueId: true,
        colorValue: { select: { colorHex: true, sortOrder: true } },
      },
    },
  } satisfies Prisma.ProductSelect;
}

type CardRow = Prisma.ProductGetPayload<{ select: ReturnType<typeof cardSelect> }>;

/** عروض المتجر لأصناف البطاقات (D-212). */
function cardPromos(rows: readonly CardRow[]) {
  return onlinePromoPrices(
    rows.flatMap((p) =>
      p.variants.map((v) => ({
        variantId: v.id,
        productId: p.id,
        categoryId: p.categoryId,
        priceSdg: v.priceSdg ? dec(v.priceSdg.toString()).toFixed(0) : null,
        avgCostUsd: v.stockLevel?.avgCostUsd.toString() ?? "0",
      })),
    ),
  );
}

function toCard(locale: Locale, p: CardRow, promos: Map<string, PricedPromotion>): StoreProductCard {
  const priced = p.variants.map((v) => {
    const list = dec(v.priceSdg?.toString() ?? "0");
    const promo = promos.get(v.id);
    return { id: v.id, list, price: promo?.unitPriceSdg ?? list, percent: promo?.percent ?? null };
  });
  const cheapest = priced.reduce((a, b) => (b.price.lt(a.price) ? b : a));
  const image = p.images[0];
  return {
    id: p.id,
    name: nameOf(locale, p.nameAr, p.nameEn),
    category: locale === "en" ? p.category.nameEn : p.category.nameAr,
    priceSdg: cheapest.price.toFixed(0),
    listPriceSdg: cheapest.percent ? cheapest.list.toFixed(0) : null,
    promoPercent: cheapest.percent ? cheapest.percent.toFixed() : null,
    hasOptions: p.variants.length > 1,
    defaultVariantId: cheapest.id,
    imageUrl: image ? imageUrl(image.key, "thumb") : null,
    imageFull: image?.fullBleed ?? false,
    colors: cardColors(p.variants),
    createdAt: p.createdAt,
  };
}

function cardColors(variants: CardRow["variants"]): StoreProductCard["colors"] {
  // ألوان مختلفة (قيم خيارات D-177) بترتيبها في صفحة الخيارات
  const colors = new Map<string, { hex: string | null; order: number }>();
  for (const v of variants) {
    if (v.colorValueId && v.colorValue) {
      colors.set(v.colorValueId, { hex: v.colorValue.colorHex, order: v.colorValue.sortOrder });
    }
  }
  if (colors.size < 2) return null;
  const ordered = [...colors.values()].sort((a, b) => a.order - b.order);
  return { count: colors.size, dots: ordered.flatMap((c) => (c.hex ? [c.hex] : [])).slice(0, 5) };
}

export type StoreSort = "newest" | "price-asc" | "price-desc";

export async function listStoreProducts(
  locale: Locale,
  opts: {
    categorySlug?: string;
    occasionSlug?: string;
    q?: string;
    sort?: StoreSort;
    take?: number;
    /** صفحة «العروض» (D-212): المنتجات التي عليها عرض الآن فقط */
    onSale?: boolean;
  } = {},
): Promise<StoreProductCard[]> {
  const sellable = await sellableVariant();
  // البحث: كل كلمة (بعد توحيد الهمزات والتشكيل) في نص البحث — الاسم والقسم والمناسبات
  const terms = opts.q !== undefined ? searchTerms(opts.q) : [];
  if (opts.q !== undefined && terms.length === 0) return [];
  const products = await prisma.product.findMany({
    where: {
      ...visibleProduct,
      ...(opts.categorySlug ? { category: { isActive: true, slug: opts.categorySlug } } : {}),
      ...(opts.occasionSlug ? { occasions: { some: { occasion: { slug: opts.occasionSlug, isActive: true } } } } : {}),
      ...(terms.length ? { AND: terms.map((t) => ({ searchText: { contains: t } })) } : {}),
      variants: { some: sellable },
    },
    orderBy: { createdAt: "desc" },
    // بلا ترتيب بالسعر: الترتيب من قاعدة البيانات، فالحد يُطبَّق هناك (الاقتراحات، الصفوف)
    ...(opts.take && !opts.sort && !opts.onSale ? { take: opts.take } : {}),
    select: cardSelect(sellable),
  });
  const promos = await cardPromos(products);
  const all = products.map((p) => toCard(locale, p, promos));
  const cards = opts.onSale ? all.filter((c) => c.promoPercent) : all;
  if (opts.sort === "price-asc") cards.sort((a, b) => dec(a.priceSdg).comparedTo(b.priceSdg));
  if (opts.sort === "price-desc") cards.sort((a, b) => dec(b.priceSdg).comparedTo(a.priceSdg));
  return opts.take ? cards.slice(0, opts.take) : cards;
}

export async function getStoreCategory(locale: Locale, slug: string) {
  const c = await prisma.category.findFirst({
    where: { slug, isActive: true },
    select: { nameAr: true, nameEn: true },
  });
  return c ? { slug, name: locale === "en" ? c.nameEn : c.nameAr } : null;
}

export type StoreOptionKind = "COLOR" | "SIZE" | "VOLUME";

/** قيمة خيار بلغة المتجر (D-177) */
export interface StoreOptionValue {
  id: string;
  name: string;
  hex: string | null;
}

/** صف اختيار في صفحة المنتج: الألوان، ثم المقاسات، ثم الأحجام — كلٌّ بترتيب صفحة الخيارات */
export interface StoreDimension {
  kind: StoreOptionKind;
  values: StoreOptionValue[];
}

export interface StoreVariant {
  id: string;
  label: string;
  /** قيمة الصنف في كل صف (غائب = بلا قيمة في هذا الصف) */
  options: Partial<Record<StoreOptionKind, string>>;
  priceSdg: string;
  /** عرض جارٍ (D-212): السعر قبله ونسبته ونهايته — null بلا عرض */
  promo: { listPriceSdg: string; percent: string; name: string; endsDay: string } | null;
  /** «كمية محدودة»: المتاح عند حد التنبيه أو أقل (D-103). العدد نفسه لا يُرسل. */
  limited: boolean;
}

export interface StoreProduct {
  id: string;
  name: string;
  description: string | null;
  category: { slug: string; name: string };
  occasions: { slug: string; name: string }[];
  images: {
    full: string;
    medium: string;
    thumb: string;
    width: number;
    height: number;
    fullBleed: boolean;
    /** صورة لون معيّن (D-176): معرّف قيمة اللون — null = لكل الألوان */
    colorId: string | null;
  }[];
  dimensions: StoreDimension[];
  variants: StoreVariant[];
}

const optionSelect = { select: { id: true, nameAr: true, nameEn: true, colorHex: true, sortOrder: true } } as const;

export async function getStoreProduct(locale: Locale, id: string): Promise<StoreProduct | null> {
  const sellable = await sellableVariant();
  const p = await prisma.product.findFirst({
    where: { id, ...visibleProduct, variants: { some: sellable } },
    select: {
      id: true,
      nameAr: true,
      nameEn: true,
      descriptionAr: true,
      descriptionEn: true,
      lowStockQty: true,
      categoryId: true,
      category: { select: { slug: true, nameAr: true, nameEn: true } },
      occasions: {
        where: { occasion: { isActive: true } },
        orderBy: { occasion: { sortOrder: "asc" } },
        select: { occasion: { select: { slug: true, nameAr: true, nameEn: true } } },
      },
      images: {
        orderBy: { sortOrder: "asc" },
        select: { key: true, width: true, height: true, fullBleed: true, variant: { select: { colorValueId: true } } },
      },
      variants: {
        where: sellable,
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          size: true,
          color: true,
          volume: true,
          priceSdg: true,
          stockLevel: { select: { avgCostUsd: true } },
          colorValue: optionSelect,
          sizeValue: optionSelect,
          volumeValue: optionSelect,
        },
      },
    },
  });
  if (!p) return null;
  const [available, promos] = await Promise.all([
    availableQtyByVariant(p.variants.map((v) => v.id)),
    onlinePromoPrices(
      p.variants.map((v) => ({
        variantId: v.id,
        productId: p.id,
        categoryId: p.categoryId,
        priceSdg: v.priceSdg ? dec(v.priceSdg.toString()).toFixed(0) : null,
        avgCostUsd: v.stockLevel?.avgCostUsd.toString() ?? "0",
      })),
    ),
  ]);
  const { lowStockQty } = await getStockSettings();
  const localName = (o: { nameAr: string; nameEn: string | null }) => (locale === "en" && o.nameEn) || o.nameAr;
  // الصفوف: كل نوع له قيمة في صنف واحد على الأقل، بقيمه المختلفة مرتبة
  const KINDS = [
    { kind: "COLOR", pick: (v: (typeof p.variants)[number]) => v.colorValue },
    { kind: "SIZE", pick: (v: (typeof p.variants)[number]) => v.sizeValue },
    { kind: "VOLUME", pick: (v: (typeof p.variants)[number]) => v.volumeValue },
  ] as const;
  const dimensions: StoreDimension[] = KINDS.flatMap(({ kind, pick }) => {
    const values = new Map<string, NonNullable<ReturnType<typeof pick>>>();
    for (const v of p.variants) {
      const o = pick(v);
      if (o) values.set(o.id, o);
    }
    if (values.size === 0) return [];
    return [
      {
        kind,
        values: [...values.values()]
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((o) => ({ id: o.id, name: localName(o), hex: kind === "COLOR" ? o.colorHex : null })),
      },
    ];
  });
  return {
    id: p.id,
    name: nameOf(locale, p.nameAr, p.nameEn),
    // كل لغة بوصفها فقط — لا نص عربي في الصفحة الإنجليزية (D-104)
    description: (locale === "en" ? p.descriptionEn : p.descriptionAr) || null,
    category: { slug: p.category.slug, name: locale === "en" ? p.category.nameEn : p.category.nameAr },
    occasions: p.occasions.map(({ occasion: o }) => ({ slug: o.slug, name: locale === "en" ? o.nameEn : o.nameAr })),
    images: p.images.map((i) => ({
      full: imageUrl(i.key, "full"),
      medium: imageUrl(i.key, "medium"),
      thumb: imageUrl(i.key, "thumb"),
      width: i.width,
      height: i.height,
      fullBleed: i.fullBleed,
      colorId: i.variant?.colorValueId ?? null,
    })),
    dimensions,
    variants: p.variants.map((v) => ({
      id: v.id,
      label: storeVariantLabel(locale, v),
      options: Object.fromEntries(
        KINDS.flatMap(({ kind, pick }) => {
          const o = pick(v);
          return o ? [[kind, o.id]] : [];
        }),
      ),
      priceSdg: promos.get(v.id)?.unitPriceSdg.toFixed(0) ?? dec(v.priceSdg?.toString() ?? "0").toFixed(0),
      promo: (() => {
        const pr = promos.get(v.id);
        if (!pr) return null;
        // «حتى» = آخر يوم شامل (النهاية بداية اليوم التالي)
        const endsDay = shopDay(new Date(pr.endsAt.getTime() - 12 * 3600_000));
        return {
          listPriceSdg: pr.listPriceSdg.toFixed(0),
          percent: pr.percent.toFixed(),
          name: (locale === "en" && pr.nameEn) || pr.name,
          endsDay,
        };
      })(),
      limited: isLowStock(available.get(v.id) ?? 0, p.lowStockQty?.toString() ?? null, lowStockQty),
    })),
  };
}

/**
 * «قد يعجبك أيضاً» (D-103): منتجات من نفس القسم (الأحدث)، ثم تكملة من مناسبات المنتج نفسه.
 */
export async function listRelatedProducts(
  locale: Locale,
  product: Pick<StoreProduct, "id" | "category" | "occasions">,
  take = 5,
): Promise<StoreProductCard[]> {
  const sellable = await sellableVariant();
  const base = { ...visibleProduct, id: { not: product.id }, variants: { some: sellable } };
  const sameCategory = await prisma.product.findMany({
    where: { ...base, category: { isActive: true, slug: product.category.slug } },
    orderBy: { createdAt: "desc" },
    take,
    select: cardSelect(sellable),
  });
  const rows = [...sameCategory];
  const slugs = product.occasions.map((o) => o.slug);
  if (rows.length < take && slugs.length) {
    rows.push(
      ...(await prisma.product.findMany({
        where: {
          ...base,
          id: { notIn: [product.id, ...rows.map((r) => r.id)] },
          occasions: { some: { occasion: { slug: { in: slugs }, isActive: true } } },
        },
        orderBy: { createdAt: "desc" },
        take: take - rows.length,
        select: cardSelect(sellable),
      })),
    );
  }
  const promos = await cardPromos(rows);
  return rows.map((r) => toCard(locale, r, promos));
}

export interface StoreOccasion {
  slug: string;
  name: string;
  description: string | null;
  /** الأيقونة المربعة (دوائر المناسبات) — المرفوعة فقط (D-168). */
  imageUrl: string | null;
  /** الغلاف العريض 2:1 (بطاقة الموسم، أعلى صفحة المناسبة) — بلا بديل (D-102). */
  coverUrl: string | null;
  /** نسخة الغلاف 2000px للكمبيوتر (D-169)؛ الأغلفة الأقدم تُقدَّم بمقاس 1200 من نفس الرابط. */
  coverWideUrl: string | null;
}

/** المناسبات الظاهرة التي فيها منتج متاح واحد على الأقل (D-92). */
export async function listStoreOccasions(locale: Locale): Promise<StoreOccasion[]> {
  const sellable = await sellableVariant();
  const rows = await prisma.occasion.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: {
      products: {
        where: { product: { ...visibleProduct, variants: { some: sellable } } },
        take: 1,
        select: { productId: true },
      },
    },
  });
  return rows
    .filter((o) => o.products.length > 0)
    .map((o) => {
      // الصورة المرفوعة للمناسبة فقط — لا تُستعار صورة منتج (D-168)؛ بدونها يظهر رمز غصن
      const icon = o.imageKey;
      return {
        slug: o.slug,
        name: locale === "en" ? o.nameEn : o.nameAr,
        description: locale === "en" ? (o.descriptionEn ?? o.descriptionAr) : (o.descriptionAr ?? o.descriptionEn),
        imageUrl: icon ? imageUrl(icon, "thumb") : null,
        coverUrl: o.coverKey ? imageUrl(o.coverKey, "full") : null,
        coverWideUrl: o.coverKey ? imageUrl(o.coverKey, "wide") : null,
      };
    });
}

/** زر المناسبة الخاص (D-171): النص بلغة الزائر (الإنجليزي يرجع للعربي) والرسالة الجاهزة لواتساب. */
export interface OccasionCta {
  label: string;
  message: string;
}

export async function getStoreOccasion(
  locale: Locale,
  slug: string,
): Promise<(StoreOccasion & { cta: OccasionCta | null }) | null> {
  const o = await prisma.occasion.findFirst({ where: { slug, isActive: true } });
  if (!o) return null;
  const ctaLabel = locale === "en" ? o.ctaEn || o.ctaAr : o.ctaAr;
  return {
    cta: ctaLabel ? { label: ctaLabel, message: o.ctaMessage || ctaLabel } : null,
    slug: o.slug,
    name: locale === "en" ? o.nameEn : o.nameAr,
    description: locale === "en" ? (o.descriptionEn ?? o.descriptionAr) : (o.descriptionAr ?? o.descriptionEn),
    imageUrl: o.imageKey ? imageUrl(o.imageKey, "full") : null,
    coverUrl: o.coverKey ? imageUrl(o.coverKey, "full") : null,
    coverWideUrl: o.coverKey ? imageUrl(o.coverKey, "wide") : null,
  };
}

/** بانر الموسم اليوم (بتوقيت الخرطوم): أول مناسبة ظاهرة بالترتيب تقع اليوم في فترتها. */
export async function getSeasonBanner(locale: Locale, now = new Date()): Promise<StoreOccasion | null> {
  const today = shopDay(now);
  const rows = await prisma.occasion.findMany({
    where: { isActive: true, bannerStart: { not: null }, bannerEnd: { not: null } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const o = rows.find((r) =>
    isBannerDay(today, r.bannerStart ? shopDay(r.bannerStart) : null, r.bannerEnd ? shopDay(r.bannerEnd) : null),
  );
  if (!o) return null;
  return {
    slug: o.slug,
    name: locale === "en" ? o.nameEn : o.nameAr,
    description: locale === "en" ? (o.descriptionEn ?? o.descriptionAr) : (o.descriptionAr ?? o.descriptionEn),
    imageUrl: o.imageKey ? imageUrl(o.imageKey, "full") : null,
    coverUrl: o.coverKey ? imageUrl(o.coverKey, "full") : null,
    coverWideUrl: o.coverKey ? imageUrl(o.coverKey, "wide") : null,
  };
}

export interface SeasonTile {
  state: SeasonTileState;
  slug: string;
  name: string;
  coverUrl: string | null;
  /** أيام المحل (YYYY-MM-DD) — للشارة «حتى …» أو «من …». */
  start: string | null;
  end: string | null;
  /** عدد الهدايا المتاحة وأقل سعر — للسطر تحت الاسم (0 = لا يظهر). */
  count: number;
  minPriceSdg: string | null;
}

/**
 * بطاقة «هدايا الموسم» في الرئيسية (D-102): موسم فعّال ← أو يبدأ خلال 14 يوماً («قريباً») ← أو أول
 * مناسبة فيها منتجات. ثابتة بلا تبديل.
 */
export async function getSeasonTile(locale: Locale, now = new Date()): Promise<SeasonTile | null> {
  const sellable = await sellableVariant();
  const rows = await prisma.occasion.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: {
      _count: { select: { products: { where: { product: { ...visibleProduct, variants: { some: sellable } } } } } },
    },
  });
  const days = rows.map((o) => ({
    start: o.bannerStart ? shopDay(o.bannerStart) : null,
    end: o.bannerEnd ? shopDay(o.bannerEnd) : null,
    hasProducts: o._count.products > 0,
  }));
  const pick = pickSeasonTile(shopDay(now), days);
  if (!pick) return null;
  const o = rows[pick.index]!;
  const products = o._count.products ? await listStoreProducts(locale, { occasionSlug: o.slug }) : [];
  const min = products.reduce<string | null>((m, p) => (m === null || dec(p.priceSdg).lt(m) ? p.priceSdg : m), null);
  return {
    state: pick.state,
    slug: o.slug,
    name: locale === "en" ? o.nameEn : o.nameAr,
    coverUrl: o.coverKey ? imageUrl(o.coverKey, "medium") : null,
    start: days[pick.index]!.start,
    end: days[pick.index]!.end,
    count: products.length,
    minPriceSdg: min,
  };
}

export interface SearchSuggestions {
  products: {
    id: string;
    name: string;
    category: string;
    priceSdg: string;
    imageUrl: string | null;
    imageFull: boolean;
  }[];
  categories: { slug: string; name: string }[];
  occasions: { slug: string; name: string }[];
}

/** كل كلمات البحث موجودة في الاسم (بالعربي أو الإنجليزي) بعد التوحيد. */
const matchesAll = (terms: string[], ...names: (string | null | undefined)[]) => {
  const text = normalizeArabic(names.filter(Boolean).join(" "));
  return terms.every((t) => text.includes(t));
};

/**
 * اقتراحات البحث أثناء الكتابة (D-100): حتى 6 منتجات، و3 أقسام، و3 مناسبات — بنفس منطق صفحة البحث
 * (كل كلمة بعد توحيد الهمزات والتاء المربوطة). بلا تكلفة ولا كميات.
 */
export async function searchSuggestions(locale: Locale, q: string): Promise<SearchSuggestions> {
  const terms = searchTerms(q);
  if (terms.length === 0) return { products: [], categories: [], occasions: [] };
  const [products, categories, occasions] = await Promise.all([
    listStoreProducts(locale, { q, take: 6 }),
    prisma.category.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { slug: true, nameAr: true, nameEn: true },
    }),
    listStoreOccasions(locale),
  ]);
  return {
    products: products.map(({ id, name, category, priceSdg, imageUrl, imageFull }) => ({
      id,
      name,
      category,
      priceSdg,
      imageUrl,
      imageFull,
    })),
    categories: categories
      .filter((c) => matchesAll(terms, c.nameAr, c.nameEn))
      .slice(0, 3)
      .map((c) => ({ slug: c.slug, name: locale === "en" ? c.nameEn : c.nameAr })),
    occasions: occasions
      .filter((o) => matchesAll(terms, o.name))
      .slice(0, 3)
      .map((o) => ({ slug: o.slug, name: o.name })),
  };
}

export interface ProductShareInfo {
  id: string;
  name: string;
  category: { slug: string; name: string };
  occasions: { slug: string; name: string }[];
  /** مفتاح ملف الصورة الكبيرة في التخزين (لبطاقة المعاينة) */
  imageFile: string | null;
  imageMedium: string | null;
  available: boolean;
  /** السعر للبطاقة والعنوان: «185,000 ج.س» أو «من 120,000 ج.س» — فارغ إن لم يكن متاحاً */
  priceLabel: string | null;
  /** يتغيّر بتغيّر ما في البطاقة — يُضاف لرابط الصورة فتأخذ واتساب النسخة الجديدة */
  version: string;
}

/**
 * بيانات مشاركة المنتج (D-126): للمنتج المنشور في المتجر حتى لو نفد — فيعرض الرابط المشارَك «نفد حالياً»
 * ومنتجات مشابهة بدل صفحة خطأ. المخفي أو المحذوف يبقى غير موجود.
 */
export async function getProductShareInfo(locale: Locale, id: string): Promise<ProductShareInfo | null> {
  const p = await prisma.product.findFirst({
    where: { id, ...visibleProduct },
    select: {
      id: true,
      nameAr: true,
      nameEn: true,
      category: { select: { slug: true, nameAr: true, nameEn: true } },
      occasions: {
        where: { occasion: { isActive: true } },
        select: { occasion: { select: { slug: true, nameAr: true, nameEn: true } } },
      },
      images: { orderBy: { sortOrder: "asc" }, take: 1, select: { key: true } },
      variants: {
        where: { deletedAt: null, isActive: true, priceSdg: { not: null } },
        select: { id: true, priceSdg: true },
      },
    },
  });
  if (!p) return null;
  const ids = new Set(await availableVariantIds());
  const prices = p.variants.filter((v) => ids.has(v.id)).map((v) => dec(v.priceSdg?.toString() ?? "0"));
  const en = locale === "en";
  let priceLabel: string | null = null;
  if (prices.length) {
    const low = prices.reduce((a, b) => (b.lt(a) ? b : a));
    const many = prices.some((x) => !x.eq(low));
    const amount = formatAmount(low.toFixed(0), 0);
    priceLabel = en ? `${many ? "From " : ""}SDG ${amount}` : `${many ? "من " : ""}${amount} ج.س`;
  }
  const name = nameOf(locale, p.nameAr, p.nameEn);
  const key = p.images[0]?.key ?? null;
  return {
    id: p.id,
    name,
    category: { slug: p.category.slug, name: en ? p.category.nameEn : p.category.nameAr },
    occasions: p.occasions.map(({ occasion: o }) => ({ slug: o.slug, name: en ? o.nameEn : o.nameAr })),
    imageFile: key ? imageFileKey(key, "full") : null,
    imageMedium: key ? imageUrl(key, "medium") : null,
    available: prices.length > 0,
    priceLabel,
    version: createHash("sha1").update([name, priceLabel, key, locale].join("|")).digest("hex").slice(0, 10),
  };
}

/** بيانات مشاركة المناسبة: الاسم وصورة الغلاف (أو الأيقونة). */
export async function getOccasionShareInfo(locale: Locale, slug: string) {
  const o = await prisma.occasion.findFirst({ where: { slug, isActive: true } });
  if (!o) return null;
  const name = locale === "en" ? o.nameEn : o.nameAr;
  const key = o.coverKey ?? o.imageKey;
  return {
    slug: o.slug,
    name,
    imageFile: key ? imageFileKey(key, "full") : null,
    version: createHash("sha1").update([name, key, locale].join("|")).digest("hex").slice(0, 10),
  };
}
