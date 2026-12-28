import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AttemptsModule } from '../src/modules/attempts/attempts.module';
import { AttemptsService } from '../src/modules/attempts/attempts.service';
import { MediaModule } from '../src/modules/media/media.module';
import { ResultsModule } from '../src/modules/results/results.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Answer image attachments (PostgreSQL)', () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const mediaPath = '/api/v1/media';
  const uploadPath = `${mediaPath}/answer-attachments`;
  const previousStorageDir = process.env.MEDIA_STORAGE_DIR;
  const userIds: string[] = [];
  let storageDir: string;
  let app: INestApplication;
  let prisma: PrismaService;
  let attempts: AttemptsService;
  let teacher: string;
  let other: string;
  let student: string;
  let studentId: string;
  let testId: string;
  let versionId: string;
  let essay: string;
  let short: string;
  let choice: string;
  let foreignEssay: string;
  let firstImage: string;
  let secondImage: string;
  let foreignImage: string;
  let publicImage: string;
  let attemptNumber = 0;

  const api = () => request(app.getHttpServer());
  const attemptPath = (id: string) => `/api/v1/attempts/${id}`;
  const reference = (mediaId: string) => ({ mediaId, url: `${uploadPath}/${mediaId}` });
  const save = (id: string, answers: object[], token = student) =>
    api()
      .patch(`${attemptPath(id)}/answers`)
      .set('Authorization', token)
      .send({ answers });

  async function createAttempt() {
    return prisma.attempt.create({
      data: {
        versionId,
        userId: studentId,
        attemptNumber: ++attemptNumber,
        totalPoints: 3,
        expiresAt: new Date(Date.now() + 120_000),
      },
    });
  }

  async function upload(token: string, path = uploadPath): Promise<string> {
    const response = await api()
      .post(path)
      .set('Authorization', token)
      .attach('file', png, 'answer.png')
      .expect(201);
    return response.body.id;
  }

  beforeAll(async () => {
    storageDir = await mkdtemp(join(tmpdir(), 'quizforge-answer-images-'));
    process.env.MEDIA_STORAGE_DIR = storageDir;
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PrismaModule,
        MediaModule,
        AttemptsModule,
        ResultsModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    prisma = moduleRef.get(PrismaService);
    attempts = moduleRef.get(AttemptsService);

    async function createUser(name: string) {
      const { id } = await prisma.user.create({
        data: { name, email: `${randomUUID()}@example.test` },
      });
      userIds.push(id);
      return { id, token: `Bearer ${moduleRef.get(JwtService).sign({ sub: id })}` };
    }
    const author = await createUser('Attachment teacher');
    const stranger = await createUser('Other teacher and student');
    const participant = await createUser('Attachment student');
    teacher = author.token;
    other = stranger.token;
    student = participant.token;
    studentId = participant.id;
    const test = await prisma.test.create({
      data: { authorId: author.id, title: 'Attachment exam' },
    });
    testId = test.id;
    const version = await prisma.testVersion.create({
      data: { testId, versionNumber: 1, totalPoints: 3, title: test.title },
    });
    versionId = version.id;
    const otherTest = await prisma.test.create({
      data: { authorId: stranger.id, title: 'Other exam' },
    });
    const otherVersion = await prisma.testVersion.create({
      data: { testId: otherTest.id, versionNumber: 1, totalPoints: 1, title: otherTest.title },
    });
    async function snapshot(
      type: 'ESSAY' | 'SHORT_ANSWER' | 'SINGLE_CHOICE',
      order: number,
      version = versionId,
    ) {
      return (
        await prisma.testQuestionSnapshot.create({
          data: { versionId: version, type, order, prompt: type, options: [] },
        })
      ).id;
    }
    essay = await snapshot('ESSAY', 1);
    short = await snapshot('SHORT_ANSWER', 2);
    choice = await snapshot('SINGLE_CHOICE', 3);
    foreignEssay = await snapshot('ESSAY', 1, otherVersion.id);
    firstImage = await upload(student);
    secondImage = await upload(student);
    foreignImage = await upload(other);
    publicImage = await upload(student, mediaPath);
  });

  afterAll(async () => {
    try {
      if (userIds.length) {
        await prisma.$transaction([
          prisma.attempt.deleteMany({ where: { userId: { in: userIds } } }),
          prisma.mediaAsset.deleteMany({ where: { ownerId: { in: userIds } } }),
          prisma.user.deleteMany({ where: { id: { in: userIds } } }),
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

  it('creates, preserves, replaces and clears ordered images independently of text', async () => {
    const { id } = await createAttempt();
    await save(id, [
      { snapshotId: essay, textAnswer: 'essay', attachmentMediaIds: [secondImage, firstImage] },
      { snapshotId: short, attachmentMediaIds: [firstImage] },
    ]).expect(200);
    const detail = () => api().get(attemptPath(id)).set('Authorization', student).expect(200);
    const first = await detail();
    expect(first.body.answers[essay].attachments).toEqual([
      reference(secondImage),
      reference(firstImage),
    ]);
    expect(first.body.answers[short].attachments).toEqual([reference(firstImage)]);

    await save(id, [{ snapshotId: essay, textAnswer: 'edited' }]).expect(200);
    expect((await detail()).body.answers[essay].attachments).toHaveLength(2);
    await save(id, [{ snapshotId: essay, attachmentMediaIds: [firstImage] }]).expect(200);
    expect((await detail()).body.answers[essay]).toMatchObject({
      textAnswer: 'edited',
      attachments: [reference(firstImage)],
    });
    await save(id, [{ snapshotId: essay, attachmentMediaIds: [] }]).expect(200);
    expect((await detail()).body.answers[essay]).toMatchObject({
      textAnswer: 'edited',
      attachments: [],
    });
  });

  it('rejects invalid snapshots and unavailable media without partially saving the batch', async () => {
    const { id } = await createAttempt();
    for (const [snapshotId, attachmentMediaIds] of [
      [choice, []],
      [foreignEssay, [firstImage]],
      [essay, [randomUUID()]],
      [essay, [foreignImage]],
      [essay, [publicImage]],
      [essay, [firstImage, firstImage.toUpperCase()]],
      [essay, Array.from({ length: 6 }, () => randomUUID())],
      [essay, null],
    ] as const) {
      await save(id, [
        { snapshotId: short, textAnswer: 'do not persist' },
        { snapshotId, attachmentMediaIds },
      ]).expect(400);
    }
    await save(id, [{ snapshotId: essay, attachmentMediaIds: [firstImage] }], other).expect(403);
    expect(await prisma.answer.count({ where: { attemptId: id } })).toBe(0);
  });

  it('enforces the five-image position range in PostgreSQL', async () => {
    const { id } = await createAttempt();
    await save(id, [{ snapshotId: essay, attachmentMediaIds: [firstImage] }]).expect(200);
    const { id: answerId } = await prisma.answer.findUniqueOrThrow({
      where: { attemptId_snapshotId: { attemptId: id, snapshotId: essay } },
    });
    await expect(
      prisma.answerImageAttachment.create({
        data: { answerId, mediaId: secondImage, position: 5 },
      }),
    ).rejects.toThrow('answer_image_attachments_position_check');
  });

  it('serves private, uncached bytes only to their uploader and the owning test teacher', async () => {
    const { id } = await createAttempt();
    const imageId = await upload(student);
    const { url } = reference(imageId);
    await api().get(url).expect(401);
    await api().get(url).set('Authorization', teacher).expect(404);
    await api().get(`${mediaPath}/${imageId}`).expect(404);
    await api().get(`${uploadPath}/${publicImage}`).set('Authorization', student).expect(404);
    await save(id, [
      { snapshotId: essay, attachmentMediaIds: [imageId] },
      { snapshotId: short, attachmentMediaIds: [secondImage] },
    ]).expect(200);
    await api().get(url).set('Authorization', other).expect(404);
    await api().get(attemptPath(id)).set('Authorization', other).expect(403);
    const submission = `/api/v1/tests/${testId}/submissions/${id}`;
    await api().get(submission).set('Authorization', other).expect(403);
    for (const token of [student, teacher]) {
      const image = await api()
        .get(url)
        .set('Authorization', token)
        .expect(200)
        .expect('Cache-Control', 'private, no-store');
      expect(image.body).toEqual(png);
    }

    await api()
      .post(`${attemptPath(id)}/submit`)
      .set('Authorization', student)
      .expect(200);
    await save(id, [{ snapshotId: essay, attachmentMediaIds: [] }]).expect(400);
    const graded = await api().get(submission).set('Authorization', teacher).expect(200);
    expect(graded.body.answers).toContainEqual(
      expect.objectContaining({ snapshotId: essay, attachments: [reference(imageId)] }),
    );
    const result = () => api().get(`/api/v1/results/${id}`);
    await result().set('Authorization', student).expect(403);
    const manualAnswers = await prisma.answer.findMany({ where: { attemptId: id, score: null } });
    for (const { id: answerId } of manualAnswers) {
      await api()
        .patch(`/api/v1/answers/${answerId}/grade`)
        .set('Authorization', teacher)
        .send({ score: 1 })
        .expect(200);
    }
    await api().post(`${submission}/finalize`).set('Authorization', teacher).expect(200);
    await result().set('Authorization', other).expect(403);
    const released = await result().set('Authorization', student).expect(200);
    expect(released.body.questions).toContainEqual(
      expect.objectContaining({ snapshotId: essay, attachments: [reference(imageId)] }),
    );
  });

  it('rejects a racing attachment replacement at expiration and preserves the submitted image', async () => {
    const { id } = await createAttempt();
    await save(id, [{ snapshotId: essay, attachmentMediaIds: [firstImage] }]).expect(200);
    await prisma.attempt.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() - 31_000) },
    });
    await Promise.all([
      save(id, [{ snapshotId: essay, attachmentMediaIds: [secondImage] }]).expect(400),
      expect(attempts.processExpiredAttempts()).resolves.toBeGreaterThanOrEqual(1),
    ]);
    const detail = await api().get(attemptPath(id)).set('Authorization', student).expect(200);
    expect(detail.body.status).toBe('PENDING_REVIEW');
    expect(detail.body.answers[essay].attachments).toEqual([reference(firstImage)]);
  });
});
