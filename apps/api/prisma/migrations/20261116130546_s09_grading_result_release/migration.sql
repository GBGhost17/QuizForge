-- CreateEnum
CREATE TYPE "MultipleChoiceScoring" AS ENUM ('EXACT_MATCH', 'PARTIAL_CREDIT');

-- AlterTable
ALTER TABLE "attempts" ADD COLUMN     "finalizedAt" TIMESTAMP(3),
ADD COLUMN     "gradedAt" TIMESTAMP(3),
ADD COLUMN     "releasedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "test_versions" ADD COLUMN     "multipleChoiceScoring" "MultipleChoiceScoring" NOT NULL DEFAULT 'EXACT_MATCH',
ALTER COLUMN "shuffleQuestions" SET DEFAULT true,
ALTER COLUMN "shuffleOptions" SET DEFAULT true;

-- CreateIndex
CREATE INDEX "attempts_versionId_status_idx" ON "attempts"("versionId", "status");
