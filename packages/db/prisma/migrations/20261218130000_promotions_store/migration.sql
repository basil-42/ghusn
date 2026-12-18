-- AlterEnum (D-212: بانر إلى صفحة العروض)
ALTER TYPE "BannerLink" ADD VALUE 'OFFERS';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "wrapFreeSdg" DECIMAL(18,2),
ADD COLUMN     "wrapPromotionId" TEXT;

-- AlterTable
ALTER TABLE "OrderLine" ADD COLUMN     "listPriceSdg" DECIMAL(18,2),
ADD COLUMN     "promoPercent" DECIMAL(5,2),
ADD COLUMN     "promotionId" TEXT;

-- CreateIndex
CREATE INDEX "OrderLine_promotionId_idx" ON "OrderLine"("promotionId");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_wrapPromotionId_fkey" FOREIGN KEY ("wrapPromotionId") REFERENCES "Promotion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "Promotion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

