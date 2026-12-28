import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { MediaUploadResponse } from '@quizforge/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { MEDIA_STORAGE, type MediaStorage } from './media-storage.interface';
import { mediaExtensions, validateMedia } from './media-validation';

export interface MediaUpload {
  buffer: Buffer;
  originalname: string;
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
  ) {}

  async upload(ownerId: string, file: MediaUpload | undefined): Promise<MediaUploadResponse> {
    if (!file) throw new BadRequestException('An image file is required');
    const mimeType = validateMedia(file.buffer);
    const id = randomUUID();
    const storageKey = `${id}.${mediaExtensions[mimeType]}`;
    const sizeBytes = file.buffer.length;
    await this.storage.put(storageKey, file.buffer, mimeType);
    try {
      await this.prisma.mediaAsset.create({
        data: { id, ownerId, storageKey, mimeType, sizeBytes, originalName: file.originalname },
      });
    } catch (error) {
      try {
        await this.storage.remove(storageKey);
      } catch (cleanupError) {
        this.logger.error(`Failed to remove unregistered media ${id}`, cleanupError);
      }
      throw error;
    }
    return { id, url: `/api/v1/media/${id}`, mimeType, sizeBytes };
  }

  async get(id: string): Promise<{ mimeType: string; buffer: Buffer }> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Image not found');
    const buffer = await this.storage.get(asset.storageKey);
    if (!buffer) throw new NotFoundException('Image not found');
    if (buffer.length !== asset.sizeBytes || !Object.hasOwn(mediaExtensions, asset.mimeType)) {
      throw new Error('Stored image does not match its media metadata');
    }
    return { mimeType: asset.mimeType, buffer };
  }
}
