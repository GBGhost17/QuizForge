import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './api-client';
import { MAX_MEDIA_BYTES, MediaUploadError, uploadQuestionImage } from './media-api';

vi.mock('./api-client', () => ({ apiClient: { post: vi.fn() } }));

describe('uploadQuestionImage', () => {
  afterEach(() => vi.clearAllMocks());

  it('sends a file as multipart FormData without setting a JSON content type', async () => {
    const post = vi.mocked(apiClient.post);
    post.mockResolvedValueOnce({ data: { id: 'media-id', url: '/api/v1/media/media-id' } });
    const file = new File(['image'], 'diagram.png', { type: 'image/png' });
    await uploadQuestionImage(file);

    expect(post).toHaveBeenCalledWith('/media', expect.any(FormData));
    const body = post.mock.calls[0]?.[1] as FormData;
    expect(body.get('file')).toBe(file);
    expect(post.mock.calls[0]?.[2]?.headers?.['Content-Type']).toBeUndefined();
  });

  it.each([
    [new File(['x'], 'large.png', { type: 'image/png' }), MAX_MEDIA_BYTES + 1],
    [new File(['x'], 'notes.txt', { type: 'text/plain' }), 1],
  ])('rejects unsupported or oversized files before making a request', async (file) => {
    if (file.name === 'large.png') {
      Object.defineProperty(file, 'size', { value: MAX_MEDIA_BYTES + 1 });
    }
    await expect(uploadQuestionImage(file)).rejects.toBeInstanceOf(MediaUploadError);
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'Tệp không phải ảnh PNG, JPEG hoặc WebP hợp lệ.'],
    [401, 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi thử lần nữa.'],
    [413, 'Ảnh vượt quá giới hạn 5 MiB.'],
    [429, 'Bạn tải ảnh quá nhanh. Vui lòng đợi một chút rồi thử lại.'],
  ])('surfaces a useful message for HTTP %i', async (status, message) => {
    vi.mocked(apiClient.post).mockRejectedValueOnce({
      isAxiosError: true,
      response: { status, data: {}, statusText: 'error', headers: {}, config: {} },
    });

    await expect(
      uploadQuestionImage(new File(['x'], 'image.png', { type: 'image/png' })),
    ).rejects.toMatchObject({ status, message });
  });

  it('surfaces network failures clearly', async () => {
    vi.mocked(apiClient.post).mockRejectedValueOnce(new axios.AxiosError('network'));
    await expect(
      uploadQuestionImage(new File(['x'], 'image.png', { type: 'image/png' })),
    ).rejects.toThrow('Không thể kết nối');
  });
});
