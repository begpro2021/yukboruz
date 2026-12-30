-- CreateEnum
CREATE TYPE "ReportReason" AS ENUM ('FAKE', 'WRONG_INFO', 'OFFENSIVE', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('NEW', 'DONE');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "suspendedAt" TIMESTAMP(3),
ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Cargo" ADD COLUMN     "removedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL,
    "reporterId" TEXT,
    "targetId" TEXT NOT NULL,
    "cargoId" TEXT,
    "reason" "ReportReason" NOT NULL,
    "note" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Block" (
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Block_pkey" PRIMARY KEY ("blockerId","blockedId")
);

-- CreateIndex
CREATE INDEX "Report_status_createdAt_idx" ON "Report"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Report_targetId_idx" ON "Report"("targetId");

-- CreateIndex
CREATE INDEX "Block_blockedId_idx" ON "Block"("blockedId");

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_cargoId_fkey" FOREIGN KEY ("cargoId") REFERENCES "Cargo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Block" ADD CONSTRAINT "Block_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Block" ADD CONSTRAINT "Block_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Bir haydovchi bitta yukka bitta faol taklif beradi: eski takrorlardan eng yangisi qoladi.
UPDATE "Bid" SET "status" = 'REJECTED', "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" IN (
  SELECT "id" FROM (
    SELECT "id", row_number() OVER (PARTITION BY "cargoId", "driverId" ORDER BY "createdAt" DESC, "id" DESC) AS "place"
    FROM "Bid" WHERE "status" = 'PENDING'
  ) AS "offers"
  WHERE "place" > 1
);
CREATE UNIQUE INDEX "Bid_one_pending_per_driver" ON "Bid"("cargoId", "driverId") WHERE "status" = 'PENDING';

-- Eski server yopilgan e'londagi kutayotgan takliflarni yopmasdi: haydovchi kelmaydigan javobni kutib turmasin.
UPDATE "Bid" SET "status" = 'REJECTED', "updatedAt" = CURRENT_TIMESTAMP
WHERE "status" = 'PENDING' AND "cargoId" IN (SELECT "id" FROM "Cargo" WHERE "status" <> 'OPEN');

-- Eski server raqamni yozilganidek saqlardi: "90 123 45 67" +901234567, "8 90 ..." +890..., "8 998 90 ..." +899890..., "00998 90 ..." +0099890... bo'lgan.
-- Endi hammasi +998901234567 ko'rinishida qidiriladi (src/lib/phone.ts), shuning uchun eskilari ham shunga keltiriladi.
-- Bitta raqam ikki marta yozilgan bo'lsa, oxirgi ochilgan hisob o'tadi, band raqamga esa tegilmaydi.
UPDATE "User" SET "phone" = "fixed"."phone", "updatedAt" = CURRENT_TIMESTAMP
FROM (
  SELECT "id", "phone", row_number() OVER (PARTITION BY "phone" ORDER BY "createdAt" DESC, "id" DESC) AS "place"
  FROM (
    SELECT "id", "createdAt", CASE WHEN "phone" LIKE '+00%' THEN '+' || substr("phone", 4) ELSE '+998' || right("phone", 9) END AS "phone"
    FROM "User" WHERE "phone" ~ '^\+[08]?[0-9]{9}$' OR "phone" ~ '^\+[08]998[0-9]{9}$' OR "phone" ~ '^\+00[1-9][0-9]{9,14}$'
  ) AS "old"
) AS "fixed"
WHERE "fixed"."id" = "User"."id" AND "fixed"."place" = 1
  AND NOT EXISTS (SELECT 1 FROM "User" AS "other" WHERE "other"."phone" = "fixed"."phone");
