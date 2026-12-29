import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MediaUploadResponse } from '@quizforge/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { MEDIA_STORAGE, type MediaStorage } from './media-storage.interface';
import { mediaExtensions, validateMedia } from './media-validation';

export interface MediaUpload {
  buffer: Buffer;
  originalname: string;
}

export const answerImageUrl = (id: string) => `/api/v1/media/answer-attachments/${id}`;

export type MediaAccess = { kind: 'public' } | { kind: 'answer'; viewerId: string };

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
  ) {}

  async upload(
    ownerId: string,
    file: MediaUpload | undefined,
    isAnswerImage = false,
  ): Promise<MediaUploadResponse> {
    if (!file) throw new BadRequestException('An image file is required');
    const mimeType = validateMedia(file.buffer);
    const id = randomUUID();
    const storageKey = `${id}.${mediaExtensions[mimeType]}`;
    const sizeBytes = file.buffer.length;
    await this.storage.put(storageKey, file.buffer, mimeType);
    try {
      await this.prisma.mediaAsset.create({
        data: {
          id,
          ownerId,
          storageKey,
          mimeType,
          sizeBytes,
          originalName: file.originalname,
          isAnswerImage,
        },
      });
    } catch (error) {
      // An idempotent storage write may have reused an object that is already registered.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw error;
      }
      try {
        await this.storage.remove(storageKey);
      } catch (cleanupError) {
        this.logger.error(`Failed to remove unregistered media ${id}`, cleanupError);
      }
      throw error;
    }
    return {
      id,
      url: isAnswerImage ? answerImageUrl(id) : `/api/v1/media/${id}`,
      mimeType,
      sizeBytes,
    };
  }

  async get(id: string, access: MediaAccess): Promise<{ mimeType: string; buffer: Buffer }> {
    if (access.kind === 'answer' && !access.viewerId)
      throw new NotFoundException('Image not found');
    const asset = await this.prisma.mediaAsset.findUnique({
      where:
        access.kind === 'public'
          ? { id, isAnswerImage: false }
          : {
              id,
              isAnswerImage: true,
              OR: [
                { ownerId: access.viewerId },
                {
                  answerAttachments: {
                    some: {
                      answer: { attempt: { version: { test: { authorId: access.viewerId } } } },
                    },
                  },
                },
              ],
            },
    });
    if (!asset) throw new NotFoundException('Image not found');
    const buffer = await this.storage.get(asset.storageKey);
    if (!buffer) throw new NotFoundException('Image not found');
    if (buffer.length !== asset.sizeBytes || !Object.hasOwn(mediaExtensions, asset.mimeType)) {
      throw new Error('Stored image does not match its media metadata');
    }
    return { mimeType: asset.mimeType, buffer };
  }
}
