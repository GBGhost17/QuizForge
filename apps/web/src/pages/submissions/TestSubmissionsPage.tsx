import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, Send, UserRound } from 'lucide-react';
import { useReleaseResults, useSubmissions } from '../../hooks/useGrading';
import { useTest } from '../../hooks/useTests';
import { GradingStatusBadge } from '../../components/grading/GradingStatusBadge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import type { AttemptStatus } from '@quizforge/shared-types';

const statusOptions: Array<{ value: '' | AttemptStatus; label: string }> = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'PENDING_REVIEW', label: 'Chờ chấm tay' },
  { value: 'FINALIZED', label: 'Đã chốt điểm' },
  { value: 'RELEASED', label: 'Đã công bố' },
];

export const TestSubmissionsPage: React.FC = () => {
  const { id: testId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [status, setStatus] = useState<'' | AttemptStatus>('');
  const [notice, setNotice] = useState<string | null>(null);

  const { data: test } = useTest(testId);
  const { data, isLoading, error } = useSubmissions(testId, status ? { status } : {});
  const releaseMutation = useReleaseResults();
  const releaseMode = test?.versions?.[0]?.releaseMode;

  const handleRelease = async () => {
    if (!testId) return;
    setNotice(null);
    try {
      const result = await releaseMutation.mutateAsync({ testId });
      setNotice(
        `Đã công bố ${result.releasedCount} bài làm${
          result.skippedCount > 0 ? `, bỏ qua ${result.skippedCount} bài chưa đủ điều kiện` : ''
        }.`,
      );
    } catch {
      setNotice('Không thể công bố kết quả. Vui lòng kiểm tra lại trạng thái bài làm.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto py-8 px-4 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-8">
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="mb-2 -ml-2"
            onClick={() => navigate('/submissions')}
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Danh sách đề thi
          </Button>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Bài nộp: {test?.title ?? 'Đang tải...'}
          </h1>
          <p className="mt-1 text-slate-500 text-sm">
            {releaseMode === 'MANUAL'
              ? 'Đề này công bố thủ công. Hãy chốt điểm từng bài trước khi công bố.'
              : releaseMode === 'AFTER_ALL_GRADED'
                ? 'Kết quả sẽ tự công bố khi tất cả bài làm đã chốt điểm.'
                : 'Kết quả sẽ tự công bố ngay khi bài làm được chốt điểm.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as '' | AttemptStatus)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            aria-label="Lọc trạng thái bài nộp"
          >
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {releaseMode === 'MANUAL' && (
            <Button
              size="sm"
              onClick={handleRelease}
              isLoading={releaseMutation.isPending}
              leftIcon={<Send className="w-4 h-4" />}
            >
              Công bố kết quả
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <div className="mb-5 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
          {notice}
        </div>
      )}

      {isLoading ? (
        <div className="py-16 flex justify-center">
          <LoadingSpinner size="lg" label="Đang tải danh sách bài nộp..." />
        </div>
      ) : error ? (
        <Card className="p-8 text-center text-rose-600 bg-rose-50/50 border-rose-200">
          <p className="text-sm font-medium">Không thể tải danh sách bài nộp.</p>
        </Card>
      ) : !data || data.items.length === 0 ? (
        <Card className="p-12 text-center border-dashed border-slate-200 bg-slate-50/50">
          <UserRound className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-700">Chưa có bài nộp phù hợp</h3>
          <p className="text-xs text-slate-500 mt-1">
            Học sinh chưa nộp bài hoặc không có bài làm ở trạng thái đã chọn.
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Học sinh</th>
                  <th className="px-4 py-3 font-semibold">Lần thi</th>
                  <th className="px-4 py-3 font-semibold">Trạng thái</th>
                  <th className="px-4 py-3 font-semibold">Điểm</th>
                  <th className="px-4 py-3 font-semibold">Nộp lúc</th>
                  <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((submission) => (
                  <tr key={submission.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{submission.studentName}</div>
                      <div className="text-xs text-slate-500">{submission.studentEmail}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">#{submission.attemptNumber}</td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        <GradingStatusBadge status={submission.status} />
                        {submission.pendingManualCount > 0 && (
                          <div className="flex items-center gap-1 text-[11px] text-purple-700">
                            <Clock className="w-3 h-3" />
                            {submission.pendingManualCount} câu chờ chấm
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {submission.score != null ? (
                        <span className="font-semibold text-slate-800">
                          {submission.score}/{submission.totalPoints}
                        </span>
                      ) : (
                        <Badge variant="outline" className="text-[11px]">
                          Chưa có
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {formatDateTime(submission.submittedAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate(`/tests/${testId}/submissions/${submission.id}`)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                        Chấm bài
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}
