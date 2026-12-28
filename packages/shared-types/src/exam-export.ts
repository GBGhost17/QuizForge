import type { QuestionRubric, QuestionType } from './question-bank';

export interface ExamExportOptions {
  mode: 'student' | 'teacher';
  variantCount: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  startCode?: number;
  seed?: string;
}

export interface ExamExportOption {
  id: string;
  text: string;
  order: number;
  isCorrect?: boolean;
  explanation?: string | null;
}

export interface ExamExportQuestion {
  id: string;
  type: QuestionType;
  order: number;
  points: number;
  prompt: string;
  options: ExamExportOption[];
  explanation?: string | null;
  rubric?: QuestionRubric | null;
}

export interface ExamExportSource {
  testId: string;
  versionId: string;
  title: string;
  instructions?: string | null;
  timeLimitMinutes?: number | null;
  questionSnapshots: ExamExportQuestion[];
}

export interface ExamExportQuestionView extends ExamExportQuestion {
  options: (ExamExportOption & { label: string })[];
}

export interface ExamAnswerKeyEntry {
  order: number;
  labels: string[];
  acceptedAnswers?: string[];
  modelAnswer?: string;
  criteria?: QuestionRubric['criteria'];
}

export interface ExamVariant {
  examCode: number;
  questions: ExamExportQuestionView[];
  answerKey?: ExamAnswerKeyEntry[];
}
