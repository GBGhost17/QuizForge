export type MediaMimeType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface MediaUploadResponse {
  id: string;
  url: string;
  mimeType: MediaMimeType;
  sizeBytes: number;
}
