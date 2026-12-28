import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { MediaMimeType } from '@quizforge/shared-types';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
export const MEDIA_UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const mediaExtensions = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
} satisfies Record<MediaMimeType, string>;

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff]);

export function validateMedia(buffer: Buffer | undefined): MediaMimeType {
  if (!buffer?.length) throw new BadRequestException('An image file is required');
  if (buffer.length > MAX_MEDIA_BYTES) throw new PayloadTooLargeException('Image exceeds 5 MiB');
  if (buffer.subarray(0, png.length).equals(png)) return 'image/png';
  if (buffer.subarray(0, jpeg.length).equals(jpeg)) return 'image/jpeg';
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  throw new BadRequestException('Only PNG, JPEG, and WebP images are supported');
}
