import type { ExamExportSource } from '@quizforge/shared-types';
import { describe, expect, it } from 'vitest';
import {
  buildExamVariants,
  DEFAULT_EXAM_EXPORT_OPTIONS,
  ExamExportQuerySchema,
} from './exam-export';

const choices = ['one', 'two', 'three', 'four'].map((text, i) => ({
  id: text,
  text,
  order: i,
  isCorrect: i === 1 || i === 3,
  explanation: 'option secret',
}));
const source: ExamExportSource = {
  testId: 'test',
  versionId: 'v1',
  title: 'Exam',
  questionSnapshots: (['MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER', 'ESSAY'] as const).map(
    (type, i) => ({
      id: type,
      type,
      points: 2,
      order: i + 1,
      prompt: 'Question',
      explanation: 'question secret',
      options: i === 0 ? choices : i === 1 ? choices.slice(0, 2) : [],
      rubric: { acceptedAnswers: ['short secret'], modelAnswer: 'essay secret' },
    }),
  ),
};

describe('exam variants', () => {
  it('creates stable, consecutively numbered variants without changing snapshots', () => {
    const options = {
      ...DEFAULT_EXAM_EXPORT_OPTIONS,
      shuffleQuestions: true,
      shuffleOptions: true,
      seed: 'custom',
      variantCount: 3,
      startCode: 304,
    };
    const original = JSON.stringify(source);
    const variants = buildExamVariants(source, options);
    expect(variants).toEqual(buildExamVariants(source, options));
    expect(variants.map(({ examCode }) => examCode)).toEqual([304, 305, 306]);
    expect(
      new Set(variants.map((variant) => JSON.stringify(variant.questions))).size,
    ).toBeGreaterThan(1);
    for (const variant of variants) {
      expect(variant.questions.map(({ order }) => order)).toEqual([1, 2, 3, 4]);
      expect(
        variant.questions.find(({ type }) => type === 'TRUE_FALSE')?.options.map(({ id }) => id),
      ).toEqual(['one', 'two']);
    }
    expect(JSON.stringify(source)).toBe(original);
  });

  it('tracks shuffled answers by identity and strips all private fields for student copies', () => {
    const options = {
      ...DEFAULT_EXAM_EXPORT_OPTIONS,
      shuffleQuestions: true,
      shuffleOptions: true,
      seed: 'parity',
      variantCount: 4,
    };
    const student = buildExamVariants(source, options);
    const teacher = buildExamVariants(source, { ...options, mode: 'teacher' });
    expect(JSON.stringify(student)).not.toMatch(
      /answerKey|isCorrect|explanation|rubric|acceptedAnswers|modelAnswer|secret/,
    );
    expect(
      student.map((v) => v.questions.map((q) => [q.id, q.options.map((o) => [o.id, o.label])])),
    ).toEqual(
      teacher.map((v) => v.questions.map((q) => [q.id, q.options.map((o) => [o.id, o.label])])),
    );
    for (const variant of teacher) {
      const question = variant.questions.find(({ type }) => type === 'MULTIPLE_CHOICE');
      expect(question?.options.map(({ label }) => label)).toEqual(['A', 'B', 'C', 'D']);
      expect(variant.answerKey?.find(({ order }) => order === question?.order)?.labels).toEqual(
        question?.options
          .filter(({ id }) => ['two', 'four'].includes(id))
          .map(({ label }) => label),
      );
    }
  });

  it('clamps the count and validates query parameters without coercing false to true', () => {
    expect(
      buildExamVariants(source, { ...DEFAULT_EXAM_EXPORT_OPTIONS, variantCount: 50 }),
    ).toHaveLength(20);
    expect(
      buildExamVariants(source, { ...DEFAULT_EXAM_EXPORT_OPTIONS, variantCount: 0 }).map(
        (v) => v.examCode,
      ),
    ).toEqual([101]);
    expect(ExamExportQuerySchema.parse({ shuffleOptions: 'false' }).shuffleOptions).toBe(false);
    expect(ExamExportQuerySchema.safeParse({ shuffleOptions: ['true', 'false'] }).success).toBe(
      false,
    );
  });
});
