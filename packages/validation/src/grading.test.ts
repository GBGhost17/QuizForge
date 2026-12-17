import { describe, expect, it } from 'vitest';
import {
  GradeAnswerSchema,
  MultipleChoiceScoringSchema,
  ReleaseResultsSchema,
  SubmissionQuerySchema,
} from './grading';

// ---------------------------------------------------------
// MultipleChoiceScoringSchema
// ---------------------------------------------------------

describe('MultipleChoiceScoringSchema', () => {
  it('accepts EXACT_MATCH', () => {
    expect(MultipleChoiceScoringSchema.parse('EXACT_MATCH')).toBe('EXACT_MATCH');
  });

  it('accepts PARTIAL_CREDIT', () => {
    expect(MultipleChoiceScoringSchema.parse('PARTIAL_CREDIT')).toBe('PARTIAL_CREDIT');
  });

  it('rejects unknown value', () => {
    expect(() => MultipleChoiceScoringSchema.parse('CUSTOM')).toThrow();
  });
});

// ---------------------------------------------------------
// GradeAnswerSchema
// ---------------------------------------------------------

describe('GradeAnswerSchema', () => {
  it('accepts valid score and feedback', () => {
    const res = GradeAnswerSchema.parse({ score: 7.5, feedback: 'Tốt' });
    expect(res.score).toBe(7.5);
    expect(res.feedback).toBe('Tốt');
  });

  it('accepts score 0 (edge case)', () => {
    const res = GradeAnswerSchema.parse({ score: 0 });
    expect(res.score).toBe(0);
  });

  it('accepts score with reason for override', () => {
    const res = GradeAnswerSchema.parse({ score: 5, reason: 'Lỗi chấm tự động' });
    expect(res.reason).toBe('Lỗi chấm tự động');
  });

  it('rejects negative score', () => {
    expect(() => GradeAnswerSchema.parse({ score: -1 })).toThrow();
  });

  it('rejects missing score', () => {
    expect(() => GradeAnswerSchema.parse({ feedback: 'OK' })).toThrow();
  });

  it('rejects feedback over 2000 chars', () => {
    expect(() => GradeAnswerSchema.parse({ score: 5, feedback: 'x'.repeat(2001) })).toThrow();
  });
});

// ---------------------------------------------------------
// SubmissionQuerySchema
// ---------------------------------------------------------

describe('SubmissionQuerySchema', () => {
  it('uses defaults when empty', () => {
    const res = SubmissionQuerySchema.parse({});
    expect(res.page).toBe(1);
    expect(res.limit).toBe(20);
  });

  it('filters by status PENDING_REVIEW', () => {
    const res = SubmissionQuerySchema.parse({ status: 'PENDING_REVIEW' });
    expect(res.status).toBe('PENDING_REVIEW');
  });

  it('filters by status FINALIZED', () => {
    const res = SubmissionQuerySchema.parse({ status: 'FINALIZED' });
    expect(res.status).toBe('FINALIZED');
  });

  it('rejects invalid status', () => {
    expect(() => SubmissionQuerySchema.parse({ status: 'UNKNOWN' })).toThrow();
  });

  it('coerces page and limit from string', () => {
    const res = SubmissionQuerySchema.parse({ page: '2', limit: '50' });
    expect(res.page).toBe(2);
    expect(res.limit).toBe(50);
  });

  it('rejects limit > 100', () => {
    expect(() => SubmissionQuerySchema.parse({ limit: 200 })).toThrow();
  });
});

// ---------------------------------------------------------
// ReleaseResultsSchema
// ---------------------------------------------------------

describe('ReleaseResultsSchema', () => {
  it('accepts empty object (release all)', () => {
    const res = ReleaseResultsSchema.parse({});
    expect(res.attemptIds).toBeUndefined();
  });

  it('accepts list of valid UUIDs', () => {
    const ids = ['550e8400-e29b-41d4-a716-446655440000'];
    const res = ReleaseResultsSchema.parse({ attemptIds: ids });
    expect(res.attemptIds).toEqual(ids);
  });

  it('rejects non-UUID strings', () => {
    expect(() => ReleaseResultsSchema.parse({ attemptIds: ['not-a-uuid'] })).toThrow();
  });
});
