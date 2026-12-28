import axios from 'axios';
import type { ExamExportOptions, ExamExportSource } from '@quizforge/shared-types';
import { apiClient } from './api-client';

export function examExportParams(options: ExamExportOptions): URLSearchParams {
  const { mode, variantCount, shuffleQuestions, shuffleOptions, startCode, seed } = options;
  const params = new URLSearchParams({
    mode,
    variantCount: String(variantCount),
    shuffleQuestions: String(shuffleQuestions),
    shuffleOptions: String(shuffleOptions),
  });
  if (startCode !== undefined) params.set('startCode', String(startCode));
  if (seed) params.set('seed', seed);
  return params;
}

export async function fetchExamExportSource(
  testId: string,
  mode: ExamExportOptions['mode'],
  signal: AbortSignal,
) {
  const { data } = await apiClient.get<ExamExportSource>(
    `/tests/${encodeURIComponent(testId)}/export/source`,
    { params: { mode }, signal },
  );
  return data;
}

export async function downloadExamDocx(testId: string, options: ExamExportOptions): Promise<void> {
  const { data, headers } = await apiClient.get<Blob>(
    `/tests/${encodeURIComponent(testId)}/export/docx`,
    {
      responseType: 'blob',
      params: examExportParams(options),
    },
  );
  if (data.type !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    throw new Error('Phản hồi không phải là tệp DOCX.');
  }
  const disposition = headers['content-disposition'];
  const filename =
    typeof disposition === 'string'
      ? /\bfilename="([\w.-]+\.docx)"/i.exec(disposition)?.[1]
      : undefined;
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename ?? 'de-thi.docx';
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function examExportError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    switch (error.response?.status) {
      case 400:
        return 'Tùy chọn xuất đề không hợp lệ.';
      case 401:
        return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
      case 403:
      case 404:
        return 'Đề thi không tồn tại hoặc bạn không có quyền xuất.';
    }
  }
  return 'Không thể xuất đề. Vui lòng thử lại.';
}
