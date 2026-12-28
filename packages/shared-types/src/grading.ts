import type { QuestionType } from './question-bank';
import type { AnswerImageAttachment, AttemptStatus } from './attempt';

// ---------------------------------------------------------
// ENUMS / LITERAL TYPES
// ---------------------------------------------------------

export type MultipleChoiceScoring = 'EXACT_MATCH' | 'PARTIAL_CREDIT';

// ---------------------------------------------------------
// SUBMISSION LIST (Teacher)
// ---------------------------------------------------------

export interface SubmissionSummary {
  id: string;
  versionId: string;
  userId: string;
  studentName: string;
  studentEmail: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  submittedAt?: string | null;
  gradedAt?: string | null;
  finalizedAt?: string | null;
  releasedAt?: string | null;
  score?: number | null;
  totalPoints: number;
  /** Số câu chờ chấm tay */
  pendingManualCount: number;
}

export interface SubmissionListResponse {
  items: SubmissionSummary[];
  total: number;
  page: number;
  limit: number;
}

// ---------------------------------------------------------
// SUBMISSION DETAIL (Teacher)
// ---------------------------------------------------------

export interface SubmissionAnswer {
  answerId: string;
  snapshotId: string;
  questionOrder: number;
  questionType: QuestionType;
  prompt: string;
  points: number;
  options: Array<{
    id: string;
    text: string;
    order: number;
    isCorrect: boolean;
    explanation?: string | null;
  }>;
  explanation?: string | null;
  /** Danh sách option id học sinh đã chọn (trắc nghiệm) */
  selectedOptionIds?: string[] | null;
  /** Câu trả lời tự luận */
  textAnswer?: string | null;
  attachments?: AnswerImageAttachment[];
  isAutoGraded: boolean;
  score?: number | null;
  feedback?: string | null;
  /** Lịch sử chỉnh sửa điểm */
  auditTrail?: GradingAuditEntry[];
  /** Chỉ có mặt với câu tự luận — dùng để render rubric */
  rubric?: Record<string, unknown> | null;
}

export interface SubmissionDetail {
  id: string;
  versionId: string;
  userId: string;
  studentName: string;
  studentEmail: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  submittedAt?: string | null;
  gradedAt?: string | null;
  finalizedAt?: string | null;
  releasedAt?: string | null;
  score?: number | null;
  totalPoints: number;
  answers: SubmissionAnswer[];
}

// ---------------------------------------------------------
// GRADE ANSWER (Teacher action)
// ---------------------------------------------------------

export interface GradeAnswerDto {
  score: number;
  /** Bỏ qua để giữ nguyên nhận xét; gửi null để xóa. */
  feedback?: string | null;
  /** Bắt buộc khi chỉnh sửa điểm hoặc nhận xét đã chấm (kể cả override điểm tự động) */
  reason?: string;
}

// ---------------------------------------------------------
// FINALIZE & RELEASE
// ---------------------------------------------------------

export interface FinalizeResponse {
  attemptId: string;
  status: AttemptStatus;
  finalizedAt: string;
  /** true nếu kết quả được phát hành ngay do releaseMode === ON_FINALIZATION */
  releasedImmediately: boolean;
}

export interface ReleaseResultsDto {
  /**
   * Danh sách attempt cụ thể cần release (tuỳ chọn).
   * Nếu bỏ qua, release toàn bộ attempt FINALIZED của test version.
   */
  attemptIds?: string[];
}

export interface ReleaseResultsResponse {
  releasedCount: number;
  skippedCount: number;
}

// ---------------------------------------------------------
// GRADING AUDIT
// ---------------------------------------------------------

export interface GradingAuditEntry {
  id: string;
  graderId?: string | null;
  graderName?: string | null;
  previousScore?: number | null;
  newScore: number;
  previousFeedback?: string | null;
  newFeedback?: string | null;
  reason?: string | null;
  createdAt: string;
}

// ---------------------------------------------------------
// STUDENT RESULT (released)
// ---------------------------------------------------------

export interface ResultQuestion {
  snapshotId: string;
  questionOrder: number;
  questionType: QuestionType;
  prompt: string;
  points: number;
  /** Các option với trường isCorrect (chỉ tiết lộ khi released) */
  options: Array<{
    id: string;
    text: string;
    order: number;
    isCorrect: boolean;
    explanation?: string | null;
  }>;
  explanation?: string | null;
  rubric?: Record<string, unknown> | null;
  /** Câu trả lời học sinh đã chọn */
  selectedOptionIds?: string[] | null;
  textAnswer?: string | null;
  attachments?: AnswerImageAttachment[];
  score?: number | null;
  feedback?: string | null;
  isAutoGraded: boolean;
}

export interface ResultSummary {
  id: string;
  testTitle: string;
  attemptNumber: number;
  status: AttemptStatus;
  submittedAt?: string | null;
  releasedAt?: string | null;
  score: number;
  totalPoints: number;
  passScore?: number | null;
  passed?: boolean | null;
}

export interface ResultDetail {
  id: string;
  testTitle: string;
  instructions?: string | null;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  submittedAt?: string | null;
  releasedAt?: string | null;
  score: number;
  totalPoints: number;
  passScore?: number | null;
  passed?: boolean | null;
  questions: ResultQuestion[];
}

// ---------------------------------------------------------
// SUBMISSION QUERY DTO
// ---------------------------------------------------------

export interface SubmissionQueryDto {
  status?: AttemptStatus;
  q?: string;
  page?: number;
  limit?: number;
}
