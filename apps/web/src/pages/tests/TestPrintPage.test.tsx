import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { downloadExamDocx, fetchExamExportSource } from '../../lib/exam-export-api';
import { TestPrintPage } from './TestPrintPage';

vi.mock('../../lib/exam-export-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/exam-export-api')>()),
  fetchExamExportSource: vi.fn(),
  downloadExamDocx: vi.fn(),
}));

afterEach(() => vi.restoreAllMocks());

it('prints the selected variants, uses the same DOCX settings, and shows keys only on request', async () => {
  vi.mocked(fetchExamExportSource).mockImplementation(async (_id, mode) => ({
    testId: 'test',
    versionId: 'v1',
    title: 'Exam',
    questionSnapshots: [
      {
        id: 'question',
        type: 'SHORT_ANSWER',
        order: 0,
        points: 2,
        prompt: 'Solve $x^2$',
        options: [],
        ...(mode === 'teacher' ? { rubric: { acceptedAnswers: ['Reference answer'] } } : {}),
      },
    ],
  }));
  const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[
          '/tests/test/print?startCode=205&variantCount=2&shuffleQuestions=true&seed=demo',
        ]}
      >
        <Routes>
          <Route path="/tests/:id/print" element={<TestPrintPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const first = await screen.findByRole('article', { name: 'Mã đề 205' });
  expect(first.querySelector('.katex')).not.toBeNull();
  expect(screen.getByRole('article', { name: 'Mã đề 206' })).toBeTruthy();
  expect(screen.queryByText('Reference answer')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'In / Lưu PDF' }));
  expect(print).toHaveBeenCalledOnce();

  fireEvent.change(screen.getByLabelText('Loại bản in'), { target: { value: 'teacher' } });
  expect(await screen.findAllByText('Reference answer')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Xuất DOCX' }));
  await waitFor(() =>
    expect(downloadExamDocx).toHaveBeenCalledWith('test', {
      mode: 'teacher',
      variantCount: 2,
      startCode: 205,
      seed: 'demo',
      shuffleQuestions: true,
      shuffleOptions: false,
    }),
  );
  fireEvent.change(screen.getByLabelText('Loại bản in'), { target: { value: 'student' } });
  expect(screen.queryByText('Reference answer')).toBeNull();
  await screen.findByRole('article', { name: 'Mã đề 205' });
});
