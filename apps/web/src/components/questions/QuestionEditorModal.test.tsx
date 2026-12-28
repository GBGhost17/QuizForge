import type { Question } from '@quizforge/shared-types';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuestionEditorModal } from './QuestionEditorModal';

vi.mock('../../hooks/useQuestions', () => ({ useCheckDuplicates: () => ({}) }));

const timestamp = '2026-12-28T00:00:00.000Z';
const question: Question = {
  id: 'question-1',
  bankId: 'bank-1',
  type: 'SINGLE_CHOICE',
  prompt: 'Chọn một đáp án.',
  tags: [],
  difficulty: 'MEDIUM',
  defaultPoints: 1,
  isArchived: false,
  createdAt: timestamp,
  updatedAt: timestamp,
  options: [
    { text: 'Đáp án A', isCorrect: true, explanation: '**Giải thích cũ**' },
    { text: 'Đáp án B', isCorrect: false, explanation: 'Giữ nguyên giải thích B' },
  ].map((option, order) => ({
    ...option,
    order,
    id: `option-${order}`,
    questionId: 'question-1',
    createdAt: timestamp,
  })),
};

describe('QuestionEditorModal option Markdown', () => {
  afterEach(cleanup);

  it('previews and saves multiline option text containing fenced SVG and image Markdown', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <QuestionEditorModal
        isOpen
        questionToEdit={question}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />,
    );

    const text = [
      '```svg',
      '<svg viewBox="0 0 20 20"><title>Sơ đồ</title><circle cx="10" cy="10" r="5" /></svg>',
      '```',
      '',
      '![Hình AB // CD](/api/v1/media/abc)',
    ].join('\n');
    fireEvent.change(screen.getByRole('textbox', { name: 'Nội dung lựa chọn 1' }), {
      target: { value: text },
    });

    const diagram = await screen.findByRole('img', { name: 'Sơ đồ' });
    expect(diagram.closest('[data-variant="compact"]')).not.toBeNull();
    expect(screen.getByRole('img', { name: 'Hình AB // CD' }).getAttribute('src')).toBe(
      '/api/v1/media/abc',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Lưu câu hỏi' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0]?.[0].options[0].text).toBe(text);
  });

  it('loads, previews, and saves an edited option explanation without changing the others', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <QuestionEditorModal
        isOpen
        questionToEdit={question}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />,
    );

    const explanationInput = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Giải thích lựa chọn 1',
    });
    expect(explanationInput.value).toBe('**Giải thích cũ**');
    expect(screen.getByText('Giải thích cũ', { selector: 'strong' })).toBeTruthy();

    const explanation = '**Giải thích mới**\n\nDòng thứ hai';
    fireEvent.change(explanationInput, { target: { value: explanation } });
    expect(screen.getByText('Giải thích mới', { selector: 'strong' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu câu hỏi' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0]?.[0].options).toMatchObject([
      { text: 'Đáp án A', explanation },
      { text: 'Đáp án B', explanation: 'Giữ nguyên giải thích B' },
    ]);
  });
});
