import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { MediaMimeType } from '@quizforge/shared-types';
import { mediaStorageDirSchema } from '../../config/env';
import type { MediaStorage } from './media-storage.interface';
import { MEDIA_UUID_V4, mediaExtensions } from './media-validation';

@Injectable()
export class LocalDiskMediaStorageService implements MediaStorage {
  private readonly root: string;

  constructor(config: ConfigService) {
    this.root = resolve(mediaStorageDirSchema.parse(config.get('MEDIA_STORAGE_DIR')));
  }

  async put(key: string, buffer: Buffer, mimeType: MediaMimeType): Promise<void> {
    const target = this.pathFor(key);
    if (extname(target) !== `.${mediaExtensions[mimeType]}`) {
      throw new Error('Media key does not match the validated MIME type');
    }
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const temporary = resolve(this.root, `.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, buffer, { flag: 'wx', mode: 0o600 });
      // Publish atomically without overwriting an existing immutable asset.
      await link(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async get(key: string): Promise<Buffer | null> {
    const target = this.pathFor(key);
    try {
      await this.checkFile(target);
      return await readFile(target);
    } catch (error) {
      if (this.isMissing(error)) return null;
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    const target = this.pathFor(key);
    try {
      await this.checkFile(target);
      return true;
    } catch (error) {
      if (this.isMissing(error)) return false;
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  private pathFor(key: string): string {
    const extension = extname(key);
    if (
      !Object.values(mediaExtensions).some((value) => extension === `.${value}`) ||
      !MEDIA_UUID_V4.test(key.slice(0, -extension.length))
    ) {
      throw new Error('Invalid media storage key');
    }
    const target = resolve(this.root, key);
    if (dirname(target) !== this.root) throw new Error('Invalid media storage path');
    return target;
  }

  private async checkFile(target: string): Promise<void> {
    if (!(await lstat(target)).isFile())
      throw new Error('Media storage entry is not a regular file');
  }

  private isMissing(error: unknown): boolean {
    return (
      typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
    );
  }
}
