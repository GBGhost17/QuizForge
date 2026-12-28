ALTER TABLE "media_assets" ADD COLUMN "isAnswerImage" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "answer_image_attachments" (
    "answerId" TEXT NOT NULL,
    "mediaId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    CONSTRAINT "answer_image_attachments_pkey" PRIMARY KEY ("answerId", "position"),
    CONSTRAINT "answer_image_attachments_position_check" CHECK ("position" >= 0 AND "position" < 5),
    CONSTRAINT "answer_image_attachments_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "answers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "answer_image_attachments_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "answer_image_attachments_answerId_mediaId_key" ON "answer_image_attachments"("answerId", "mediaId");
CREATE INDEX "answer_image_attachments_mediaId_idx" ON "answer_image_attachments"("mediaId");
