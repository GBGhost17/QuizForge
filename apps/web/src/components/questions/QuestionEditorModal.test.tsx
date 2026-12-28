import type { Question } from '@quizforge/shared-types';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuestionEditorModal } from './QuestionEditorModal';
import { uploadQuestionImage } from '../../lib/media-api';

vi.mock('../../hooks/useQuestions', () => ({ useCheckDuplicates: () => ({}) }));
vi.mock('../../lib/media-api', () => ({ uploadQuestionImage: vi.fn() }));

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
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Giải thích lựa chọn 1',
    });
    expect(input.value).toBe('**Giải thích cũ**');
    expect(screen.getByText('Giải thích cũ', { selector: 'strong' })).toBeTruthy();
    const explanation = '**Giải thích mới**\n\nDòng thứ hai';
    fireEvent.change(input, { target: { value: explanation } });
    expect(screen.getByText('Giải thích mới', { selector: 'strong' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu câu hỏi' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0]?.[0].options).toMatchObject([
      { text: 'Đáp án A', explanation },
      { text: 'Đáp án B', explanation: 'Giữ nguyên giải thích B' },
    ]);
  });
});

describe('QuestionEditorModal image upload', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  function renderEditor() {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const result = render(
      <QuestionEditorModal
        isOpen
        questionToEdit={question}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />,
    );
    return { ...result, onSubmit };
  }

  it('uploads via the accessible button and inserts Markdown at the current cursor', async () => {
    vi.mocked(uploadQuestionImage).mockResolvedValueOnce({
      id: 'media-1',
      url: '/api/v1/media/d9428888-122b-422b-9222-7bfeb029343b',
      mimeType: 'image/png',
      sizeBytes: 8,
    });
    const { onSubmit } = renderEditor();
    const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', { name: /Nội dung câu hỏi/ });
    fireEvent.change(prompt, { target: { value: 'Trước sau' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Văn bản thay thế cho ảnh' }), {
      target: { value: 'Sơ đồ [AB]' },
    });
    prompt.focus();
    prompt.setSelectionRange(6, 6);

    const file = new File(['png'], 'diagram.png', { type: 'image/png' });
    const fileInput = screen.getByLabelText('Chọn ảnh PNG, JPEG hoặc WebP để tải lên');
    const openPicker = vi.spyOn(fileInput, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Tải ảnh lên cho nội dung câu hỏi' }));
    expect(openPicker).toHaveBeenCalledOnce();
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() =>
      expect(prompt.value).toBe(
        'Trước \n\n![Sơ đồ \\[AB\\]](/api/v1/media/d9428888-122b-422b-9222-7bfeb029343b)\n\nsau',
      ),
    );
    expect(uploadQuestionImage).toHaveBeenCalledWith(file);
    expect(screen.getByRole('img', { name: 'Sơ đồ [AB]' })).toBeTruthy();
    expect(document.activeElement).toBe(prompt);
    expect(prompt.selectionStart).toBe(prompt.value.length - 3);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu câu hỏi' }));
    await waitFor(() => expect(onSubmit.mock.calls[0]?.[0].prompt).toBe(prompt.value));
  });

  it('uploads a dragged image into the editor area that received the drop', async () => {
    vi.mocked(uploadQuestionImage).mockResolvedValueOnce({
      id: 'media-2',
      url: '/api/v1/media/d9428888-122b-422b-9222-7bfeb029343b',
      mimeType: 'image/png',
      sizeBytes: 8,
    });
    const { onSubmit } = renderEditor();
    const file = new File(['png'], 'diagram.png', { type: 'image/png' });
    const explanation = screen.getByLabelText<HTMLTextAreaElement>(
      'Lời giải chi tiết / Giải thích (Tùy chọn)',
    );
    fireEvent.change(explanation, { target: { value: 'Lời giải cũ' } });
    explanation.setSelectionRange(0, 0);
    fireEvent.drop(explanation, {
      dataTransfer: { files: [file], items: [{ kind: 'file', type: 'image/png' }] },
    });

    await waitFor(() =>
      expect(explanation.value).toBe(
        'Lời giải cũ\n\n![Hình ảnh](/api/v1/media/d9428888-122b-422b-9222-7bfeb029343b)',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu câu hỏi' }));
    await waitFor(() => expect(onSubmit.mock.calls[0]?.[0].explanation).toContain('![Hình ảnh]('));
  });

  it('uploads clipboard image files and preserves existing prompt text', async () => {
    vi.mocked(uploadQuestionImage).mockResolvedValueOnce({
      id: 'media-3',
      url: '/api/v1/media/d9428888-122b-422b-9222-7bfeb029343b',
      mimeType: 'image/png',
      sizeBytes: 8,
    });
    const { onSubmit } = renderEditor();
    const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', { name: /Nội dung câu hỏi/ });
    fireEvent.change(prompt, { target: { value: 'Giữ nội dung đã nhập' } });
    prompt.setSelectionRange(prompt.value.length, prompt.value.length);
    fireEvent.select(prompt);
    const file = new File(['png'], 'pasted.png', { type: 'image/png' });
    fireEvent.paste(prompt, {
      clipboardData: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }] },
    });

    await waitFor(() => expect(prompt.value).toContain('Giữ nội dung đã nhập\n\n![Hình ảnh]('));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu câu hỏi' }));
    await waitFor(() => expect(onSubmit.mock.calls[0]?.[0].prompt).toBe(prompt.value));
  });

  it('blocks save while upload is pending and keeps typed text for retry after failure', async () => {
    let rejectUpload: ((reason: Error) => void) | undefined;
    vi.mocked(uploadQuestionImage).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectUpload = reject;
        }),
    );
    const { onSubmit } = renderEditor();
    const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', { name: /Nội dung câu hỏi/ });
    fireEvent.change(prompt, { target: { value: 'Bản nháp cần giữ' } });
    const uploadButton = screen.getByRole('button', { name: 'Tải ảnh lên cho nội dung câu hỏi' });
    fireEvent.click(uploadButton);
    const fileInput = screen.getByLabelText('Chọn ảnh PNG, JPEG hoặc WebP để tải lên');
    const file = new File(['png'], 'diagram.png', { type: 'image/png' });
    fireEvent.change(fileInput, {
      target: { files: [file] },
    });

    expect(uploadButton.hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Đang tải ảnh');
    fireEvent.drop(prompt, { dataTransfer: { files: [file] } });
    expect(uploadQuestionImage).toHaveBeenCalledOnce();
    const form = fileInput.closest('form');
    if (!form) throw new Error('Expected the upload input inside the question form');
    fireEvent.submit(form);
    expect(onSubmit).not.toHaveBeenCalled();
    rejectUpload?.(new Error('Ảnh vượt quá giới hạn 5 MiB.'));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Ảnh vượt quá giới hạn 5 MiB.',
    );
    expect(prompt.value).toBe('Bản nháp cần giữ');
    expect(uploadButton.hasAttribute('disabled')).toBe(false);
    vi.mocked(uploadQuestionImage).mockResolvedValueOnce({
      id: 'd9428888-122b-422b-9222-7bfeb029343b',
      url: '/api/v1/media/d9428888-122b-422b-9222-7bfeb029343b',
      mimeType: 'image/png',
      sizeBytes: 8,
    });
    fireEvent.click(uploadButton);
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(prompt.value).toContain('Bản nháp cần giữ\n\n![Hình ảnh]('));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
