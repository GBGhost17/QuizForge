import axios from 'axios';
import type { MediaMimeType, MediaUploadResponse } from '@quizforge/shared-types';
import { apiClient } from './api-client';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;

export class MediaUploadError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'MediaUploadError';
  }
}

function isMediaMimeType(type: string): type is MediaMimeType {
  return type === 'image/png' || type === 'image/jpeg' || type === 'image/webp';
}

const answerImagePath = '/media/answer-attachments';

export function uploadQuestionImage(file: File) {
  return uploadImage('/media', file);
}

export function uploadAnswerImage(file: File, signal: AbortSignal) {
  return uploadImage(answerImagePath, file, signal);
}

export async function fetchAnswerImage(mediaId: string, signal: AbortSignal) {
  const { data } = await apiClient.get<Blob>(`${answerImagePath}/${encodeURIComponent(mediaId)}`, {
    responseType: 'blob',
    signal,
  });
  return data;
}

async function uploadImage(
  path: string,
  file: File,
  signal?: AbortSignal,
): Promise<MediaUploadResponse> {
  if (file.size > MAX_MEDIA_BYTES) {
    throw new MediaUploadError('Ảnh vượt quá giới hạn 5 MiB.');
  }
  if (!isMediaMimeType(file.type)) {
    throw new MediaUploadError('Chỉ hỗ trợ ảnh PNG, JPEG hoặc WebP.');
  }

  const formData = new FormData();
  formData.append('file', file);
  try {
    const response = signal
      ? await apiClient.post<MediaUploadResponse>(path, formData, { signal })
      : await apiClient.post<MediaUploadResponse>(path, formData);
    return response.data;
  } catch (error) {
    if (!axios.isAxiosError(error)) {
      throw new MediaUploadError('Không thể kết nối. Hãy kiểm tra mạng và thử lại.');
    }
    const status = error.response?.status;
    const message =
      status === 400
        ? 'Tệp không phải ảnh PNG, JPEG hoặc WebP hợp lệ.'
        : status === 401
          ? 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi thử lần nữa.'
          : status === 413
            ? 'Ảnh vượt quá giới hạn 5 MiB.'
            : status === 429
              ? 'Bạn tải ảnh quá nhanh. Vui lòng đợi một chút rồi thử lại.'
              : !status
                ? 'Không thể kết nối. Hãy kiểm tra mạng và thử lại.'
                : 'Tải ảnh thất bại. Hãy kiểm tra mạng và thử lại.';
    throw new MediaUploadError(message, status);
  }
}
