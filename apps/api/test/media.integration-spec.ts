import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { MAX_MEDIA_BYTES, MEDIA_UUID_V4 } from '../src/modules/media/media-validation';
import { MediaModule } from '../src/modules/media/media.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Media API integration', () => {
  const path = '/api/v1/media';
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDfsAAAAASUVORK5CYII=',
    'base64',
  );
  const previousStorageDir = process.env.MEDIA_STORAGE_DIR;
  let storageDir: string;
  let app: INestApplication;
  let prisma: PrismaService;
  let ownerId: string;
  let bearerToken: string;

  beforeAll(async () => {
    storageDir = await mkdtemp(join(tmpdir(), 'quizforge-media-integration-'));
    process.env.MEDIA_STORAGE_DIR = storageDir;
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, MediaModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = moduleRef.get(PrismaService);
    const owner = await prisma.user.create({
      data: { email: `media-${randomUUID()}@example.test`, name: 'Media integration user' },
    });
    ownerId = owner.id;
    bearerToken = `Bearer ${moduleRef.get(JwtService).sign({ sub: ownerId })}`;
  });

  afterAll(async () => {
    try {
      if (ownerId) {
        await prisma.$transaction([
          prisma.mediaAsset.deleteMany({ where: { ownerId } }),
          prisma.user.delete({ where: { id: ownerId } }),
        ]);
      }
    } finally {
      try {
        await app?.close();
      } finally {
        if (previousStorageDir === undefined) delete process.env.MEDIA_STORAGE_DIR;
        else process.env.MEDIA_STORAGE_DIR = previousStorageDir;
        if (storageDir) await rm(storageDir, { recursive: true, force: true });
      }
    }
  });

  it('requires a JWT for upload and exposes neither list nor delete', async () => {
    const api = request(app.getHttpServer());
    await api.post(path).attach('file', png, 'pixel.png').expect(401);
    await api.get(path).expect(404);
    await api.delete(`${path}/${randomUUID()}`).set('Authorization', bearerToken).expect(404);
  });

  it('rejects spoofed files and enforces the multipart size limit', async () => {
    const api = request(app.getHttpServer());
    await api
      .post(path)
      .set('Authorization', bearerToken)
      .attach('file', Buffer.from('<svg/>'), { filename: 'fake.png', contentType: 'image/png' })
      .expect(400);
    await api
      .post(path)
      .set('Authorization', bearerToken)
      .attach('file', Buffer.alloc(MAX_MEDIA_BYTES + 1), 'large.png')
      .expect(413);
  });

  it('stores verified metadata in PostgreSQL and serves the same bytes publicly', async () => {
    const api = request(app.getHttpServer());
    const upload = await api
      .post(path)
      .set('Authorization', bearerToken)
      .attach('file', png, 'pixel.jpg')
      .expect(201);
    const { id, url } = upload.body;
    expect(upload.body).toEqual({
      id: expect.stringMatching(MEDIA_UUID_V4),
      url: `${path}/${id}`,
      mimeType: 'image/png',
      sizeBytes: png.length,
    });
    await expect(prisma.mediaAsset.findUniqueOrThrow({ where: { id } })).resolves.toMatchObject({
      ownerId,
      storageKey: `${id}.png`,
      originalName: 'pixel.jpg',
      mimeType: 'image/png',
      sizeBytes: png.length,
    });
    expect(await readdir(storageDir)).toEqual([`${id}.png`]);
    const image = await api
      .get(url)
      .expect(200)
      .expect('Content-Type', 'image/png')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect('Cache-Control', 'public, max-age=31536000, immutable')
      .expect('Content-Length', String(png.length));
    expect(image.body).toEqual(png);
  });

  it('rejects non-v4 IDs and does not mark missing assets immutable', async () => {
    const api = request(app.getHttpServer());
    await api.get(`${path}/00000000-0000-1000-8000-000000000000`).expect(400);
    const missing = await api.get(`${path}/${randomUUID()}`).expect(404);
    expect(missing.headers['cache-control']).toBeUndefined();
  });

  it('accepts a multipart file at exactly 5 MiB', async () => {
    const buffer = Buffer.alloc(MAX_MEDIA_BYTES);
    png.copy(buffer);
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', bearerToken)
      .attach('file', buffer, 'exact.png')
      .expect(201)
      .expect(({ body }) => expect(body.sizeBytes).toBe(MAX_MEDIA_BYTES));
  });
});
