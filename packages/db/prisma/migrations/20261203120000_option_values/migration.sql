-- خيارات المنتجات (D-177): قيم معرّفة (لون، مقاس، حجم) بالعربي والإنجليزي بدل النص الحر في كل صنف.
-- ينقل النصوص الحالية إلى قيم (المتشابه إملائياً قيمة واحدة)، ودرجات الألوان (D-176) إلى قيمها،
-- ويملأ الإنجليزي من القاموس (@ghusn/core optionDictionary) والنص اللاتيني والأرقام كما هي.

-- CreateEnum
CREATE TYPE "OptionKind" AS ENUM ('COLOR', 'SIZE', 'VOLUME');

-- CreateTable
CREATE TABLE "OptionValue" (
    "id" TEXT NOT NULL,
    "kind" "OptionKind" NOT NULL,
    "nameAr" TEXT NOT NULL,
    "nameEn" TEXT,
    "colorHex" VARCHAR(7),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OptionValue_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN "colorValueId" TEXT,
ADD COLUMN "sizeValueId" TEXT,
ADD COLUMN "volumeValueId" TEXT;

-- توحيد النص كما في normalizeArabic (@ghusn/core): أرقام لاتينية، بلا تشكيل/تطويل، أ/إ/آ ← ا، ة ← ه، ى/ئ ← ي، ؤ ← و
CREATE FUNCTION "ghusn_tmp_norm"(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(lower(
    translate(
      regexp_replace(normalize(translate(t, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), NFKC),
        '[ؐ-ًؚ-ٰٟۖ-ۭـ]', '', 'g'),
      'أإآٱةىؤئ', 'ااااهيوي')
  ), '\s+', ' ', 'g'))
$$;

WITH src AS (
  SELECT 'COLOR'::"OptionKind" AS kind, "color" AS raw, "colorHex" AS hex, "createdAt" FROM "ProductVariant" WHERE "color" IS NOT NULL
  UNION ALL
  SELECT 'SIZE'::"OptionKind", "size", NULL, "createdAt" FROM "ProductVariant" WHERE "size" IS NOT NULL
  UNION ALL
  SELECT 'VOLUME'::"OptionKind", "volume", NULL, "createdAt" FROM "ProductVariant" WHERE "volume" IS NOT NULL
), keyed AS (
  SELECT kind, regexp_replace(btrim(raw), '\s+', ' ', 'g') AS name, "ghusn_tmp_norm"(raw) AS key, hex, "createdAt" FROM src
), grouped AS (
  SELECT kind, key,
    (array_agg(name ORDER BY "createdAt", name))[1] AS name,
    (array_agg(upper(hex) ORDER BY "createdAt") FILTER (WHERE hex IS NOT NULL))[1] AS hex,
    count(*) AS uses,
    min("createdAt") AS first
  FROM keyed WHERE key <> '' GROUP BY kind, key
), dict(kind, key, en) AS (VALUES
  ('COLOR', 'احمر', 'Red'),
  ('COLOR', 'احمر غامق', 'Dark red'),
  ('COLOR', 'عنابي', 'Burgundy'),
  ('COLOR', 'خمري', 'Wine'),
  ('COLOR', 'وردي', 'Pink'),
  ('COLOR', 'وردي فاتح', 'Light pink'),
  ('COLOR', 'بمبي', 'Pink'),
  ('COLOR', 'فوشي', 'Fuchsia'),
  ('COLOR', 'زهري', 'Rose'),
  ('COLOR', 'روز', 'Rose'),
  ('COLOR', 'اسود', 'Black'),
  ('COLOR', 'ابيض', 'White'),
  ('COLOR', 'رمادي', 'Grey'),
  ('COLOR', 'فضي', 'Silver'),
  ('COLOR', 'ذهبي', 'Gold'),
  ('COLOR', 'ذهبي وردي', 'Rose gold'),
  ('COLOR', 'روز جولد', 'Rose gold'),
  ('COLOR', 'نود', 'Nude'),
  ('COLOR', 'بيج', 'Beige'),
  ('COLOR', 'كريمي', 'Cream'),
  ('COLOR', 'اوف وايت', 'Off-white'),
  ('COLOR', 'عاجي', 'Ivory'),
  ('COLOR', 'بني', 'Brown'),
  ('COLOR', 'بني فاتح', 'Light brown'),
  ('COLOR', 'عسلي', 'Honey'),
  ('COLOR', 'كراميل', 'Caramel'),
  ('COLOR', 'شوكولاته', 'Chocolate'),
  ('COLOR', 'موف', 'Mauve'),
  ('COLOR', 'بنفسجي', 'Purple'),
  ('COLOR', 'ليلكي', 'Lilac'),
  ('COLOR', 'ازرق', 'Blue'),
  ('COLOR', 'ازرق فاتح', 'Light blue'),
  ('COLOR', 'سماوي', 'Sky blue'),
  ('COLOR', 'كحلي', 'Navy'),
  ('COLOR', 'تركواز', 'Turquoise'),
  ('COLOR', 'اخضر', 'Green'),
  ('COLOR', 'اخضر فاتح', 'Light green'),
  ('COLOR', 'زيتي', 'Olive'),
  ('COLOR', 'مينت', 'Mint'),
  ('COLOR', 'اصفر', 'Yellow'),
  ('COLOR', 'برتقالي', 'Orange'),
  ('COLOR', 'مرجاني', 'Coral'),
  ('COLOR', 'كورال', 'Coral'),
  ('COLOR', 'خوخي', 'Peach'),
  ('COLOR', 'شفاف', 'Clear'),
  ('COLOR', 'متعدد الالوان', 'Multicolour'),
  ('COLOR', 'ملون', 'Multicolour'),
  ('SIZE', 'صغير', 'Small'),
  ('SIZE', 'صغيره', 'Small'),
  ('SIZE', 'متوسط', 'Medium'),
  ('SIZE', 'متوسطه', 'Medium'),
  ('SIZE', 'كبير', 'Large'),
  ('SIZE', 'كبيره', 'Large'),
  ('SIZE', 'كبير جدا', 'Extra large'),
  ('SIZE', 'كبيره جدا', 'Extra large'),
  ('SIZE', 'عايلي', 'Family'),
  ('SIZE', 'عايليه', 'Family'),
  ('SIZE', 'مقاس واحد', 'One size'),
  ('SIZE', 'فري سايز', 'Free size'),
  ('SIZE', 'اطفال', 'Kids'),
  ('VOLUME', 'صغير', 'Small'),
  ('VOLUME', 'كبير', 'Large'),
  ('VOLUME', 'عينه', 'Sample'),
  ('VOLUME', 'تستر', 'Tester')
), ranked AS (
  SELECT g.*, d.en,
    CASE
      WHEN g.kind = 'SIZE' THEN CASE
        WHEN upper(g.name) IN ('XXS', '2XS') THEN 1 WHEN upper(g.name) = 'XS' THEN 2 WHEN upper(g.name) = 'S' THEN 3
        WHEN upper(g.name) = 'M' THEN 4 WHEN upper(g.name) = 'L' THEN 5 WHEN upper(g.name) = 'XL' THEN 6
        WHEN upper(g.name) IN ('XXL', '2XL') THEN 7 WHEN upper(g.name) IN ('XXXL', '3XL') THEN 8
        WHEN g.key IN ('صغير', 'صغيره') THEN 20 WHEN g.key IN ('متوسط', 'متوسطه') THEN 21
        WHEN g.key IN ('كبير', 'كبيره') THEN 22 WHEN g.key IN ('كبير جدا', 'كبيره جدا') THEN 23
        WHEN g.key ~ '^[0-9]+$' THEN 100 + LEAST(g.key::numeric, 1000000)
        ELSE 2000000 END
      WHEN g.kind = 'VOLUME' THEN CASE
        WHEN g.key ~ '^[0-9]+([.][0-9]+)?' THEN LEAST(substring(g.key FROM '^[0-9]+(?:[.][0-9]+)?')::numeric, 1000000)
        ELSE 2000000 END
      ELSE -g.uses
    END AS rank
  FROM grouped g LEFT JOIN dict d ON d.kind = g.kind::text AND d.key = g.key
)
INSERT INTO "OptionValue" ("id", "kind", "nameAr", "nameEn", "colorHex", "sortOrder", "updatedAt")
SELECT
  'ov' || substr(md5(kind::text || ':' || key), 1, 23),
  kind,
  name,
  CASE
    WHEN name !~ '[؀-ۿ]' THEN name
    WHEN key ~ '^[0-9]+([.,][0-9]+)? ?(مل|ملل|مليلتر)$' THEN substring(key FROM '^[0-9]+(?:[.,][0-9]+)?') || ' ml'
    WHEN key ~ '^[0-9]+([.,][0-9]+)? ?(غ|غم|جم|جرام|غرام)$' THEN substring(key FROM '^[0-9]+(?:[.,][0-9]+)?') || ' g'
    WHEN key ~ '^[0-9]+([.,][0-9]+)? ?(لتر|ل)$' THEN substring(key FROM '^[0-9]+(?:[.,][0-9]+)?') || ' L'
    WHEN key ~ '^[0-9]+([.,][0-9]+)? ?(سم)$' THEN substring(key FROM '^[0-9]+(?:[.,][0-9]+)?') || ' cm'
    ELSE en
  END,
  CASE WHEN kind = 'COLOR' THEN hex END,
  (row_number() OVER (PARTITION BY kind ORDER BY rank, first, name))::int,
  CURRENT_TIMESTAMP
FROM ranked;

-- ربط الأصناف بقيمها، والنص العربي يصير اسم القيمة نفسه (توحيد «احمر» ← «أحمر»)
UPDATE "ProductVariant" v SET "colorValueId" = o."id", "color" = o."nameAr"
FROM "OptionValue" o WHERE o."kind" = 'COLOR' AND v."color" IS NOT NULL AND "ghusn_tmp_norm"(v."color") = "ghusn_tmp_norm"(o."nameAr");
UPDATE "ProductVariant" v SET "sizeValueId" = o."id", "size" = o."nameAr"
FROM "OptionValue" o WHERE o."kind" = 'SIZE' AND v."size" IS NOT NULL AND "ghusn_tmp_norm"(v."size") = "ghusn_tmp_norm"(o."nameAr");
UPDATE "ProductVariant" v SET "volumeValueId" = o."id", "volume" = o."nameAr"
FROM "OptionValue" o WHERE o."kind" = 'VOLUME' AND v."volume" IS NOT NULL AND "ghusn_tmp_norm"(v."volume") = "ghusn_tmp_norm"(o."nameAr");

-- نص فارغ (مسافات فقط) لم يُربط ← لا خيار
UPDATE "ProductVariant" SET "color" = NULL WHERE "color" IS NOT NULL AND "colorValueId" IS NULL;
UPDATE "ProductVariant" SET "size" = NULL WHERE "size" IS NOT NULL AND "sizeValueId" IS NULL;
UPDATE "ProductVariant" SET "volume" = NULL WHERE "volume" IS NOT NULL AND "volumeValueId" IS NULL;

DROP FUNCTION "ghusn_tmp_norm"(text);

-- درجة اللون صارت على القيمة (D-176 ← D-177)
ALTER TABLE "ProductVariant" DROP COLUMN "colorHex";

-- CreateIndex
CREATE INDEX "OptionValue_kind_sortOrder_idx" ON "OptionValue"("kind", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "OptionValue_kind_nameAr_key" ON "OptionValue"("kind", "nameAr");

-- CreateIndex
CREATE INDEX "ProductVariant_colorValueId_idx" ON "ProductVariant"("colorValueId");

-- CreateIndex
CREATE INDEX "ProductVariant_sizeValueId_idx" ON "ProductVariant"("sizeValueId");

-- CreateIndex
CREATE INDEX "ProductVariant_volumeValueId_idx" ON "ProductVariant"("volumeValueId");

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_sizeValueId_fkey" FOREIGN KEY ("sizeValueId") REFERENCES "OptionValue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_colorValueId_fkey" FOREIGN KEY ("colorValueId") REFERENCES "OptionValue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_volumeValueId_fkey" FOREIGN KEY ("volumeValueId") REFERENCES "OptionValue"("id") ON DELETE SET NULL ON UPDATE CASCADE;
