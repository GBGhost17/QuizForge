/**
 * Grading Engine — Pure functions (no Prisma dependency).
 * Implements scoring logic cho tất cả question types.
 *
 * Mọi function ở đây phải deterministic và idempotent để có thể unit test dễ dàng.
 */

import type { QuestionType } from '@quizforge/shared-types';

// ---------------------------------------------------------
// TYPES
// ---------------------------------------------------------

export interface QuestionOption {
  id: string;
  text: string;
  isCorrect: boolean;
  order: number;
}

export interface GradeQuestionInput {
  type: QuestionType;
  /** Điểm tối đa cho câu hỏi này */
  points: number;
  /** Danh sách đáp án đã khai trong snapshot */
  options: QuestionOption[];
  /** Chế độ tính điểm cho MULTIPLE_CHOICE */
  multipleChoiceScoring: 'EXACT_MATCH' | 'PARTIAL_CREDIT';
}

export interface StudentAnswerInput {
  selectedOptionIds?: string[];
}

export interface GradeResult {
  score: number;
  isAutoGraded: boolean;
  /** true nếu câu trả lời hoàn toàn đúng */
  isCorrect: boolean;
  /** true nếu cần chấm tay */
  needsManualReview: boolean;
}

// ---------------------------------------------------------
// GRADING FUNCTIONS
// ---------------------------------------------------------

/**
 * Chấm điểm SINGLE_CHOICE:
 * - 1 đáp án đúng. Học sinh chọn đúng → full points.
 */
function gradeSingleChoice(
  options: QuestionOption[],
  selectedIds: string[],
  points: number,
): GradeResult {
  const correctOptionId = options.find((o) => o.isCorrect)?.id;
  const isCorrect = selectedIds.length === 1 && selectedIds[0] === correctOptionId;
  return {
    score: isCorrect ? points : 0,
    isAutoGraded: true,
    isCorrect,
    needsManualReview: false,
  };
}

/**
 * Chấm điểm MULTIPLE_CHOICE:
 * - EXACT_MATCH: phải chọn đúng toàn bộ đáp án đúng, không chọn thừa.
 * - PARTIAL_CREDIT: max(0, (đúng_chọn - sai_chọn) / tổng_đúng) * points, làm tròn 2 chữ số.
 */
function gradeMultipleChoice(
  options: QuestionOption[],
  selectedIds: string[],
  points: number,
  scoring: 'EXACT_MATCH' | 'PARTIAL_CREDIT',
): GradeResult {
  const correctIds = new Set(options.filter((o) => o.isCorrect).map((o) => o.id));
  const selectedSet = new Set(selectedIds);

  if (scoring === 'EXACT_MATCH') {
    const isCorrect =
      correctIds.size === selectedSet.size && [...correctIds].every((id) => selectedSet.has(id));
    return {
      score: isCorrect ? points : 0,
      isAutoGraded: true,
      isCorrect,
      needsManualReview: false,
    };
  }

  // PARTIAL_CREDIT
  const totalCorrect = correctIds.size;
  if (totalCorrect === 0) {
    return { score: 0, isAutoGraded: true, isCorrect: false, needsManualReview: false };
  }

  let correctChosen = 0;
  let wrongChosen = 0;
  for (const id of selectedIds) {
    if (correctIds.has(id)) correctChosen++;
    else wrongChosen++;
  }

  const rawRatio = (correctChosen - wrongChosen) / totalCorrect;
  const ratio = Math.max(0, rawRatio);
  const score = Math.round(ratio * points * 100) / 100;
  const isCorrect = correctChosen === totalCorrect && wrongChosen === 0;

  return {
    score,
    isAutoGraded: true,
    isCorrect,
    needsManualReview: false,
  };
}

/**
 * Chấm điểm TRUE_FALSE:
 * - Học sinh chọn 1 option (Đúng hoặc Sai). Khớp isCorrect → full points.
 */
function gradeTrueFalse(
  options: QuestionOption[],
  selectedIds: string[],
  points: number,
): GradeResult {
  const correctOptionId = options.find((o) => o.isCorrect)?.id;
  const isCorrect = selectedIds.length === 1 && selectedIds[0] === correctOptionId;
  return {
    score: isCorrect ? points : 0,
    isAutoGraded: true,
    isCorrect,
    needsManualReview: false,
  };
}

// ---------------------------------------------------------
// MAIN ENTRY POINT
// ---------------------------------------------------------

/**
 * Chấm điểm một câu hỏi. Trả về GradeResult với score, isAutoGraded, và needsManualReview.
 */
export function gradeQuestion(
  question: GradeQuestionInput,
  answer: StudentAnswerInput,
): GradeResult {
  const selectedIds = answer.selectedOptionIds ?? [];

  switch (question.type) {
    case 'SINGLE_CHOICE':
      return gradeSingleChoice(question.options, selectedIds, question.points);

    case 'MULTIPLE_CHOICE':
      return gradeMultipleChoice(
        question.options,
        selectedIds,
        question.points,
        question.multipleChoiceScoring,
      );

    case 'TRUE_FALSE':
      return gradeTrueFalse(question.options, selectedIds, question.points);

    case 'SHORT_ANSWER':
    case 'ESSAY':
    default:
      return {
        score: 0,
        isAutoGraded: false,
        isCorrect: false,
        needsManualReview: true,
      };
  }
}
