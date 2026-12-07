-- الأدوار المخصّصة (D-194): «مديرة» و«موظفة» تتحولان إلى أدوار عادية بنفس صلاحياتهما وحدودهما تماماً،
-- والمستخدمون الحاليون يُربطون بها. حد الخصم وحد المصروف يُنسخان من إعدادات نقطة البيع، والأقسام المسموحة
-- من «staffAllowed» في أقسام المصاريف.

-- CreateTable
CREATE TABLE "StaffRole" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "items" TEXT[],
    "maxDiscountPercent" DECIMAL(5,2) NOT NULL,
    "expenseLimitSdg" INTEGER NOT NULL,
    "expenseCategoryIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffRole_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffRole_name_key" ON "StaffRole"("name");

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "staffRoleId" TEXT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_staffRoleId_fkey" FOREIGN KEY ("staffRoleId") REFERENCES "StaffRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- الدوران الافتراضيان (DEFAULT_ROLE_ITEMS في @ghusn/core)
INSERT INTO "StaffRole" ("id", "name", "description", "items", "maxDiscountPercent", "expenseLimitSdg", "expenseCategoryIds", "updatedAt")
SELECT v.id, v.name, v.description, v.items,
       COALESCE((SELECT (s."value"->>'maxDiscountPercent')::NUMERIC FROM "Setting" s WHERE s."key" = 'pos'), 10),
       COALESCE((SELECT (s."value"->>'staffExpenseLimitSdg')::INTEGER FROM "Setting" s WHERE s."key" = 'pos'), 50000),
       COALESCE(ARRAY(SELECT c."id" FROM "ExpenseCategory" c WHERE c."staffAllowed" ORDER BY c."sortOrder", c."name"), ARRAY[]::TEXT[]),
       CURRENT_TIMESTAMP
FROM (VALUES
  ('role_manager', 'مديرة', 'الكتالوج والشحنات والتقارير، بلا محافظ ولا إعدادات', ARRAY['pos.sell', 'pos.approve', 'sale.read', 'order.read', 'order.update', 'order.cancel', 'order.payment', 'product.read', 'product.edit', 'product.archive', 'category.edit', 'price.approve', 'stock.read', 'stock.adjust', 'stock.manage', 'supplier.read', 'supplier.edit', 'supplierPayment', 'shipment.read', 'shipment.edit', 'shipment.receive', 'shipmentCost', 'cost.read', 'margin', 'exchangeRate.read', 'exchangeRate.update', 'expense.create', 'expense.manage', 'report.daily', 'report.read', 'customer', 'customer.value']::TEXT[]),
  ('role_staff', 'موظفة', 'البيع وتجهيز الطلبات وإغلاق اليوم', ARRAY['pos.sell', 'order.read', 'order.update', 'product.read', 'stock.read', 'stock.adjust', 'exchangeRate.read', 'expense.create', 'report.daily', 'customer']::TEXT[])
) AS v(id, name, description, items);

UPDATE "User" SET "staffRoleId" = 'role_manager' WHERE "role" = 'MANAGER';
UPDATE "User" SET "staffRoleId" = 'role_staff' WHERE "role" = 'STAFF';
