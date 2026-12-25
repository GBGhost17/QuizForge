import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AttemptSubmissionSummary, Test } from '@quizforge/shared-types';
import { apiClient } from '../../lib/api-client';
import { TestSubmissionsOverviewPage } from './TestSubmissionsPage';

const test: Test = {
  id: 'test-1',
  authorId: 'author-1',
  title: 'Practice assessment',
  mode: 'ASSIGNMENT',
  status: 'PUBLISHED',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function LocationPath() {
  return <p>{useLocation().pathname}</p>;
}

function renderOverview({
  loadTest = async (): Promise<Test | null> => test,
  loadSubmissions = async (): Promise<AttemptSubmissionSummary[]> => [],
} = {}) {
  vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
    if (url === '/tests/test-1') return { data: await loadTest() };
    if (url === '/tests/test-1/attempts') return { data: await loadSubmissions() };
    throw new Error(`Unexpected GET: ${url}`);
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/tests/test-1/submissions']}>
        <Routes>
          <Route path="/tests/:id/submissions" element={<TestSubmissionsOverviewPage />} />
          <Route path="/tests/:id" element={<LocationPath />} />
          <Route path="/tests" element={<LocationPath />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TestSubmissionsOverviewPage', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows loading while the test and then its submissions are pending', async () => {
    renderOverview({ loadSubmissions: () => new Promise(() => {}) });

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: test.title })).toBeNull();
    expect(await screen.findByText('Đang tải danh sách bài nộp...')).toBeTruthy();
  });

  it('shows the empty state when there are no submissions', async () => {
    renderOverview();

    expect(await screen.findByRole('heading', { name: 'Chưa có bài nộp nào' })).toBeTruthy();
  });

  it('shows an error instead of the empty state when submissions cannot be loaded', async () => {
    renderOverview({
      loadSubmissions: async () => {
        throw new Error('Request failed');
      },
    });

    expect(await screen.findByText(/Không thể tải danh sách bài nộp/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Chưa có bài nộp nào' })).toBeNull();
  });

  it('shows only released scores and never renders private grading fields', async () => {
    const privateFields = {
      answers: [{ textAnswer: 'Private answer' }],
      rubric: { modelAnswer: 'Private rubric' },
      explanation: 'Private explanation',
    };
    const released = {
      id: 'attempt-1',
      userId: 'participant-1',
      participantName: 'Released participant',
      versionId: 'version-1',
      attemptNumber: 1,
      status: 'RELEASED',
      startedAt: '2026-01-01T00:00:00Z',
      submittedAt: '2026-01-01T00:30:00Z',
      score: 8,
      totalPoints: 10,
      ...privateFields,
    } satisfies AttemptSubmissionSummary;

    renderOverview({
      loadSubmissions: async () => [
        released,
        {
          ...released,
          id: 'attempt-2',
          userId: 'participant-2',
          participantName: 'Unreleased participant',
          status: 'FINALIZED',
          score: 7,
        },
      ],
    });

    expect(await screen.findByText('Released participant')).toBeTruthy();
    expect(screen.getByText('Unreleased participant')).toBeTruthy();
    expect(screen.getByText('Điểm: 8/10')).toBeTruthy();
    expect(screen.getByText(/Chưa công bố/)).toBeTruthy();
    expect(screen.queryByText('Điểm: 7/10')).toBeNull();
    expect(screen.queryByText(/Private (answer|rubric|explanation)/)).toBeNull();
  });

  it('navigates back to the test detail', async () => {
    renderOverview();

    fireEvent.click(await screen.findByRole('button', { name: 'Về chi tiết đề thi' }));
    expect(screen.getByText('/tests/test-1')).toBeTruthy();
  });

  it('navigates back to the test list when the test is missing', async () => {
    renderOverview({ loadTest: async () => null });

    expect(await screen.findByRole('heading', { name: 'Không tìm thấy đề thi' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại danh sách đề thi' }));
    expect(screen.getByText('/tests')).toBeTruthy();
  });
});
