-- باركودات المصنع المكررة بين أصناف منتج واحد (D-178)
-- CreateTable
CREATE TABLE "SharedBarcode" (
    "code" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SharedBarcode_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE INDEX "SharedBarcode_productId_idx" ON "SharedBarcode"("productId");

-- AddForeignKey
ALTER TABLE "SharedBarcode" ADD CONSTRAINT "SharedBarcode_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

