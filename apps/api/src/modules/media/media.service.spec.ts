import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MEDIA_STORAGE, type MediaStorage } from './media-storage.interface';
import { MediaService } from './media.service';

describe('MediaService', () => {
  const db = { create: jest.fn(), findUnique: jest.fn() };
  const storage = {
    put: jest.fn(),
    get: jest.fn(),
    exists: jest.fn(),
    remove: jest.fn(),
  } satisfies MediaStorage;
  let service: MediaService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MediaService,
        { provide: PrismaService, useValue: { mediaAsset: db } },
        { provide: MEDIA_STORAGE, useValue: storage },
      ],
    }).compile();
    service = moduleRef.get(MediaService);
  });

  it('removes the written object if the metadata insert fails', async () => {
    const error = new Error('Insert failed');
    db.create.mockRejectedValue(error);
    const buffer = Buffer.from('89504e470d0a1a0a', 'hex');
    const originalname = '../../client.jpg';
    const ownerId = randomUUID();
    await expect(service.upload(ownerId, { buffer, originalname })).rejects.toBe(error);
    const storageKey = storage.put.mock.calls[0]?.[0];
    expect(storageKey).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(storage.put).toHaveBeenCalledWith(storageKey, buffer, 'image/png');
    expect(db.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ ownerId, storageKey, originalName: originalname }),
    });
    expect(storage.remove).toHaveBeenCalledWith(storageKey);
  });

  it('does not cache or serve missing bytes even when metadata exists', async () => {
    db.findUnique.mockResolvedValue({ storageKey: 'missing.png' });
    storage.get.mockResolvedValue(null);
    await expect(service.get(randomUUID(), { kind: 'public' })).rejects.toThrow(NotFoundException);
  });

  it('does not remove an existing object when its metadata is already registered', async () => {
    const error = new Prisma.PrismaClientKnownRequestError('Duplicate media key', {
      code: 'P2002',
      clientVersion: 'test',
    });
    db.create.mockRejectedValue(error);
    await expect(
      service.upload(randomUUID(), {
        buffer: Buffer.from('89504e470d0a1a0a', 'hex'),
        originalname: 'image.png',
      }),
    ).rejects.toBe(error);
    expect(storage.remove).not.toHaveBeenCalled();
  });
});
