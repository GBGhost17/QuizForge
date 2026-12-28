import type {
  ExamExportOptions,
  ExamExportQuestion,
  ExamExportSource,
  ExamVariant,
} from '@quizforge/shared-types';
import { z } from 'zod';

export const MAX_EXAM_VARIANTS = 20;
export const MAX_EXAM_START_CODE = Number.MAX_SAFE_INTEGER - (MAX_EXAM_VARIANTS - 1);

const queryInteger = z
  .string()
  .regex(/^-?\d+$/)
  .transform(Number)
  .pipe(z.number().int().safe());
const queryBoolean = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

export const ExamExportModeSchema = z.enum(['student', 'teacher']).default('student');
export const ExamExportQuerySchema = z.object({
  mode: ExamExportModeSchema,
  variantCount: queryInteger.optional().transform((value) => value ?? 1),
  startCode: queryInteger.pipe(z.number().min(1).max(MAX_EXAM_START_CODE)).optional(),
  shuffleQuestions: queryBoolean,
  shuffleOptions: queryBoolean,
  seed: z.string().max(200).optional(),
});

export const DEFAULT_EXAM_EXPORT_OPTIONS = {
  mode: 'student',
  variantCount: 1,
  startCode: 101,
  shuffleQuestions: false,
  shuffleOptions: false,
} as const satisfies ExamExportOptions;

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(value)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T extends object>(items: T[], random: () => number): void {
  for (let index = items.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    const currentItem = items[index];
    const otherItem = items[other];
    if (!currentItem || !otherItem) throw new RangeError('Cannot shuffle a sparse exam array');
    [items[index], items[other]] = [otherItem, currentItem];
  }
}

function labelFor(index: number): string {
  let label = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    label = String.fromCharCode(65 + ((value - 1) % 26)) + label;
  }
  return label;
}

export function projectExamQuestion(
  question: ExamExportQuestion,
  mode: ExamExportOptions['mode'],
): ExamExportQuestion {
  const { id, order, points, type, prompt, explanation, rubric } = question;
  const teacher = mode === 'teacher';
  return {
    id,
    order,
    points,
    type,
    prompt,
    options: question.options.map(({ id, text, order, isCorrect, explanation }) => ({
      id,
      text,
      order,
      ...(teacher ? { isCorrect, explanation } : {}),
    })),
    ...(teacher ? { explanation, rubric } : {}),
  };
}

export function buildExamVariants(
  snapshots: Pick<ExamExportSource, 'testId' | 'versionId' | 'questionSnapshots'>,
  options: Omit<ExamExportOptions, 'variantCount'> & { variantCount?: number },
): ExamVariant[] {
  const requested = options.variantCount ?? 1;
  const count = Number.isNaN(requested)
    ? 1
    : Math.max(1, Math.min(MAX_EXAM_VARIANTS, Math.trunc(requested)));
  const start = options.startCode ?? DEFAULT_EXAM_EXPORT_OPTIONS.startCode;
  const { testId, versionId, questionSnapshots } = snapshots;
  const ordered = [...questionSnapshots].sort((a, b) => a.order - b.order);
  return Array.from({ length: count }, (_, index) => {
    const examCode = start + index;
    const random = mulberry32(fnv1a(`${testId}:${versionId}:${examCode}:${options.seed ?? ''}`));
    const source = [...ordered];
    if (options.shuffleQuestions) shuffle(source, random);
    const questions = source.map((snapshot, position) => {
      const question = projectExamQuestion(snapshot, options.mode);
      question.options.sort((a, b) => a.order - b.order);
      if (
        options.shuffleOptions &&
        (question.type === 'SINGLE_CHOICE' || question.type === 'MULTIPLE_CHOICE')
      ) {
        shuffle(question.options, random);
      }
      return {
        ...question,
        order: position + 1,
        options: question.options.map((option, i) => ({
          ...option,
          order: i + 1,
          label: labelFor(i),
        })),
      };
    });
    if (options.mode === 'student') return { examCode, questions };

    return {
      examCode,
      questions,
      answerKey: questions.map(({ order, type, options, rubric }) => ({
        order,
        labels: options.filter((option) => option.isCorrect).map((option) => option.label),
        ...(type === 'SHORT_ANSWER' ? { acceptedAnswers: rubric?.acceptedAnswers } : {}),
        ...(type === 'ESSAY'
          ? { modelAnswer: rubric?.modelAnswer, criteria: rubric?.criteria }
          : {}),
      })),
    };
  });
}
