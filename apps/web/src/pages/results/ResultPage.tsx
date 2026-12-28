import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, FileText, XCircle } from 'lucide-react';
import { useResultDetail } from '../../hooks/useGrading';
import { MarkdownMathPreview } from '../../components/common/MarkdownMathPreview';
import { AnswerImageGallery } from '../../components/common/AnswerImageGallery';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import type { ResultQuestion } from '@quizforge/shared-types';

export const ResultPage: React.FC = () => {
  const { attemptId } = useParams<{ attemptId: string }>();
  const navigate = useNavigate();
  const { data: result, isLoading, error } = useResultDetail(attemptId);

  if (isLoading) {
    return (
      <div className="py-16 flex justify-center">
        <LoadingSpinner size="lg" label="Đang tải kết quả..." />
      </div>
    );
  }

  if (error || !result || result.status !== 'RELEASED') {
    return (
      <Card className="max-w-2xl mx-auto p-8 text-center text-slate-600">
        <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
        <h1 className="text-lg font-bold text-slate-900">Kết quả chưa được công bố</h1>
        <p className="mt-2 text-sm text-slate-500">
          Bài làm này chưa được giáo viên công bố hoặc bạn không có quyền xem.
        </p>
        <Button variant="outline" className="mt-5" onClick={() => navigate('/attempts')}>
          Quay lại lịch sử bài làm
        </Button>
      </Card>
    );
  }

  const percentage =
    result.totalPoints > 0 ? Math.round((result.score / result.totalPoints) * 100) : 0;

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6">
      <Button
        variant="ghost"
        size="sm"
        className="mb-4 -ml-2"
        onClick={() => navigate('/attempts')}
      >
        <ArrowLeft className="w-4 h-4 mr-1.5" />
        Lịch sử bài làm
      </Button>

      <Card className="p-6 mb-6 bg-gradient-to-br from-indigo-50 to-white border-indigo-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600 mb-1">
              Kết quả bài thi
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{result.testTitle}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span>Lần thi #{result.attemptNumber}</span>
              <span className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Nộp: {formatDateTime(result.submittedAt)}
              </span>
              <span>Công bố: {formatDateTime(result.releasedAt)}</span>
            </div>
          </div>
          <div className="text-center rounded-xl bg-white border border-indigo-100 px-6 py-4 shadow-sm">
            <div className="text-3xl font-black text-indigo-700">
              {result.score}
              <span className="text-base font-semibold text-slate-400">/{result.totalPoints}</span>
            </div>
            <div className="text-xs font-medium text-slate-500">{percentage}% điểm</div>
            {result.passed != null && (
              <Badge
                variant={result.passed ? 'success' : 'destructive'}
                className="mt-2 text-[11px]"
              >
                {result.passed ? 'Đạt' : 'Chưa đạt'}
              </Badge>
            )}
          </div>
        </div>
        {result.passScore != null && (
          <p className="mt-4 text-xs text-slate-500">
            Điểm đạt yêu cầu:{' '}
            <span className="font-semibold text-slate-700">{result.passScore}</span>
          </p>
        )}
      </Card>

      <div className="space-y-4">
        {result.questions.map((question) => (
          <ResultQuestionCard key={question.snapshotId} question={question} />
        ))}
      </div>
    </div>
  );
};

function ResultQuestionCard({ question }: { question: ResultQuestion }) {
  const selected = new Set(question.selectedOptionIds ?? []);
  const isCorrect =
    question.score != null && question.points > 0 && question.score >= question.points;

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-start gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-white">
            {question.questionOrder}
          </span>
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <Badge variant="outline" className="text-[11px]">
                {questionTypeLabel(question.questionType)}
              </Badge>
              {question.score != null && (
                <Badge variant={isCorrect ? 'success' : 'secondary'} className="text-[11px]">
                  {question.score}/{question.points} điểm
                </Badge>
              )}
            </div>
            <MarkdownMathPreview content={question.prompt} />
          </div>
        </div>
      </div>

      {question.options.length > 0 && (
        <div className="space-y-2">
          {question.options.map((option) => {
            const isSelected = selected.has(option.id);
            return (
              <div
                key={option.id}
                className={`rounded-lg border px-3 py-2 text-sm ${
                  option.isCorrect
                    ? 'border-emerald-300 bg-emerald-50'
                    : isSelected
                      ? 'border-rose-300 bg-rose-50'
                      : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start gap-2">
                  {option.isCorrect ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                  ) : isSelected ? (
                    <XCircle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
                  ) : (
                    <span className="w-4 h-4 mt-0.5 shrink-0 rounded-full border border-slate-300" />
                  )}
                  <div className="min-w-0">
                    <MarkdownMathPreview content={option.text} className="text-sm" />
                    <div className="mt-1 flex gap-2 text-[11px]">
                      {option.isCorrect && (
                        <span className="font-semibold text-emerald-700">Đáp án đúng</span>
                      )}
                      {isSelected && (
                        <span className="font-semibold text-rose-700">Bạn đã chọn</span>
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

      {question.textAnswer && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
            Câu trả lời của bạn
          </div>
          <p className="text-sm text-slate-800 whitespace-pre-line">{question.textAnswer}</p>
        </div>
      )}

      {(question.questionType === 'ESSAY' || question.questionType === 'SHORT_ANSWER') &&
        !!question.attachments?.length && (
          <div className="mt-3">
            <AnswerImageGallery mediaIds={question.attachments.map(({ mediaId }) => mediaId)} />
          </div>
        )}

      {question.feedback && (
        <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
          <h3 className="mb-1 font-semibold">Nhận xét của giáo viên</h3>
          <MarkdownMathPreview content={question.feedback} variant="compact" />
        </div>
      )}

      {question.explanation && (
        <div className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600">
          <span className="font-semibold text-slate-700">Giải thích: </span>
          <MarkdownMathPreview content={question.explanation} variant="compact" />
        </div>
      )}
    </Card>
  );
}

function questionTypeLabel(type: ResultQuestion['questionType']) {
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
