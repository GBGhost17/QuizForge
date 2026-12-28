import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { MAX_MEDIA_BYTES, validateMedia } from './media-validation';

describe('media magic-byte validation', () => {
  it.each([
    ['89504e470d0a1a0a', 'image/png'],
    ['ffd8ff', 'image/jpeg'],
    ['524946462000000057454250', 'image/webp'],
  ])('recognizes %s as %s', (hex, mimeType) => {
    expect(validateMedia(Buffer.from(hex, 'hex'))).toBe(mimeType);
  });

  it.each(['<svg/>', '<html></html>', '%PDF-1.7', 'not a png', 'RIFF0000WEB', ''])(
    'rejects unsupported or incomplete signature %j',
    (input) => expect(() => validateMedia(Buffer.from(input))).toThrow(BadRequestException),
  );

  it('accepts an image at exactly 5 MiB and rejects one additional byte', () => {
    const buffer = Buffer.alloc(MAX_MEDIA_BYTES + 1);
    Buffer.from('89504e470d0a1a0a', 'hex').copy(buffer);
    expect(validateMedia(buffer.subarray(0, MAX_MEDIA_BYTES))).toBe('image/png');
    expect(() => validateMedia(buffer)).toThrow(PayloadTooLargeException);
  });
});
