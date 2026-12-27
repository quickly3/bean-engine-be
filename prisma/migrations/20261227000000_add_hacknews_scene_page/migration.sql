-- CreateTable
CREATE TABLE "public"."HackNewsScenePage" (
    "id" SERIAL NOT NULL,
    "hackNewsId" INTEGER NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "date" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HackNewsScenePage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HackNewsScenePage_hackNewsId_key" ON "public"."HackNewsScenePage"("hackNewsId");

-- AlterTable
ALTER TABLE "public"."HackNews" ADD COLUMN "scenePageGenerated" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "public"."HackNewsScenePage" ADD CONSTRAINT "HackNewsScenePage_hackNewsId_fkey" FOREIGN KEY ("hackNewsId") REFERENCES "public"."HackNews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
