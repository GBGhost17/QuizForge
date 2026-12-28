import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  RotateCcw,
  Save,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  useFinalizeAttempt,
  useGradeAnswer,
  useReleaseResults,
  useSubmissionDetail,
} from '../../hooks/useGrading';
import { useTest } from '../../hooks/useTests';
import { GradingStatusBadge } from '../../components/grading/GradingStatusBadge';
import { MarkdownMathPreview } from '../../components/common/MarkdownMathPreview';
import { AnswerImageGallery } from '../../components/common/AnswerImageGallery';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import type { GradeAnswerDto, SubmissionAnswer } from '@quizforge/shared-types';

export const SubmissionGradingPage: React.FC = () => {
  const { id: testId, attemptId } = useParams<{ id: string; attemptId: string }>();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<string | null>(null);

  const { data: submission, isLoading, error } = useSubmissionDetail(testId, attemptId);
  const { data: test } = useTest(testId);
  const finalizeMutation = useFinalizeAttempt();
  const releaseMutation = useReleaseResults();
  const releaseMode = test?.versions?.[0]?.releaseMode;

  if (isLoading) {
    return (
      <div className="py-16 flex justify-center">
        <LoadingSpinner size="lg" label="Đang tải bài làm..." />
      </div>
    );
  }

  if (error || !submission) {
    return (
      <Card className="p-8 text-center text-rose-600 bg-rose-50/50 border-rose-200">
        <p className="text-sm font-medium">Không thể tải bài làm hoặc bạn không có quyền xem.</p>
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => navigate(`/tests/${testId}/grading`)}
        >
          Quay lại danh sách bài nộp
        </Button>
      </Card>
    );
  }

  const isReleased = submission.status === 'RELEASED';
  const isFinalized = submission.status === 'FINALIZED' || isReleased;
  const pendingCount = submission.answers.filter((answer) => answer.score == null).length;
  const canFinalize = !isFinalized;

  const handleFinalize = async () => {
    if (!testId || !attemptId) return;
    setNotice(null);
    try {
      const result = await finalizeMutation.mutateAsync({ testId, attemptId });
      setNotice(
        result.releasedImmediately
          ? 'Đã chốt điểm và công bố kết quả cho học sinh.'
          : 'Đã chốt điểm bài làm.',
      );
    } catch {
      setNotice('Không thể chốt điểm. Hãy chấm đủ tất cả câu hỏi trước.');
    }
  };

  const handleRelease = async () => {
    if (!testId) return;
    setNotice(null);
    try {
      const result = await releaseMutation.mutateAsync({
        testId,
        dto: { attemptIds: [submission.id] },
      });
      setNotice(
        result.releasedCount > 0
          ? 'Đã công bố kết quả cho bài làm này.'
          : 'Bài làm chưa đủ điều kiện để công bố.',
      );
    } catch {
      setNotice('Không thể công bố kết quả cho bài làm này.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-6">
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="mb-2 -ml-2"
            onClick={() => navigate(`/tests/${testId}/grading`)}
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Danh sách bài nộp
          </Button>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            {submission.studentName}
          </h1>
          <div className="mt-2 flex items-center gap-3 flex-wrap text-xs text-slate-500">
            <GradingStatusBadge status={submission.status} />
            <span className="flex items-center gap-1">
              <RotateCcw className="w-3.5 h-3.5" />
              Lần thi #{submission.attemptNumber}
            </span>
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Nộp: {formatDateTime(submission.submittedAt)}
            </span>
            <span className="font-semibold text-slate-700">
              {submission.score != null
                ? `${submission.score}/${submission.totalPoints} điểm`
                : `Thang ${submission.totalPoints} điểm`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isReleased && releaseMode === 'MANUAL' && isFinalized && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleRelease}
              isLoading={releaseMutation.isPending}
            >
              Công bố bài này
            </Button>
          )}
          {canFinalize && (
            <Button
              size="sm"
              onClick={handleFinalize}
              isLoading={finalizeMutation.isPending}
              leftIcon={<ShieldCheck className="w-4 h-4" />}
            >
              Chốt điểm
            </Button>
          )}
        </div>
      </div>

      {pendingCount > 0 && !isFinalized && (
        <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          Còn {pendingCount} câu chưa được chấm. Hãy nhập điểm cho từng câu trước khi chốt bài.
        </div>
      )}

      {isReleased && (
        <div className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          Kết quả đã được công bố. Điểm và nhận xét không thể chỉnh sửa sau khi công bố.
        </div>
      )}

      {notice && (
        <div className="mb-5 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
          {notice}
        </div>
      )}

      <div className="space-y-4">
        {submission.answers.map((answer) => (
          <AnswerCard
            key={answer.answerId}
            answer={answer}
            testId={testId}
            attemptId={submission.id}
            disabled={isReleased}
          />
        ))}
      </div>
    </div>
  );
};

function AnswerCard({
  answer,
  testId,
  attemptId,
  disabled,
}: {
  answer: SubmissionAnswer;
  testId?: string;
  attemptId: string;
  disabled: boolean;
}) {
  const [score, setScore] = useState(answer.score != null ? String(answer.score) : '');
  const [feedback, setFeedback] = useState(answer.feedback ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const gradeMutation = useGradeAnswer();
  const selected = new Set(answer.selectedOptionIds ?? []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!testId) return;
    setError(null);
    setSaved(false);
    const numericScore = Number(score);
    if (!score.trim() || Number.isNaN(numericScore)) {
      setError('Vui lòng nhập điểm hợp lệ.');
      return;
    }
    if (numericScore < 0 || numericScore > answer.points) {
      setError(`Điểm phải nằm trong khoảng 0 - ${answer.points}.`);
      return;
    }

    const nextFeedback = feedback.trim() || null;
    const feedbackChanged = (answer.feedback?.trim() || null) !== nextFeedback;
    const hasPriorGrade = answer.score != null;
    const scoreChanged =
      hasPriorGrade && Math.abs((answer.score ?? 0) - numericScore) > Number.EPSILON;
    const dto: GradeAnswerDto = { score: numericScore };
    if (feedbackChanged) dto.feedback = nextFeedback;
    if (scoreChanged || (hasPriorGrade && feedbackChanged)) {
      if (!reason.trim()) {
        setError('Vui lòng nhập lý do khi thay đổi điểm hoặc nhận xét đã chấm.');
        return;
      }
      dto.reason = reason.trim();
    }

    try {
      await gradeMutation.mutateAsync({ answerId: answer.answerId, testId, attemptId, dto });
      setSaved(true);
    } catch {
      setError('Không thể lưu điểm. Vui lòng thử lại.');
    }
  };

  const isManualType = answer.questionType === 'ESSAY' || answer.questionType === 'SHORT_ANSWER';
  const rubric = answer.rubric;

  return (
    <Card className="p-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
        <div className="flex items-start gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
            {answer.questionOrder}
          </span>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="text-[11px]">
                {questionTypeLabel(answer.questionType)}
              </Badge>
              {answer.isAutoGraded ? (
                <Badge variant="success" className="text-[11px]">
                  Chấm tự động
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[11px] text-purple-700 border-purple-200">
                  Chấm tay
                </Badge>
              )}
              {answer.score == null && (
                <Badge variant="destructive" className="text-[11px]">
                  Chưa chấm
                </Badge>
              )}
            </div>
            <div className="mt-1.5 text-sm text-slate-800">
              <MarkdownMathPreview content={answer.prompt} />
            </div>
          </div>
        </div>
        <div className="text-xs text-slate-500 shrink-0">
          Tối đa <span className="font-semibold text-slate-800">{answer.points}</span> điểm
        </div>
      </div>

      {answer.options.length > 0 && (
        <div className="space-y-2 mb-4">
          {answer.options.map((option) => {
            const isSelected = selected.has(option.id);
            const isCorrect = option.isCorrect;
            return (
              <div
                key={option.id}
                className={`rounded-lg border px-3 py-2 text-sm ${
                  isCorrect
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : isSelected
                      ? 'border-rose-300 bg-rose-50 text-rose-900'
                      : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <div className="flex items-start gap-2">
                  {isCorrect ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                  ) : isSelected ? (
                    <XCircle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
                  ) : (
                    <span className="w-4 h-4 mt-0.5 shrink-0 rounded-full border border-slate-300" />
                  )}
                  <div className="min-w-0">
                    <MarkdownMathPreview content={option.text} className="text-sm" />
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                      {isCorrect && (
                        <span className="font-semibold text-emerald-700">Đáp án đúng</span>
                      )}
                      {isSelected && (
                        <span className="font-semibold text-rose-700">Học sinh chọn</span>
                      )}
                    </div>
                    {option.explanation && (
                      <MarkdownMathPreview
                        content={option.explanation}
                        variant="compact"
                        className="mt-1 text-xs text-slate-500"
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {answer.textAnswer && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
            Câu trả lời của học sinh
          </div>
          <p className="text-sm text-slate-800 whitespace-pre-line">{answer.textAnswer}</p>
        </div>
      )}

      {isManualType && !!answer.attachments?.length && (
        <div className="mb-4">
          <AnswerImageGallery mediaIds={answer.attachments.map(({ mediaId }) => mediaId)} />
        </div>
      )}

      {isManualType && rubric && (
        <details className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <summary className="cursor-pointer font-semibold text-slate-700">
            Xem rubric chấm bài
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-words">
            {JSON.stringify(rubric, null, 2)}
          </pre>
        </details>
      )}

      {answer.auditTrail && answer.auditTrail.length > 0 && (
        <details className="mb-4 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600">
          <summary className="cursor-pointer font-semibold text-slate-700">
            Lịch sử chỉnh điểm ({answer.auditTrail.length})
          </summary>
          <ul className="mt-2 space-y-1.5">
            {answer.auditTrail.map((audit) => (
              <li key={audit.id} className="flex flex-wrap gap-x-2">
                <span className="font-medium text-slate-700">
                  {audit.previousScore ?? '—'} → {audit.newScore}
                </span>
                <span>{audit.graderName ?? 'Giáo viên'}</span>
                <span className="text-slate-400">{formatDateTime(audit.createdAt)}</span>
                {audit.reason && <span className="text-slate-500">Lý do: {audit.reason}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <form onSubmit={handleSubmit} className="border-t border-slate-100 pt-4">
        <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
          <div>
            <label
              htmlFor={`score-${answer.answerId}`}
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Điểm
            </label>
            <input
              id={`score-${answer.answerId}`}
              type="number"
              min={0}
              max={answer.points}
              step={0.01}
              value={score}
              onChange={(event) => setScore(event.target.value)}
              disabled={disabled || gradeMutation.isPending}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100"
            />
          </div>
          <div>
            <label
              htmlFor={`feedback-${answer.answerId}`}
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Nhận xét
            </label>
            <input
              id={`feedback-${answer.answerId}`}
              type="text"
              value={feedback}
              onChange={(event) => setFeedback(event.target.value)}
              disabled={disabled || gradeMutation.isPending}
              placeholder="Nhận xét cho học sinh..."
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100"
            />
          </div>
        </div>

        {answer.score != null && !disabled && (
          <div className="mt-3">
            <label
              htmlFor={`reason-${answer.answerId}`}
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Lý do chỉnh điểm / nhận xét (bắt buộc khi có thay đổi)
            </label>
            <input
              id={`reason-${answer.answerId}`}
              type="text"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ví dụ: Chấm sót ý đúng trong bài tự luận..."
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        )}

        {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
        {saved && <p className="mt-2 text-xs text-emerald-600">Đã lưu điểm cho câu hỏi này.</p>}

        {!disabled && (
          <div className="mt-3 flex justify-end">
            <Button
              type="submit"
              size="sm"
              variant={answer.score == null ? 'primary' : 'outline'}
              isLoading={gradeMutation.isPending}
              leftIcon={<Save className="w-3.5 h-3.5" />}
            >
              {answer.score == null ? 'Chấm câu này' : 'Cập nhật điểm'}
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

function questionTypeLabel(type: SubmissionAnswer['questionType']) {
  switch (type) {
    case 'SINGLE_CHOICE':
      return 'Trắc nghiệm một đáp án';
    case 'MULTIPLE_CHOICE':
      return 'Trắc nghiệm nhiều đáp án';
    case 'TRUE_FALSE':
      return 'Đúng / Sai';
    case 'SHORT_ANSWER':
      return 'Trả lời ngắn';
    case 'ESSAY':
      return 'Tự luận';
    default:
      return type;
  }
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}
