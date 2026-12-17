import React from 'react';
import { Badge } from '../ui/badge';
import type { AttemptStatus } from '@quizforge/shared-types';

const STATUS_CONFIG: Record<AttemptStatus, { label: string; className: string }> = {
  IN_PROGRESS: { label: 'Đang làm bài', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  SUBMITTED: { label: 'Đã nộp bài', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  AUTO_GRADED: {
    label: 'Đã chấm tự động',
    className: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  PENDING_REVIEW: {
    label: 'Chờ chấm tay',
    className: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  FINALIZED: { label: 'Đã chốt điểm', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  RELEASED: { label: 'Đã công bố', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

export function GradingStatusBadge({ status }: { status: AttemptStatus }) {
  const config = STATUS_CONFIG[status];
  return (
    <Badge variant="outline" className={`text-xs ${config.className}`}>
      {config.label}
    </Badge>
  );
}
