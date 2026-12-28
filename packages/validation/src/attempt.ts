import { z } from 'zod';

export const AttemptStatusSchema = z.enum([
  'IN_PROGRESS',
  'SUBMITTED',
  'AUTO_GRADED',
  'PENDING_REVIEW',
  'FINALIZED',
  'RELEASED',
]);

export const JoinCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/, 'Mã phòng phải gồm đúng 6 ký tự chữ hoa hoặc chữ số (A-Z, 0-9)');

export const MAX_ANSWER_IMAGES = 5;

export const AttachmentMediaIdsSchema = z
  .array(z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i))
  .max(MAX_ANSWER_IMAGES)
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length);

export const SaveAnswerItemSchema = z.object({
  snapshotId: z.string().uuid('ID câu hỏi không hợp lệ'),
  selectedOptionIds: z.array(z.string().trim()).optional(),
  textAnswer: z.string().max(10000, 'Câu trả lời không được vượt quá 10,000 ký tự').optional(),
  attachmentMediaIds: AttachmentMediaIdsSchema.optional(),
});

export const SaveAnswersBatchSchema = z.object({
  answers: z
    .array(SaveAnswerItemSchema)
    .min(1, 'Danh sách câu trả lời cần lưu không được trống')
    .max(200, 'Số lượng câu trả lời lưu trong một lần không được vượt quá 200'),
});

export type AttemptStatusInput = z.infer<typeof AttemptStatusSchema>;
export type JoinCodeInput = z.infer<typeof JoinCodeSchema>;
export type SaveAnswerItemInput = z.infer<typeof SaveAnswerItemSchema>;
export type SaveAnswersBatchInput = z.infer<typeof SaveAnswersBatchSchema>;
