import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaModule } from '../src/prisma/prisma.module';
import { TestsModule } from '../src/modules/tests/tests.module';
import { TestsService } from '../src/modules/tests/tests.service';
import { AttemptsModule } from '../src/modules/attempts/attempts.module';
import { AttemptsService } from '../src/modules/attempts/attempts.service';

describe('Submissions & History Integration Tests (Stage S10)', () => {
  let prisma: PrismaService;
  let testsService: TestsService;
  let attemptsService: AttemptsService;
  let moduleRef: TestingModule;

  const teacherEmail = 'teacher.s10@quizforge.local';
  const otherTeacherEmail = 'other.teacher.s10@quizforge.local';
  const studentEmail = 'student.s10@quizforge.local';
  const otherStudentEmail = 'other.student.s10@quizforge.local';

  let teacherId: string;
  let otherTeacherId: string;
  let studentId: string;
  let otherStudentId: string;
  let testId: string;
  let versionId: string;
  let releasedAttemptId: string;
  let finalizedAttemptId: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PrismaModule,
        TestsModule,
        AttemptsModule,
      ],
    }).compile();

    prisma = moduleRef.get<PrismaService>(PrismaService);
    testsService = moduleRef.get<TestsService>(TestsService);
    attemptsService = moduleRef.get<AttemptsService>(AttemptsService);

    // Clean up any leftover data from previous runs (cascade deletes via FKs).
    await prisma.user.deleteMany({
      where: {
        email: { in: [teacherEmail, otherTeacherEmail, studentEmail, otherStudentEmail] },
      },
    });

    const teacher = await prisma.user.create({
      data: { email: teacherEmail, name: 'S10 Teacher', role: 'USER' },
    });
    const otherTeacher = await prisma.user.create({
      data: { email: otherTeacherEmail, name: 'Other S10 Teacher', role: 'USER' },
    });
    const student = await prisma.user.create({
      data: { email: studentEmail, name: 'S10 Student', role: 'USER' },
    });
    const otherStudent = await prisma.user.create({
      data: { email: otherStudentEmail, name: 'Other S10 Student', role: 'USER' },
    });
    teacherId = teacher.id;
    otherTeacherId = otherTeacher.id;
    studentId = student.id;
    otherStudentId = otherStudent.id;

    const test = await prisma.test.create({
      data: {
        authorId: teacherId,
        title: 'Đề thi tích hợp S10',
        status: 'PUBLISHED',
        versions: {
          create: {
            versionNumber: 1,
            title: 'Đề thi tích hợp S10 v1',
            totalPoints: 10,
            isPublished: true,
          },
        },
      },
      include: { versions: true },
    });
    testId = test.id;
    const firstVersion = test.versions[0];
    if (!firstVersion) {
      throw new Error('Test precondition failed: no version created');
    }
    versionId = firstVersion.id;

    const releasedAttempt = await prisma.attempt.create({
      data: {
        versionId,
        userId: studentId,
        attemptNumber: 1,
        status: 'RELEASED',
        score: 9,
        totalPoints: 10,
      },
    });
    const finalizedAttempt = await prisma.attempt.create({
      data: {
        versionId,
        userId: otherStudentId,
        attemptNumber: 1,
        status: 'FINALIZED',
        score: 7,
        totalPoints: 10,
      },
    });
    releasedAttemptId = releasedAttempt.id;
    finalizedAttemptId = finalizedAttempt.id;
  });

  afterAll(async () => {
    if (teacherId || otherTeacherId || studentId || otherStudentId) {
      await prisma.user.deleteMany({
        where: {
          id: { in: [teacherId, otherTeacherId, studentId, otherStudentId].filter(Boolean) },
        },
      });
    }
    await prisma.$disconnect();
    await moduleRef.close();
  });

  describe('GET /tests/:id/attempts (teacher submissions)', () => {
    it('lets the owner list submissions with release-gated scores', async () => {
      const submissions = await testsService.getSubmissions(teacherId, testId);

      expect(submissions).toHaveLength(2);

      const released = submissions.find((s) => s.id === releasedAttemptId);
      const finalized = submissions.find((s) => s.id === finalizedAttemptId);

      expect(released?.score).toBe(9);
      expect(finalized?.score).toBeNull();
      expect(released?.participantName).toBe('S10 Student');
      expect(finalized?.participantName).toBe('Other S10 Student');
    });

    it('never exposes answers, rubric or explanation fields', async () => {
      const submissions = await testsService.getSubmissions(teacherId, testId);

      for (const submission of submissions) {
        expect(submission).not.toHaveProperty('answers');
        expect(submission).not.toHaveProperty('rubric');
        expect(submission).not.toHaveProperty('explanation');
        expect(Object.keys(submission).sort()).toEqual(
          [
            'attemptNumber',
            'id',
            'participantName',
            'score',
            'startedAt',
            'status',
            'submittedAt',
            'totalPoints',
            'userId',
            'versionId',
          ].sort(),
        );
      }
    });

    it('rejects a non-owner teacher before querying submissions', async () => {
      await expect(testsService.getSubmissions(otherTeacherId, testId)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('throws NotFoundException for a missing test', async () => {
      await expect(
        testsService.getSubmissions(teacherId, '00000000-0000-0000-0000-000000000000'),
      ).rejects.toThrow(NotFoundException);
    });

    it('only returns attempts belonging to the requested test', async () => {
      const otherTest = await prisma.test.create({
        data: {
          authorId: teacherId,
          title: 'Đề thi khác S10',
          versions: {
            create: { versionNumber: 1, title: 'Đề thi khác S10 v1', totalPoints: 5 },
          },
        },
        include: { versions: true },
      });

      try {
        const submissions = await testsService.getSubmissions(teacherId, otherTest.id);
        expect(submissions).toHaveLength(0);
      } finally {
        await prisma.test.delete({ where: { id: otherTest.id } });
      }
    });
  });

  describe('Student history IDOR & release policy', () => {
    it('returns only the student own attempts with gated scores', async () => {
      const history = await attemptsService.getUserAttempts(studentId);

      expect(history.map((a) => a.id)).toContain(releasedAttemptId);
      expect(history.map((a) => a.id)).not.toContain(finalizedAttemptId);

      const own = history.find((a) => a.id === releasedAttemptId);
      expect(own?.score).toBe(9);
    });

    it('hides the score of an unreleased attempt in history', async () => {
      const history = await attemptsService.getUserAttempts(otherStudentId);
      const unreleased = history.find((a) => a.id === finalizedAttemptId);

      expect(unreleased?.status).toBe('FINALIZED');
      expect(unreleased?.score).toBeNull();
    });

    it('blocks cross-user access to another student attempt detail', async () => {
      await expect(
        attemptsService.getAttemptDetail(otherStudentId, releasedAttemptId),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
