import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ChevronRight, ClipboardList, FileText } from 'lucide-react';
import { useTests } from '../../hooks/useTests';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import type { TestStatus } from '@quizforge/shared-types';

const statusLabels: Record<TestStatus, string> = {
  DRAFT: 'Bản nháp',
  PUBLISHED: 'Đã xuất bản',
  CLOSED: 'Đã đóng',
  ARCHIVED: 'Lưu trữ',
};

export const SubmissionsPage: React.FC = () => {
  const navigate = useNavigate();
  const { data, isLoading, error } = useTests({ limit: 100 });
  const tests = data?.data ?? [];

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 sm:px-6">
      <div className="mb-8">
        <div className="flex items-center gap-2 text-indigo-600 font-semibold text-xs uppercase tracking-wider mb-1">
          <ClipboardList className="w-4 h-4" />
          Bài nộp & Chấm thi
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
          Chọn đề thi để chấm bài
        </h1>
        <p className="mt-1 text-slate-500 text-sm">
          Xem danh sách bài nộp, chấm câu tự luận và công bố kết quả theo chính sách của từng đề.
        </p>
      </div>

      {isLoading ? (
        <div className="py-16 flex justify-center">
          <LoadingSpinner size="lg" label="Đang tải danh sách đề thi..." />
        </div>
      ) : error ? (
        <Card className="p-8 text-center text-rose-600 bg-rose-50/50 border-rose-200">
          <p className="text-sm font-medium">Không thể tải danh sách đề thi. Vui lòng thử lại.</p>
        </Card>
      ) : tests.length === 0 ? (
        <Card className="p-12 text-center border-dashed border-slate-200 bg-slate-50/50">
          <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-700">Chưa có đề thi nào</h3>
          <p className="text-xs text-slate-500 mt-1">
            Tạo và xuất bản đề thi trước khi xem bài nộp của học sinh.
          </p>
          <Button className="mt-4" size="sm" onClick={() => navigate('/tests')}>
            Đi tới danh sách đề thi
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          {tests.map((test) => (
            <Card
              key={test.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold text-slate-900 truncate">{test.title}</h2>
                  <Badge variant={test.status === 'PUBLISHED' ? 'success' : 'secondary'}>
                    {statusLabels[test.status]}
                  </Badge>
                </div>
                <p className="text-xs text-slate-500">
                  {test.versions?.[0]?.questionSnapshots?.length ?? 0} câu hỏi ·{' '}
                  {test.versions?.[0]?.totalPoints ?? 0} điểm ·{' '}
                  {getReleaseModeLabel(test.versions?.[0]?.releaseMode)}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/tests/${test.id}/submissions`)}
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                Xem bài nộp
                <ChevronRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

function getReleaseModeLabel(mode?: string) {
  switch (mode) {
    case 'AFTER_ALL_GRADED':
      return 'Công bố khi chấm xong tất cả';
    case 'MANUAL':
      return 'Công bố thủ công';
    default:
      return 'Công bố khi chốt điểm';
  }
}
