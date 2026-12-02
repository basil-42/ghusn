-- زر خاص اختياري لصفحة المناسبة (D-171)
ALTER TABLE "Occasion" ADD COLUMN "ctaAr" TEXT,
ADD COLUMN "ctaEn" TEXT,
ADD COLUMN "ctaMessage" TEXT;
