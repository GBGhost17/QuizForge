import { z } from 'zod';
import { AttemptStatusSchema } from './attempt';

// ---------------------------------------------------------
// MULTIPLE CHOICE SCORING
// ---------------------------------------------------------

export const MultipleChoiceScoringSchema = z.enum(['EXACT_MATCH', 'PARTIAL_CREDIT']);

// ---------------------------------------------------------
// GRADE ANSWER
// ---------------------------------------------------------

export const GradeAnswerSchema = z.object({
  score: z
    .number({ required_error: 'Điểm không được để trống' })
    .min(0, 'Điểm không được âm')
    .max(10000, 'Điểm không được vượt quá 10000'),
  feedback: z.string().trim().max(2000, 'Phản hồi không được vượt quá 2000 ký tự').optional(),
  reason: z.string().trim().max(1000, 'Lý do chỉnh sửa không được vượt quá 1000 ký tự').optional(),
});

// ---------------------------------------------------------
// SUBMISSION QUERY
// ---------------------------------------------------------

export const SubmissionQuerySchema = z.object({
  status: AttemptStatusSchema.optional(),
  q: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ---------------------------------------------------------
// RELEASE RESULTS
// ---------------------------------------------------------

export const ReleaseResultsSchema = z.object({
  attemptIds: z.array(z.string().uuid('ID bài làm không hợp lệ')).optional(),
});
