import type { Prisma } from '@prisma/client';
import type { AnswerImageAttachment } from '@quizforge/shared-types';
import { answerImageUrl } from './media.service';

export const orderedAttachments = {
  orderBy: { position: 'asc' },
  select: { mediaId: true },
} satisfies Prisma.AnswerImageAttachmentFindManyArgs;

export function toAnswerAttachments(
  attachments: ReadonlyArray<{ mediaId: string }>,
): AnswerImageAttachment[] {
  return attachments.map(({ mediaId }) => ({ mediaId, url: answerImageUrl(mediaId) }));
}
