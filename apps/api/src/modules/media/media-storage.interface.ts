import type { MediaMimeType } from '@quizforge/shared-types';

export const MEDIA_STORAGE = Symbol('MEDIA_STORAGE');

export interface MediaStorage {
  put(key: string, buffer: Buffer, mimeType: MediaMimeType): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  exists(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
}
