import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { apiClient } from '../lib/api-client';
import type {
  FinalizeResponse,
  GradeAnswerDto,
  ReleaseResultsDto,
  ReleaseResultsResponse,
  ResultDetail,
  ResultSummary,
  SubmissionDetail,
  SubmissionListResponse,
  SubmissionQueryDto,
} from '@quizforge/shared-types';

export const GRADING_QUERY_KEY = ['grading'] as const;
export const RESULTS_QUERY_KEY = ['results'] as const;

export function useSubmissions(testId: string | undefined, query: SubmissionQueryDto = {}) {
  return useQuery<SubmissionListResponse>({
    queryKey: [...GRADING_QUERY_KEY, 'submissions', testId, query],
    queryFn: async () => {
      const { data } = await apiClient.get<SubmissionListResponse>(`/tests/${testId}/submissions`, {
        params: query,
      });
      return data;
    },
    enabled: Boolean(testId),
  });
}

export function useSubmissionDetail(testId: string | undefined, attemptId: string | undefined) {
  return useQuery<SubmissionDetail>({
    queryKey: [...GRADING_QUERY_KEY, 'submission', testId, attemptId],
    queryFn: async () => {
      const { data } = await apiClient.get<SubmissionDetail>(
        `/tests/${testId}/submissions/${attemptId}`,
      );
      return data;
    },
    enabled: Boolean(testId && attemptId),
  });
}

export function useGradeAnswer() {
  const queryClient = useQueryClient();

  return useMutation<
    { success: boolean; score: number },
    Error,
    { answerId: string; testId: string; attemptId: string; dto: GradeAnswerDto }
  >({
    mutationFn: async ({ answerId, dto }) => {
      const { data } = await apiClient.patch<{ success: boolean; score: number }>(
        `/answers/${answerId}/grade`,
        dto,
      );
      return data;
    },
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({
        queryKey: [...GRADING_QUERY_KEY, 'submission', variables.testId, variables.attemptId],
      });
      void queryClient.invalidateQueries({
        queryKey: [...GRADING_QUERY_KEY, 'submissions', variables.testId],
      });
    },
  });
}

export function useFinalizeAttempt() {
  const queryClient = useQueryClient();

  return useMutation<FinalizeResponse, Error, { testId: string; attemptId: string }>({
    mutationFn: async ({ testId, attemptId }) => {
      const { data } = await apiClient.post<FinalizeResponse>(
        `/tests/${testId}/submissions/${attemptId}/finalize`,
      );
      return data;
    },
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({
        queryKey: [...GRADING_QUERY_KEY, 'submission', variables.testId, variables.attemptId],
      });
      void queryClient.invalidateQueries({
        queryKey: [...GRADING_QUERY_KEY, 'submissions', variables.testId],
      });
      void queryClient.invalidateQueries({ queryKey: RESULTS_QUERY_KEY });
    },
  });
}

export function useReleaseResults() {
  const queryClient = useQueryClient();

  return useMutation<ReleaseResultsResponse, Error, { testId: string; dto?: ReleaseResultsDto }>({
    mutationFn: async ({ testId, dto = {} }) => {
      const { data } = await apiClient.post<ReleaseResultsResponse>(
        `/tests/${testId}/release`,
        dto,
      );
      return data;
    },
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({
        queryKey: [...GRADING_QUERY_KEY, 'submissions', variables.testId],
      });
      void queryClient.invalidateQueries({ queryKey: RESULTS_QUERY_KEY });
    },
  });
}

export function useMyResults() {
  return useQuery<ResultSummary[]>({
    queryKey: [...RESULTS_QUERY_KEY, 'my'],
    queryFn: async () => {
      const { data } = await apiClient.get<ResultSummary[]>('/results');
      return data;
    },
  });
}

export function useResultDetail(attemptId: string | undefined) {
  return useQuery<ResultDetail>({
    queryKey: [...RESULTS_QUERY_KEY, 'detail', attemptId],
    queryFn: async () => {
      const { data } = await apiClient.get<ResultDetail>(`/results/${attemptId}`);
      return data;
    },
    enabled: Boolean(attemptId),
    retry: (failureCount, error) =>
      failureCount < 3 && !(isAxiosError(error) && error.response?.status === 403),
  });
}
