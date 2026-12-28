import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import React from 'react';
import { JoinSessionPage } from './JoinSessionPage';
import { TakeTestPage } from './TakeTestPage';
import { AttemptSubmittedPage } from './AttemptSubmittedPage';
import { AttemptsHistoryPage } from './AttemptsHistoryPage';
import { apiClient } from '../../lib/api-client';
import { useAuthStore } from '../../stores/auth.store';
import type { AttemptDetail, AttemptSummary, SessionPreview } from '@quizforge/shared-types';

describe('Attempts Feature Integration (Stage S08: Student Attempt Engine)', () => {
  let queryClient: QueryClient;

  const mockUser = {
    id: 'user-1',
    email: 'student@example.com',
    name: 'Học sinh A',
    role: 'USER' as const,
    isEmailVerified: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const mockSessionPreview: SessionPreview = {
    sessionId: 'sess-1',
    joinCode: 'ABC123',
    testTitle: 'Bài kiểm tra Toán học kỳ 1',
    description: 'Đề thi chính thức môn Toán',
    instructions: 'Không sử dụng tài liệu',
    authorName: 'Thầy Nguyễn Văn A',
    timeLimitMinutes: 45,
    totalQuestions: 2,
    totalPoints: 10,
    maxAttempts: 2,
    usedAttempts: 0,
    activeAttemptId: null,
    canAttempt: true,
  };

  const mockAttemptDetail: AttemptDetail = {
    id: 'att-1',
    versionId: 'ver-1',
    sessionId: 'sess-1',
    userId: 'user-1',
    attemptNumber: 1,
    status: 'IN_PROGRESS',
    totalPoints: 10,
    startedAt: new Date().toISOString(),
    submittedAt: null,
    expiresAt: new Date(Date.now() + 2700000).toISOString(),
    serverTime: new Date().toISOString(),
    timeLimitMinutes: 45,
    title: 'Bài kiểm tra Toán học kỳ 1',
    instructions: 'Không sử dụng tài liệu',
    questions: [
      {
        snapshotId: 'snap-1',
        order: 1,
        points: 5,
        type: 'SINGLE_CHOICE',
        prompt: '1 + 1 bằng mấy?',
        options: [
          { id: 'opt-1', text: '2', order: 1 },
          { id: 'opt-2', text: '3', order: 2 },
        ],
      },
      {
        snapshotId: 'snap-2',
        order: 2,
        points: 5,
        type: 'SHORT_ANSWER',
        prompt: 'Thủ đô của Việt Nam là gì?',
        options: [],
      },
    ],
    answers: {},
  };

  const mockAttemptSummaries: AttemptSummary[] = [
    {
      id: 'att-1',
      versionId: 'ver-1',
      sessionId: 'sess-1',
      testTitle: 'Bài kiểm tra Toán học kỳ 1',
      attemptNumber: 1,
      status: 'IN_PROGRESS',
      startedAt: new Date().toISOString(),
      submittedAt: null,
      score: null,
      totalPoints: 10,
    },
    {
      id: 'att-2',
      versionId: 'ver-2',
      sessionId: 'sess-2',
      testTitle: 'Kiểm tra Tiếng Anh 15 phút',
      attemptNumber: 1,
      status: 'SUBMITTED',
      startedAt: new Date(Date.now() - 86400000).toISOString(),
      submittedAt: new Date(Date.now() - 85500000).toISOString(),
      score: null,
      totalPoints: 10,
    },
  ];

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    useAuthStore.setState({
      accessToken: 'mock-token',
      isAuthenticated: true,
      isInitialized: true,
    });

    queryClient.setQueryData(['auth', 'me'], mockUser);

    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/auth/me') {
        return { data: mockUser };
      }
      if (url.includes('/sessions/join/ABC123')) {
        return { data: mockSessionPreview };
      }
      if (url === '/attempts/att-1') {
        return { data: mockAttemptDetail };
      }
      if (url === '/attempts') {
        return { data: mockAttemptSummaries };
      }
      return { data: null };
    });

    vi.spyOn(apiClient, 'post').mockImplementation(async (url: string) => {
      if (url.includes('/sessions/join/ABC123/start')) {
        return { data: mockAttemptDetail };
      }
      if (url.includes('/attempts/att-1/submit')) {
        return {
          data: {
            id: 'att-1',
            status: 'SUBMITTED',
            submittedAt: new Date().toISOString(),
            message: 'Nộp bài thi thành công',
          },
        };
      }
      return { data: {} };
    });

    vi.spyOn(apiClient, 'patch').mockImplementation(async () => {
      return { data: { success: true, savedCount: 1, serverTime: new Date().toISOString() } };
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('JoinSessionPage', () => {
    it('renders input and displays test preview when valid code is entered', async () => {
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/join?code=ABC123']}>
            <JoinSessionPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(screen.getByText('Vào phòng thi bài kiểm tra')).toBeTruthy();

      await waitFor(() => {
        expect(screen.getByText('Bài kiểm tra Toán học kỳ 1')).toBeTruthy();
      });

      expect(screen.getByText('Thầy Nguyễn Văn A')).toBeTruthy();
      expect(screen.getByText(/Bắt đầu làm bài thi/i)).toBeTruthy();
    });

    it('displays warning when attempts limit is exceeded', async () => {
      vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/auth/me') {
          return { data: mockUser };
        }
        if (url.includes('/sessions/join/ABC123')) {
          return {
            data: {
              ...mockSessionPreview,
              canAttempt: false,
              usedAttempts: 2,
              reason: 'Bạn đã sử dụng hết số lượt làm bài cho phép cho bài thi này',
            },
          };
        }
        return { data: null };
      });

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/join?code=ABC123']}>
            <JoinSessionPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(
          screen.getByText('Bạn đã sử dụng hết số lượt làm bài cho phép cho bài thi này'),
        ).toBeTruthy();
      });

      expect(screen.queryByText(/Bắt đầu làm bài thi/i)).toBeNull();
    });
  });

  describe('TakeTestPage', () => {
    function renderRunner() {
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/take-test/att-1']}>
            <Routes>
              <Route path="/take-test/:attemptId" element={<TakeTestPage />} />
              <Route path="/attempts/:attemptId/submitted" element={<AttemptSubmittedPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    }

    it('only accepts images on written answers and saves the first five in selection order', async () => {
      let uploadNumber = 0;
      const post = vi.mocked(apiClient.post).mockImplementation(async () => ({
        data: { id: `media-${++uploadNumber}` },
      }));
      renderRunner();
      await screen.findByText('1 + 1 bằng mấy?');
      expect(screen.queryByLabelText('Đính kèm ảnh')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Câu tiếp theo' }));
      const picker = screen.getByLabelText('Đính kèm ảnh') as HTMLInputElement;
      const files = Array.from(
        { length: 6 },
        (_, index) => new File(['image'], `${index}.png`, { type: 'image/png' }),
      );
      fireEvent.change(picker, { target: { files } });
      const ids = ['media-1', 'media-2', 'media-3', 'media-4', 'media-5'];
      await waitFor(() =>
        expect(apiClient.patch).toHaveBeenLastCalledWith('/attempts/att-1/answers', {
          answers: [{ snapshotId: 'snap-2', attachmentMediaIds: ids }],
        }),
      );
      expect(
        post.mock.calls.map(([url, body]) => [
          url,
          body instanceof FormData && (body.get('file') as File | null)?.name,
        ]),
      ).toEqual(files.slice(0, 5).map((file) => ['/media/answer-attachments', file.name]));
      expect(picker.disabled).toBe(true);
      expect(screen.getByRole('alert').textContent).toContain('tối đa 5 ảnh');
      fireEvent.click(screen.getByRole('button', { name: 'Xóa ảnh 2' }));
      await waitFor(() =>
        expect(apiClient.patch).toHaveBeenLastCalledWith('/attempts/att-1/answers', {
          answers: [
            { snapshotId: 'snap-2', attachmentMediaIds: ids.filter((id) => id !== 'media-2') },
          ],
        }),
      );
    });

    it('pastes an image, blocks submit on save failure and locks edits while submitting', async () => {
      vi.mocked(apiClient.patch).mockRejectedValue(new Error('offline'));
      const post = vi.mocked(apiClient.post).mockImplementation((url) => {
        if (url === '/media/answer-attachments') return Promise.resolve({ data: { id: 'pasted' } });
        return new Promise(() => {});
      });
      renderRunner();
      fireEvent.click(await screen.findByRole('button', { name: 'Câu tiếp theo' }));
      const answer = screen.getByRole('textbox') as HTMLInputElement;
      fireEvent.paste(answer, {
        clipboardData: { files: [new File(['image'], 'pasted.png', { type: 'image/png' })] },
      });
      await screen.findByRole('button', { name: 'Thử lưu lại' });
      fireEvent.click(screen.getByRole('button', { name: 'Nộp bài' }));
      fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nộp bài' }));
      await screen.findByRole('button', { name: 'Xác nhận nộp bài' });
      expect(post).not.toHaveBeenCalledWith('/attempts/att-1/submit');

      vi.mocked(apiClient.patch).mockResolvedValue({ data: { success: true } });
      fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nộp bài' }));
      await waitFor(() => expect(post).toHaveBeenCalledWith('/attempts/att-1/submit'));
      expect((screen.getByLabelText('Đính kèm ảnh') as HTMLInputElement).disabled).toBe(true);
      expect(
        (screen.getByRole('button', { name: 'Xóa ảnh 1' }) as HTMLButtonElement).disabled,
      ).toBe(true);
      fireEvent.paste(answer, {
        clipboardData: { files: [new File(['image'], 'late.png', { type: 'image/png' })] },
      });
      expect(post).toHaveBeenCalledTimes(2);
    });

    it('does not save uploads that complete after expiration', async () => {
      let finishUpload = () => {};
      const post = vi.mocked(apiClient.post);
      post.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishUpload = () => resolve({ data: { id: 'expired-upload' } });
          }),
      );
      renderRunner();
      fireEvent.click(await screen.findByRole('button', { name: 'Câu tiếp theo' }));
      const picker = screen.getByLabelText('Đính kèm ảnh') as HTMLInputElement;
      fireEvent.change(picker, {
        target: { files: [new File(['image'], 'late.png', { type: 'image/png' })] },
      });
      const signal = post.mock.calls[0]?.[2]?.signal;
      const now = new Date().toISOString();
      act(() =>
        queryClient.setQueryData(['attempts', 'att-1'], {
          ...mockAttemptDetail,
          expiresAt: now,
          serverTime: now,
        }),
      );
      await waitFor(() => expect(post).toHaveBeenCalledWith('/attempts/att-1/submit'));
      expect(signal?.aborted).toBe(true);
      await act(async () => finishUpload());
      expect(apiClient.patch).not.toHaveBeenCalled();
    });

    it('renders assessment runner with question palette, markdown prompt and options', async () => {
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/take-test/att-1']}>
            <Routes>
              <Route path="/take-test/:attemptId" element={<TakeTestPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Bài kiểm tra Toán học kỳ 1')).toBeTruthy();
      });

      expect(screen.getByText('1 + 1 bằng mấy?')).toBeTruthy();
      expect(screen.getAllByText('2').length).toBeGreaterThan(0);
      expect(screen.getByText('3')).toBeTruthy();
      expect(screen.getByRole('timer', { name: 'Thời gian còn lại' })).toBeTruthy();
      expect(screen.getByText('Mục lục câu hỏi')).toBeTruthy();
    });

    it('auto-submits once when the countdown reaches zero', async () => {
      const now = Date.now();
      queryClient.setQueryData(['attempts', 'att-1'], {
        ...mockAttemptDetail,
        expiresAt: new Date(now - 1000).toISOString(),
        serverTime: new Date(now).toISOString(),
      });

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/take-test/att-1']}>
            <Routes>
              <Route path="/take-test/:attemptId" element={<TakeTestPage />} />
              <Route path="/attempts/:attemptId/submitted" element={<AttemptSubmittedPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/attempts/att-1/submit'));
      expect(apiClient.post).toHaveBeenCalledTimes(1);
      expect(await screen.findByText('Nộp bài thi thành công!')).toBeTruthy();
    });

    it('opens submit confirmation modal when Nộp bài is clicked', async () => {
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/take-test/att-1']}>
            <Routes>
              <Route path="/take-test/:attemptId" element={<TakeTestPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('1 + 1 bằng mấy?')).toBeTruthy();
      });

      const submitBtn = screen.getByRole('button', { name: /Nộp bài/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText('Xác nhận nộp bài thi')).toBeTruthy();
      });

      expect(screen.getByText('Quay lại làm bài')).toBeTruthy();
      expect(screen.getByText('Xác nhận nộp bài')).toBeTruthy();
    });
  });

  describe('AttemptSubmittedPage', () => {
    it('renders confirmation card with submission details', async () => {
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/attempts/att-1/submitted']}>
            <Routes>
              <Route path="/attempts/:attemptId/submitted" element={<AttemptSubmittedPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Nộp bài thi thành công!')).toBeTruthy();
      });

      expect(screen.getByText('Xem lịch sử làm bài')).toBeTruthy();
      expect(screen.getByText('Về trang chủ')).toBeTruthy();
    });
  });

  describe('AttemptsHistoryPage', () => {
    it('renders list of user past attempts with status badges', async () => {
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/attempts']}>
            <Routes>
              <Route path="/attempts" element={<AttemptsHistoryPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Bài kiểm tra Toán học kỳ 1')).toBeTruthy();
      });

      expect(screen.getByText('Kiểm tra Tiếng Anh 15 phút')).toBeTruthy();
      expect(screen.getByText('Đang làm dở')).toBeTruthy();
      expect(screen.getByText('Đã nộp bài')).toBeTruthy();
    });
  });
});
