import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SubmissionsPage } from './SubmissionsPage';
import { TestSubmissionsPage } from './TestSubmissionsPage';
import { SubmissionGradingPage } from './SubmissionGradingPage';
import { ResultPage } from '../results/ResultPage';
import { apiClient } from '../../lib/api-client';
import type {
  ResultDetail,
  SubmissionDetail,
  SubmissionListResponse,
  SubmissionSummary,
  Test,
} from '@quizforge/shared-types';

describe('Grading and results UI (Stage S09)', () => {
  let queryClient: QueryClient;

  const mockTest = {
    id: 'test-1',
    authorId: 'teacher-1',
    title: 'Kiểm tra Toán giữa kỳ',
    mode: 'ASSIGNMENT',
    status: 'PUBLISHED',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    versions: [
      {
        id: 'ver-1',
        testId: 'test-1',
        versionNumber: 1,
        title: 'Kiểm tra Toán giữa kỳ',
        maxAttempts: 1,
        shuffleQuestions: false,
        shuffleOptions: false,
        releaseMode: 'MANUAL',
        multipleChoiceScoring: 'EXACT_MATCH',
        totalPoints: 10,
        isPublished: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        questionSnapshots: [{ id: 'snap-1' }],
      },
    ],
  } as unknown as Test;

  const mockSubmissionSummary: SubmissionSummary = {
    id: 'att-1',
    versionId: 'ver-1',
    userId: 'student-1',
    studentName: 'Nguyễn Văn A',
    studentEmail: 'a@example.com',
    attemptNumber: 1,
    status: 'PENDING_REVIEW',
    startedAt: '2026-01-01T00:00:00.000Z',
    submittedAt: '2026-01-01T00:30:00.000Z',
    score: 4,
    totalPoints: 10,
    pendingManualCount: 1,
  };

  const mockSubmissions: SubmissionListResponse = {
    items: [mockSubmissionSummary],
    total: 1,
    page: 1,
    limit: 20,
  };

  const mockSubmissionDetail: SubmissionDetail = {
    ...mockSubmissionSummary,
    answers: [
      {
        answerId: 'answer-1',
        snapshotId: 'snap-1',
        questionOrder: 1,
        questionType: 'ESSAY',
        prompt: 'Trình bày cách giải phương trình.',
        points: 10,
        options: [],
        textAnswer: 'Đáp án tự luận của học sinh',
        isAutoGraded: false,
        score: null,
        feedback: null,
      },
    ],
  };

  const mockResult: ResultDetail = {
    id: 'att-1',
    testTitle: 'Kiểm tra Toán giữa kỳ',
    attemptNumber: 1,
    status: 'RELEASED',
    startedAt: '2026-01-01T00:00:00.000Z',
    submittedAt: '2026-01-01T00:30:00.000Z',
    releasedAt: '2026-01-02T00:00:00.000Z',
    score: 8,
    totalPoints: 10,
    passScore: 5,
    passed: true,
    questions: [
      {
        snapshotId: 'snap-1',
        questionOrder: 1,
        questionType: 'SINGLE_CHOICE',
        prompt: '2 + 2 bằng mấy?',
        points: 10,
        options: [
          { id: 'opt-1', text: '4', order: 1, isCorrect: true },
          { id: 'opt-2', text: '5', order: 2, isCorrect: false },
        ],
        selectedOptionIds: ['opt-1'],
        score: 8,
        feedback: 'Làm tốt',
        isAutoGraded: false,
      },
    ],
  };

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/tests') {
        return { data: { data: [mockTest], meta: { total: 1, page: 1, limit: 100 } } };
      }
      if (url === '/tests/test-1') {
        return { data: mockTest };
      }
      if (url === '/tests/test-1/submissions') {
        return { data: mockSubmissions };
      }
      if (url === '/tests/test-1/submissions/att-1') {
        return { data: mockSubmissionDetail };
      }
      if (url === '/results/att-1') {
        return { data: mockResult };
      }
      return { data: null };
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists tests and links to their submissions', async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/submissions']}>
          <Routes>
            <Route path="/submissions" element={<SubmissionsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Kiểm tra Toán giữa kỳ')).toBeTruthy();
    expect(screen.getByText(/Công bố thủ công/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Xem bài nộp/ })).toBeTruthy();
  });

  it('renders submission list with pending manual count', async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/tests/test-1/submissions']}>
          <Routes>
            <Route path="/tests/:id/submissions" element={<TestSubmissionsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Nguyễn Văn A')).toBeTruthy();
    expect(screen.getByText('1 câu chờ chấm')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Công bố kết quả/ })).toBeTruthy();
  });

  it('renders manual grading form for an essay answer', async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/tests/test-1/submissions/att-1']}>
          <Routes>
            <Route path="/tests/:id/submissions/:attemptId" element={<SubmissionGradingPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Nguyễn Văn A')).toBeTruthy();
    expect(screen.getByText('Đáp án tự luận của học sinh')).toBeTruthy();
    expect(screen.getByLabelText('Điểm')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Chấm câu này/ })).toBeTruthy();
  });

  it('requires a reason and sends it when feedback changes on a graded answer', async () => {
    const gradedDetail: SubmissionDetail = {
      ...mockSubmissionDetail,
      status: 'FINALIZED',
      score: 8,
      answers: [
        {
          answerId: 'answer-1',
          snapshotId: 'snap-1',
          questionOrder: 1,
          questionType: 'ESSAY',
          prompt: 'Trình bày cách giải phương trình.',
          points: 10,
          options: [],
          textAnswer: 'Đáp án tự luận của học sinh',
          isAutoGraded: false,
          score: 8,
          feedback: 'Cũ',
        },
      ],
    };
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/tests/test-1') return { data: mockTest };
      if (url === '/tests/test-1/submissions/att-1') return { data: gradedDetail };
      return { data: null };
    });
    const patchSpy = vi
      .spyOn(apiClient, 'patch')
      .mockResolvedValue({ data: { success: true, score: 8 } } as never);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/tests/test-1/submissions/att-1']}>
          <Routes>
            <Route path="/tests/:id/submissions/:attemptId" element={<SubmissionGradingPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByLabelText('Điểm')).toBeTruthy();
    expect(screen.getByLabelText(/Lý do chỉnh điểm/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Nhận xét'), { target: { value: 'Mới' } });
    fireEvent.click(screen.getByRole('button', { name: /Cập nhật điểm/ }));
    expect(await screen.findByText(/Vui lòng nhập lý do/)).toBeTruthy();
    expect(patchSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Lý do chỉnh điểm/), {
      target: { value: 'Sửa nhận xét' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Cập nhật điểm/ }));
    await waitFor(() =>
      expect(patchSpy).toHaveBeenCalledWith(
        '/answers/answer-1/grade',
        expect.objectContaining({
          score: 8,
          feedback: 'Mới',
          reason: 'Sửa nhận xét',
        }) as unknown,
      ),
    );
  });

  it('shows released score and correct answers to the student', async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/results/att-1']}>
          <Routes>
            <Route path="/results/:attemptId" element={<ResultPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Kiểm tra Toán giữa kỳ')).toBeTruthy();
    expect(screen.getByText('8')).toBeTruthy();
    expect(screen.getByText(/Đáp án đúng/)).toBeTruthy();
    expect(screen.getByText('Làm tốt')).toBeTruthy();
  });
});
