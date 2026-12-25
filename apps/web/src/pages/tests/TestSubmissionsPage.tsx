import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, FileText, Lock, RotateCcw, Search, Users } from 'lucide-react';
import { useTest, useTestSubmissions } from '../../hooks/useTests';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import type { AttemptStatus } from '@quizforge/shared-types';

export function TestSubmissionsOverviewPage() {
  const { id: testId } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { data: test, isLoading: isLoadingTest } = useTest(testId);
  const { data: submissions, isLoading, error } = useTestSubmissions(testId);
  const [searchTerm, setSearchTerm] = useState('');

  const filteredSubmissions = (submissions || []).filter((sub) =>
    sub.participantName.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  if (isLoadingTest) {
    return (
      <div className="flex h-64 items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (!test) {
    return (
      <Card className="p-8 text-center border-red-200 bg-red-50/50">
        <h2 className="text-lg font-bold text-red-700">Không tìm thấy đề thi</h2>
        <Button onClick={() => navigate('/tests')} className="mt-4">
          Quay lại danh sách đề thi
        </Button>
      </Card>
    );
  }

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 sm:px-6">
      <div className="mb-8">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate(`/tests/${test.id}`)}
          className="mb-4"
        >
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Về chi tiết đề thi
        </Button>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-primary-600 font-semibold text-xs uppercase tracking-wider mb-1">
              <Users className="w-4 h-4" /> Bài nộp của đề thi
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              {test.title}
            </h1>
            <p className="mt-1 text-slate-500 text-sm">
              Danh sách thí sinh đã nộp bài. Điểm số chỉ hiển thị sau khi kết quả được công bố.
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6">
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo tên thí sinh..."
            className="pl-9 h-10 text-sm"
            aria-label="Tìm kiếm theo tên thí sinh"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="py-16 flex flex-col items-center justify-center text-slate-500">
          <LoadingSpinner size="lg" />
          <p className="mt-3 text-sm">Đang tải danh sách bài nộp...</p>
        </div>
      ) : error ? (
        <Card className="p-8 text-center text-rose-600 bg-rose-50/50 border-rose-200">
          <p className="text-sm font-medium">
            Không thể tải danh sách bài nộp. Vui lòng thử lại sau.
          </p>
        </Card>
      ) : filteredSubmissions.length === 0 ? (
        <Card className="p-12 text-center border-dashed border-slate-200 bg-slate-50/50">
          <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-700">Chưa có bài nộp nào</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Khi thí sinh bắt đầu làm bài, bài nộp sẽ xuất hiện tại đây.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredSubmissions.map((sub) => {
            const startedDate = new Date(sub.startedAt).toLocaleString('vi-VN', {
              dateStyle: 'short',
              timeStyle: 'short',
            });

            return (
              <Card
                key={sub.id}
                className="p-5 bg-white border-slate-200 hover:border-slate-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-slate-900 truncate">
                      {sub.participantName}
                    </h3>
                    {getStatusBadge(sub.status)}
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-500 flex-wrap">
                    <span className="flex items-center gap-1">
                      <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                      Lượt thi #{sub.attemptNumber}
                    </span>
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Bắt đầu: {startedDate}
                    </span>
                    <span className="flex items-center gap-1 font-medium text-slate-700">
                      {sub.status === 'RELEASED' && sub.score !== null ? (
                        `Điểm: ${sub.score}/${sub.totalPoints}`
                      ) : (
                        <span className="flex items-center gap-1 text-slate-400">
                          <Lock className="w-3.5 h-3.5" />
                          Chưa công bố (thang {sub.totalPoints}đ)
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function getStatusBadge(status: AttemptStatus) {
  switch (status) {
    case 'IN_PROGRESS':
      return (
        <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-xs">
          Đang làm bài
        </Badge>
      );
    case 'SUBMITTED':
      return (
        <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs">
          Đã nộp
        </Badge>
      );
    case 'AUTO_GRADED':
    case 'PENDING_REVIEW':
      return (
        <Badge variant="outline" className="bg-purple-50 text-purple-700 border-purple-200 text-xs">
          Đang chấm điểm
        </Badge>
      );
    case 'FINALIZED':
      return (
        <Badge
          variant="outline"
          className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs"
        >
          Đã chốt điểm
        </Badge>
      );
    case 'RELEASED':
      return (
        <Badge variant="success" className="text-xs">
          Đã công bố
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="text-xs">
          {status}
        </Badge>
      );
  }
}
