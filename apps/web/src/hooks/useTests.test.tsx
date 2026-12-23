import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { type ReactNode } from 'react';
import { useTestSubmissions } from './useTests';
import { apiClient } from '../lib/api-client';
import type { AttemptSubmissionSummary } from '@quizforge/shared-types';

describe('useTestSubmissions hook', () => {
  let queryClient: QueryClient;

  const createWrapper = () => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    return function QueryWrapper({ children }: { children: ReactNode }) {
      return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches submissions for the given test id', async () => {
    const mockSubmissions: AttemptSubmissionSummary[] = [
      {
        id: 'att-1',
        userId: 'student-1',
        participantName: 'Student One',
        versionId: 'ver-1',
        attemptNumber: 1,
        status: 'RELEASED',
        startedAt: '2026-12-20T10:00:00.000Z',
        submittedAt: '2026-12-20T10:20:00.000Z',
        score: 9,
        totalPoints: 10,
      },
      {
        id: 'att-2',
        userId: 'student-2',
        participantName: 'Student Two',
        versionId: 'ver-1',
        attemptNumber: 1,
        status: 'FINALIZED',
        startedAt: '2026-12-20T09:00:00.000Z',
        submittedAt: '2026-12-20T09:15:00.000Z',
        score: null,
        totalPoints: 10,
      },
    ];

    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: mockSubmissions,
    });

    const { result } = renderHook(() => useTestSubmissions('test-1'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(getSpy).toHaveBeenCalledWith('/tests/test-1/attempts');
    expect(result.current.data).toEqual(mockSubmissions);
    // Unreleased score must stay null (release gating is enforced server-side).
    expect(result.current.data?.[1]?.score).toBeNull();
  });

  it('does not fetch when testId is missing', () => {
    const getSpy = vi.spyOn(apiClient, 'get');

    const { result } = renderHook(() => useTestSubmissions(undefined), {
      wrapper: createWrapper(),
    });

    expect(result.current.fetchStatus).toBe('idle');
    expect(getSpy).not.toHaveBeenCalled();
  });
});
