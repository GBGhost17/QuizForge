import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Prisma, type ResultReleaseMode } from '@prisma/client';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { GradingModule } from '../src/modules/grading/grading.module';
import { GradingService } from '../src/modules/grading/grading.service';
import { AttemptsModule } from '../src/modules/attempts/attempts.module';
import { AttemptsService } from '../src/modules/attempts/attempts.service';
import { TestsModule } from '../src/modules/tests/tests.module';
import { TestsService } from '../src/modules/tests/tests.service';

/**
 * End-to-end grade/release flows against a real PostgreSQL database (Stage S09).
 * Covers submit -> auto-grade -> finalize -> release -> student result, manual
 * grading with audit trail, all three release modes, and answer-key protection.
 */
describe('Grading & Result Release Integration Tests (Stage S09)', () => {
  let prisma: PrismaService;
  let grading: GradingService;
  let attempts: AttemptsService;
  let tests: TestsService;
  let moduleRef: TestingModule;

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const teacherEmail = `s09-teacher-${runId}@quizforge.local`;
  const studentEmail = `s09-student-${runId}@quizforge.local`;
  const otherEmail = `s09-other-student-${runId}@quizforge.local`;

  let teacherId: string;
  let studentId: string;
  let otherId: string;

  interface TestFixture {
    testId: string;
    joinCode: string;
    snapshotId: string;
    correctOptionId?: string;
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PrismaModule,
        GradingModule,
        AttemptsModule,
        TestsModule,
      ],
    }).compile();

    prisma = moduleRef.get<PrismaService>(PrismaService);
    grading = moduleRef.get<GradingService>(GradingService);
    attempts = moduleRef.get<AttemptsService>(AttemptsService);
    tests = moduleRef.get<TestsService>(TestsService);

    const teacher = await prisma.user.create({
      data: { email: teacherEmail, name: 'S09 Teacher' },
    });
    const student = await prisma.user.create({
      data: { email: studentEmail, name: 'S09 Student' },
    });
    const other = await prisma.user.create({
      data: { email: otherEmail, name: 'S09 Other Student' },
    });
    teacherId = teacher.id;
    studentId = student.id;
    otherId = other.id;
  });

  afterAll(async () => {
    if (teacherId && studentId && otherId) {
      // Cascades remove banks, questions, tests, attempts, answers, grades and audits.
      await prisma.user.deleteMany({ where: { id: { in: [teacherId, studentId, otherId] } } });
    }
    await prisma.$disconnect();
    await moduleRef.close();
  });

  const createPublishedTest = async (options: {
    releaseMode: ResultReleaseMode;
    type?: 'SINGLE_CHOICE' | 'ESSAY' | 'SHORT_ANSWER';
    points?: number;
    passScore?: number;
    timeLimitMinutes?: number;
  }): Promise<TestFixture> => {
    const type = options.type ?? 'SINGLE_CHOICE';
    const bank = await prisma.questionBank.create({
      data: { ownerId: teacherId, title: `S09 Bank ${runId}` },
    });
    const rubric =
      type === 'ESSAY'
        ? ({ criteria: [{ name: 'Noi dung', maxScore: 10 }] } as Prisma.InputJsonValue)
        : type === 'SHORT_ANSWER'
          ? { acceptedAnswers: ['4'] }
          : undefined;
    const question = await prisma.question.create({
      data: {
        bankId: bank.id,
        type,
        prompt: type === 'ESSAY' ? 'Phan tich bai' : '2 + 2 = ?',
        rubric,
        options: {
          create:
            type === 'SINGLE_CHOICE'
              ? [
                  { text: '3', isCorrect: false, order: 0 },
                  { text: '4', isCorrect: true, order: 1 },
                ]
              : [],
        },
      },
      include: { options: true },
    });

    const test = await tests.create(teacherId, {
      title: `S09 Test ${runId}`,
      releaseMode: options.releaseMode,
      passScore: options.passScore,
      timeLimitMinutes: options.timeLimitMinutes,
    });
    await tests.addQuestion(teacherId, test.id, {
      questionId: question.id,
      points: options.points ?? 10,
    });
    await tests.publish(teacherId, test.id);

    const version = await prisma.testVersion.findFirstOrThrow({
      where: { testId: test.id },
      orderBy: { versionNumber: 'desc' },
    });
    const session = await prisma.testSession.findFirstOrThrow({ where: { versionId: version.id } });
    const snapshot = await prisma.testQuestionSnapshot.findFirstOrThrow({
      where: { versionId: version.id },
    });

    if (!session.joinCode) {
      throw new Error('Published session is missing a join code');
    }

    return {
      testId: test.id,
      joinCode: session.joinCode,
      snapshotId: snapshot.id,
      correctOptionId: question.options.find((option) => option.isCorrect)?.id,
    };
  };

  const startAndSubmit = async (
    userId: string,
    joinCode: string,
    correctOptionId?: string,
    textAnswer?: string,
  ): Promise<{ id: string; status: string }> => {
    const detail = await attempts.startOrResumeAttempt(userId, joinCode);
    const firstQuestion = detail.questions[0];
    if (!firstQuestion) {
      throw new Error('Attempt has no questions');
    }
    const snapshotId = firstQuestion.snapshotId;
    await attempts.saveAnswers(userId, detail.id, {
      answers: [
        {
          snapshotId,
          selectedOptionIds: correctOptionId ? [correctOptionId] : undefined,
          textAnswer,
        },
      ],
    });
    return attempts.submitAttempt(userId, detail.id);
  };

  it('only admits participants during the configured availability window', async () => {
    const fixture = await createPublishedTest({ releaseMode: 'MANUAL' });
    const now = new Date();
    const startsAt = new Date(now.getTime() + 60_000);
    const endsAt = new Date(now.getTime() + 120_000);
    await prisma.testSession.update({
      where: { joinCode: fixture.joinCode },
      data: { startsAt, endsAt },
    });

    await expect(attempts.getJoinSessionPreview(studentId, fixture.joinCode)).rejects.toThrow(
      'Phòng thi chưa đến giờ mở',
    );
    await expect(attempts.startOrResumeAttempt(studentId, fixture.joinCode)).rejects.toThrow(
      'Phòng thi chưa đến giờ mở',
    );

    await prisma.testSession.update({
      where: { joinCode: fixture.joinCode },
      data: { startsAt: now },
    });
    await expect(
      attempts.getJoinSessionPreview(studentId, fixture.joinCode),
    ).resolves.toMatchObject({ canAttempt: true });
    const attempt = await attempts.startOrResumeAttempt(studentId, fixture.joinCode);
    expect(attempt.status).toBe('IN_PROGRESS');

    await prisma.testSession.update({
      where: { joinCode: fixture.joinCode },
      data: { endsAt: now },
    });
    await expect(attempts.getJoinSessionPreview(studentId, fixture.joinCode)).rejects.toThrow(
      'Phòng thi đã hết giờ tham gia',
    );
    await expect(attempts.startOrResumeAttempt(studentId, fixture.joinCode)).rejects.toThrow(
      'Phòng thi đã hết giờ tham gia',
    );
    await expect(attempts.startOrResumeAttempt(otherId, fixture.joinCode)).rejects.toThrow(
      'Phòng thi đã hết giờ tham gia',
    );
  });

  it('does not create an attempt when the teacher closes after the initial session lookup', async () => {
    const fixture = await createPublishedTest({ releaseMode: 'MANUAL' });
    const findSession = prisma.testSession.findFirst.bind(prisma.testSession);
    const lookup = jest.spyOn(prisma.testSession, 'findFirst').mockImplementationOnce((args) => {
      const query = findSession(args);
      const then = query.then.bind(query);
      jest.spyOn(query, 'then').mockImplementation((resolve, reject) =>
        then(async (session) => {
          await tests.close(teacherId, fixture.testId);
          return session;
        }).then(resolve, reject),
      );
      return query;
    });
    try {
      await expect(attempts.startOrResumeAttempt(studentId, fixture.joinCode)).rejects.toThrow(
        BadRequestException,
      );
    } finally {
      lookup.mockRestore();
    }
    const session = await prisma.testSession.findUniqueOrThrow({
      where: { joinCode: fixture.joinCode },
    });
    expect(session.status).toBe('ENDED');
    expect(await prisma.attempt.count({ where: { sessionId: session.id } })).toBe(0);
  });

  it('accepts a manual submit in grace but leaves a late attempt to the worker', async () => {
    const fixture = await createPublishedTest({ releaseMode: 'MANUAL', timeLimitMinutes: 1 });
    const inGrace = await attempts.startOrResumeAttempt(studentId, fixture.joinCode);
    const tooLate = await attempts.startOrResumeAttempt(otherId, fixture.joinCode);
    const now = new Date();
    const lateDeadline = new Date(now.getTime() - 30_000);
    await prisma.attempt.update({
      where: { id: inGrace.id },
      data: { expiresAt: new Date(now.getTime() - 15_000) },
    });
    await prisma.attempt.update({ where: { id: tooLate.id }, data: { expiresAt: lateDeadline } });

    await expect(attempts.submitAttempt(studentId, inGrace.id)).resolves.toMatchObject({
      status: 'FINALIZED',
    });
    await expect(attempts.submitAttempt(otherId, tooLate.id)).rejects.toThrow(
      'Đã hết thời gian nộp bài thi',
    );
    expect(await prisma.attempt.findUniqueOrThrow({ where: { id: tooLate.id } })).toMatchObject({
      status: 'IN_PROGRESS',
      submittedAt: null,
    });
    await attempts.processExpiredAttempts(now);
    expect(await prisma.attempt.findUniqueOrThrow({ where: { id: tooLate.id } })).toMatchObject({
      status: 'FINALIZED',
      submittedAt: lateDeadline,
    });
  });

  it('auto-grades, finalizes and releases in ON_FINALIZATION mode without leaking the answer key early', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'ON_FINALIZATION',
      points: 10,
      passScore: 6,
    });

    const submission = await startAndSubmit(studentId, fixture.joinCode, fixture.correctOptionId);
    expect(submission.status).toBe('RELEASED');

    const stored = await prisma.attempt.findUniqueOrThrow({ where: { id: submission.id } });
    expect(stored.score).toBe(10);
    expect(stored.gradedAt).toBeTruthy();
    expect(stored.finalizedAt).toBeTruthy();
    expect(stored.releasedAt).toBeTruthy();

    const inProgressView = await attempts.getAttemptDetail(studentId, submission.id);
    expect(JSON.stringify(inProgressView.questions)).not.toContain('isCorrect');
    expect(JSON.stringify(inProgressView.questions)).not.toContain('rubric');

    await expect(grading.getResultDetail(otherId, submission.id)).rejects.toThrow(
      ForbiddenException,
    );
    const result = await grading.getResultDetail(studentId, submission.id);
    expect(result.score).toBe(10);
    expect(result.passed).toBe(true);
    expect(result.questions[0]?.options.some((option) => option.isCorrect)).toBe(true);
  });

  it('waits for a manual grade even when a short answer matches the reference exactly', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'ON_FINALIZATION',
      type: 'SHORT_ANSWER',
    });
    const submission = await startAndSubmit(studentId, fixture.joinCode, undefined, '4');
    expect(submission.status).toBe('PENDING_REVIEW');
    const answer = await prisma.answer.findFirstOrThrow({
      where: { attemptId: submission.id },
      include: { grade: true },
    });
    expect(answer).toMatchObject({
      textAnswer: '4',
      score: null,
      isAutoGraded: false,
      grade: null,
    });
    await expect(grading.finalizeAttempt(teacherId, fixture.testId, submission.id)).rejects.toThrow(
      BadRequestException,
    );

    await grading.gradeAnswer(teacherId, answer.id, { score: 9 });
    await expect(
      grading.finalizeAttempt(teacherId, fixture.testId, submission.id),
    ).resolves.toMatchObject({
      status: 'RELEASED',
    });
    expect((await grading.getResultDetail(studentId, submission.id)).score).toBe(9);
  });

  it('manually grades an essay with audit trail, reopens a finalized score edit, then releases in MANUAL mode', async () => {
    const fixture = await createPublishedTest({ releaseMode: 'MANUAL', type: 'ESSAY' });

    const submission = await startAndSubmit(studentId, fixture.joinCode, undefined, 'Bai tu luan');
    expect(submission.status).toBe('PENDING_REVIEW');
    await expect(grading.getResultDetail(studentId, submission.id)).rejects.toThrow(
      ForbiddenException,
    );

    const answers = await prisma.answer.findMany({ where: { attemptId: submission.id } });
    const firstAnswer = answers[0];
    if (!firstAnswer) {
      throw new Error('Submitted attempt has no answer');
    }
    const answerId = firstAnswer.id;

    // First grade needs no reason; any later edit (score or feedback) does.
    await grading.gradeAnswer(teacherId, answerId, { score: 8, feedback: 'Dat yeu cau' });
    await expect(grading.gradeAnswer(teacherId, answerId, { score: 9 })).rejects.toThrow(
      BadRequestException,
    );
    await grading.gradeAnswer(teacherId, answerId, {
      score: 9,
      reason: 'Danh gia lai y 2',
    });

    const audits = await prisma.gradingAudit.findMany({
      where: { answerId },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits.length).toBeGreaterThanOrEqual(2);
    expect(audits[audits.length - 1]?.newScore).toBe(9);
    expect(audits[audits.length - 1]?.newFeedback).toBe('Dat yeu cau');
    expect(audits[audits.length - 1]?.reason).toBe('Danh gia lai y 2');

    const finalized = await grading.finalizeAttempt(teacherId, fixture.testId, submission.id);
    expect(finalized.status).toBe('FINALIZED');
    expect(finalized.releasedImmediately).toBe(false);
    let stored = await prisma.attempt.findUniqueOrThrow({ where: { id: submission.id } });
    expect(stored.finalizedAt).toBeTruthy();
    expect(stored.releasedAt).toBeNull();
    await expect(grading.getResultDetail(studentId, submission.id)).rejects.toThrow(
      ForbiddenException,
    );

    // Editing a finalized score must reopen the attempt and clear finalizedAt.
    await grading.gradeAnswer(teacherId, answerId, {
      score: 10,
      reason: 'Rà soát cuối trước công bố',
    });
    stored = await prisma.attempt.findUniqueOrThrow({ where: { id: submission.id } });
    expect(stored.status).toBe('PENDING_REVIEW');
    expect(stored.finalizedAt).toBeNull();
    expect(stored.releasedAt).toBeNull();
    expect(stored.score).toBe(10);
    const auditsAfterReopen = await prisma.gradingAudit.findMany({ where: { answerId } });
    expect(auditsAfterReopen.length).toBeGreaterThanOrEqual(3);
    expect(auditsAfterReopen[auditsAfterReopen.length - 1]?.reason).toBe(
      'Rà soát cuối trước công bố',
    );
    await expect(
      grading.releaseResults(teacherId, fixture.testId, { attemptIds: [submission.id] }),
    ).resolves.toMatchObject({ releasedCount: 0 });

    await grading.finalizeAttempt(teacherId, fixture.testId, submission.id);
    await expect(
      grading.releaseResults(teacherId, fixture.testId, { attemptIds: [submission.id] }),
    ).resolves.toMatchObject({ releasedCount: 1 });

    const result = await grading.getResultDetail(studentId, submission.id);
    expect(result.score).toBe(10);
    expect(result.status).toBe('RELEASED');
    expect(result.questions[0]?.feedback).toBe('Dat yeu cau');
    await expect(grading.getResultDetail(otherId, submission.id)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('leaves a finalized attempt and its timestamps untouched on a no-op grade', async () => {
    const fixture = await createPublishedTest({ releaseMode: 'MANUAL', type: 'ESSAY' });
    const submission = await startAndSubmit(studentId, fixture.joinCode, undefined, 'Bai tu luan');
    const answer = await prisma.answer.findFirstOrThrow({ where: { attemptId: submission.id } });

    await grading.gradeAnswer(teacherId, answer.id, { score: 8, feedback: 'Dat' });
    await grading.finalizeAttempt(teacherId, fixture.testId, submission.id);

    const before = await prisma.attempt.findUniqueOrThrow({ where: { id: submission.id } });
    const auditsBefore = await prisma.gradingAudit.count({ where: { answerId: answer.id } });

    const result = await grading.gradeAnswer(teacherId, answer.id, { score: 8, feedback: 'Dat' });
    expect(result).toEqual({ success: true, score: 8 });

    const after = await prisma.attempt.findUniqueOrThrow({ where: { id: submission.id } });
    expect(after.status).toBe('FINALIZED');
    expect(after.score).toBe(before.score);
    expect(after.finalizedAt).toEqual(before.finalizedAt);
    expect(after.gradedAt).toEqual(before.gradedAt);
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(await prisma.gradingAudit.count({ where: { answerId: answer.id } })).toBe(auditsBefore);
    const storedAnswer = await prisma.answer.findUniqueOrThrow({ where: { id: answer.id } });
    expect(storedAnswer.feedback).toBe('Dat');
  });

  it('releases every attempt only after all attempts are finalized in AFTER_ALL_GRADED mode', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'AFTER_ALL_GRADED',
      type: 'ESSAY',
    });

    const first = await startAndSubmit(studentId, fixture.joinCode, undefined, 'Bai A');
    const second = await startAndSubmit(otherId, fixture.joinCode, undefined, 'Bai B');
    expect(first.status).toBe('PENDING_REVIEW');
    expect(second.status).toBe('PENDING_REVIEW');

    const answers = await prisma.answer.findMany({
      where: { attemptId: { in: [first.id, second.id] } },
    });
    for (const answer of answers) {
      await grading.gradeAnswer(teacherId, answer.id, {
        score: answer.attemptId === first.id ? 10 : 7,
      });
    }

    await grading.finalizeAttempt(teacherId, fixture.testId, first.id);
    const firstPending = await prisma.attempt.findUniqueOrThrow({ where: { id: first.id } });
    expect(firstPending.status).toBe('FINALIZED');
    expect(firstPending.releasedAt).toBeNull();
    await expect(grading.getResultDetail(studentId, first.id)).rejects.toThrow(ForbiddenException);

    await grading.finalizeAttempt(teacherId, fixture.testId, second.id);
    const firstReleased = await prisma.attempt.findUniqueOrThrow({ where: { id: first.id } });
    const secondReleased = await prisma.attempt.findUniqueOrThrow({ where: { id: second.id } });
    expect(firstReleased.status).toBe('RELEASED');
    expect(secondReleased.status).toBe('RELEASED');
    expect((await grading.getResultDetail(studentId, first.id)).score).toBe(10);
    expect((await grading.getResultDetail(otherId, second.id)).score).toBe(7);
  });

  it('expires an abandoned timed attempt, grades it once, and releases AFTER_ALL_GRADED results', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'AFTER_ALL_GRADED',
      timeLimitMinutes: 1,
    });
    const first = await attempts.startOrResumeAttempt(studentId, fixture.joinCode);
    const abandoned = await attempts.startOrResumeAttempt(otherId, fixture.joinCode);
    await attempts.saveAnswers(studentId, first.id, {
      answers: [
        {
          snapshotId: first.questions[0]?.snapshotId ?? fixture.snapshotId,
          selectedOptionIds: fixture.correctOptionId ? [fixture.correctOptionId] : undefined,
        },
      ],
    });
    await attempts.submitAttempt(studentId, first.id);
    const deadline = new Date(Date.now() - 60_000);
    await prisma.attempt.update({ where: { id: abandoned.id }, data: { expiresAt: deadline } });
    const beforeExpiration = await prisma.attempt.findUniqueOrThrow({ where: { id: first.id } });
    expect(beforeExpiration.status).toBe('FINALIZED');

    await attempts.processExpiredAttempts();
    await attempts.processExpiredAttempts();

    const firstStored = await prisma.attempt.findUniqueOrThrow({ where: { id: first.id } });
    const expiredStored = await prisma.attempt.findUniqueOrThrow({ where: { id: abandoned.id } });
    expect(firstStored.status).toBe('RELEASED');
    expect(expiredStored.status).toBe('RELEASED');
    expect(expiredStored.submittedAt).toEqual(deadline);
    expect(await prisma.grade.count({ where: { answer: { attemptId: abandoned.id } } })).toBe(1);
  });

  it('keeps expired essays pending review until every attempt is graded and finalized', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'AFTER_ALL_GRADED',
      type: 'ESSAY',
      timeLimitMinutes: 1,
    });
    const first = await attempts.startOrResumeAttempt(studentId, fixture.joinCode);
    const second = await attempts.startOrResumeAttempt(otherId, fixture.joinCode);
    const deadline = new Date(Date.now() - 60_000);
    await prisma.attempt.updateMany({
      where: { id: { in: [first.id, second.id] } },
      data: { expiresAt: deadline },
    });

    await attempts.processExpiredAttempts();
    const pending = await prisma.attempt.findMany({
      where: { id: { in: [first.id, second.id] } },
      orderBy: { id: 'asc' },
    });
    expect(pending.map((attempt) => attempt.status)).toEqual(['PENDING_REVIEW', 'PENDING_REVIEW']);
    expect(pending.every((attempt) => attempt.submittedAt?.getTime() === deadline.getTime())).toBe(
      true,
    );

    const answers = await prisma.answer.findMany({
      where: { attemptId: { in: [first.id, second.id] } },
    });
    for (const answer of answers) {
      await grading.gradeAnswer(teacherId, answer.id, { score: 8 });
    }
    await grading.finalizeAttempt(teacherId, fixture.testId, first.id);
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
      'FINALIZED',
    );
    await grading.finalizeAttempt(teacherId, fixture.testId, second.id);

    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
      'RELEASED',
    );
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: second.id } })).status).toBe(
      'RELEASED',
    );
  });

  it('safely processes multiple expired attempts when workers overlap and preserves ON_FINALIZATION', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'ON_FINALIZATION',
      timeLimitMinutes: 1,
    });
    const first = await attempts.startOrResumeAttempt(studentId, fixture.joinCode);
    const second = await attempts.startOrResumeAttempt(otherId, fixture.joinCode);
    const deadline = new Date(Date.now() - 60_000);
    await prisma.attempt.updateMany({
      where: { id: { in: [first.id, second.id] } },
      data: { expiresAt: deadline },
    });

    await Promise.all([attempts.processExpiredAttempts(), attempts.processExpiredAttempts()]);

    await attempts.processExpiredAttempts();
    const stored = await prisma.attempt.findMany({ where: { id: { in: [first.id, second.id] } } });
    expect(stored.every((attempt) => attempt.status === 'RELEASED')).toBe(true);
    expect(stored.every((attempt) => attempt.submittedAt?.getTime() === deadline.getTime())).toBe(
      true,
    );
    for (const attempt of stored) {
      expect(await prisma.grade.count({ where: { answer: { attemptId: attempt.id } } })).toBe(1);
    }
  });

  it('rejects autosave racing an expired-attempt claim without persisting the late answer', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'MANUAL',
      timeLimitMinutes: 1,
    });
    const attempt = await attempts.startOrResumeAttempt(studentId, fixture.joinCode);
    const deadline = new Date(Date.now() - 60_000);
    await prisma.attempt.update({ where: { id: attempt.id }, data: { expiresAt: deadline } });

    const [saveResult] = await Promise.allSettled([
      attempts.saveAnswers(studentId, attempt.id, {
        answers: [
          {
            snapshotId: fixture.snapshotId,
            selectedOptionIds: fixture.correctOptionId ? [fixture.correctOptionId] : undefined,
            textAnswer: 'late autosave',
          },
        ],
      }),
      attempts.processExpiredAttempts(),
    ]);

    expect(saveResult?.status).toBe('rejected');
    await attempts.processExpiredAttempts();
    const stored = await prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } });
    const answer = await prisma.answer.findFirstOrThrow({ where: { attemptId: attempt.id } });
    expect(stored.status).toBe('FINALIZED');
    expect(stored.submittedAt).toEqual(deadline);
    expect(answer.textAnswer).not.toBe('late autosave');
    expect(answer.selectedOptionIds).toBeNull();
  });

  it('keeps manual release and a concurrent grade edit mutually consistent', async () => {
    const fixture = await createPublishedTest({ releaseMode: 'MANUAL', type: 'ESSAY' });
    const submission = await startAndSubmit(studentId, fixture.joinCode, undefined, 'Bai tu luan');
    const answer = await prisma.answer.findFirstOrThrow({ where: { attemptId: submission.id } });
    await grading.gradeAnswer(teacherId, answer.id, { score: 8 });
    await grading.finalizeAttempt(teacherId, fixture.testId, submission.id);

    const [editResult, releaseResult] = await Promise.allSettled([
      grading.gradeAnswer(teacherId, answer.id, {
        score: 9,
        reason: 'Concurrent review',
      }),
      grading.releaseResults(teacherId, fixture.testId, { attemptIds: [submission.id] }),
    ]);

    const stored = await prisma.attempt.findUniqueOrThrow({ where: { id: submission.id } });
    const storedAnswer = await prisma.answer.findUniqueOrThrow({ where: { id: answer.id } });
    if (stored.status === 'RELEASED') {
      expect(editResult.status).toBe('rejected');
      expect(storedAnswer.score).toBe(8);
      expect(releaseResult.status).toBe('fulfilled');
    } else {
      expect(stored.status).toBe('PENDING_REVIEW');
      expect(editResult.status).toBe('fulfilled');
      expect(storedAnswer.score).toBe(9);
      expect(releaseResult).toMatchObject({ status: 'fulfilled', value: { releasedCount: 0 } });
    }
  });

  it('serializes concurrent finalization before AFTER_ALL_GRADED release', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'AFTER_ALL_GRADED',
      type: 'ESSAY',
    });
    const first = await startAndSubmit(studentId, fixture.joinCode, undefined, 'Bai A');
    const second = await startAndSubmit(otherId, fixture.joinCode, undefined, 'Bai B');
    const answers = await prisma.answer.findMany({
      where: { attemptId: { in: [first.id, second.id] } },
    });
    for (const answer of answers) {
      await grading.gradeAnswer(teacherId, answer.id, { score: 8 });
    }

    await Promise.all([
      grading.finalizeAttempt(teacherId, fixture.testId, first.id),
      grading.finalizeAttempt(teacherId, fixture.testId, second.id),
    ]);

    const finalized = await prisma.attempt.findMany({
      where: { id: { in: [first.id, second.id] } },
    });
    expect(finalized.every((attempt) => attempt.status === 'RELEASED')).toBe(true);
    expect(finalized.every((attempt) => attempt.releasedAt !== null)).toBe(true);
  });

  it('serializes a grade edit against the final AFTER_ALL_GRADED release decision', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'AFTER_ALL_GRADED',
      type: 'ESSAY',
    });
    const first = await startAndSubmit(studentId, fixture.joinCode, undefined, 'Bai A');
    const second = await startAndSubmit(otherId, fixture.joinCode, undefined, 'Bai B');
    const answers = await prisma.answer.findMany({
      where: { attemptId: { in: [first.id, second.id] } },
    });
    const firstAnswer = answers.find((answer) => answer.attemptId === first.id);
    const secondAnswer = answers.find((answer) => answer.attemptId === second.id);
    if (!firstAnswer || !secondAnswer) throw new Error('Both essay answers must exist');

    await grading.gradeAnswer(teacherId, firstAnswer.id, { score: 8 });
    await grading.gradeAnswer(teacherId, secondAnswer.id, { score: 8 });
    await grading.finalizeAttempt(teacherId, fixture.testId, first.id);

    const [editResult, finalizeResult] = await Promise.allSettled([
      grading.gradeAnswer(teacherId, firstAnswer.id, {
        score: 9,
        reason: 'Concurrent review before release',
      }),
      grading.finalizeAttempt(teacherId, fixture.testId, second.id),
    ]);

    const storedFirst = await prisma.attempt.findUniqueOrThrow({ where: { id: first.id } });
    const storedSecond = await prisma.attempt.findUniqueOrThrow({ where: { id: second.id } });
    if (storedFirst.status === 'RELEASED') {
      expect(editResult.status).toBe('rejected');
      expect(finalizeResult.status).toBe('fulfilled');
      expect(storedSecond.status).toBe('RELEASED');
      expect((await prisma.answer.findUniqueOrThrow({ where: { id: firstAnswer.id } })).score).toBe(
        8,
      );
    } else {
      expect(storedFirst.status).toBe('PENDING_REVIEW');
      expect(storedSecond.status).toBe('FINALIZED');
      expect(editResult.status).toBe('fulfilled');
      expect(finalizeResult.status).toBe('fulfilled');
      expect((await prisma.answer.findUniqueOrThrow({ where: { id: firstAnswer.id } })).score).toBe(
        9,
      );
    }
  });

  it('does not expire null-deadline attempts and keeps them blocking AFTER_ALL_GRADED', async () => {
    const fixture = await createPublishedTest({ releaseMode: 'AFTER_ALL_GRADED' });
    const open = await attempts.startOrResumeAttempt(otherId, fixture.joinCode);
    const submitted = await startAndSubmit(studentId, fixture.joinCode, fixture.correctOptionId);
    expect(open.expiresAt).toBeNull();

    await attempts.processExpiredAttempts();

    const submittedStored = await prisma.attempt.findUniqueOrThrow({ where: { id: submitted.id } });
    const openStored = await prisma.attempt.findUniqueOrThrow({ where: { id: open.id } });
    expect(submittedStored.status).toBe('FINALIZED');
    expect(openStored.status).toBe('IN_PROGRESS');
    expect(openStored.expiresAt).toBeNull();
    expect(openStored.submittedAt).toBeNull();
  });

  it('isolates a failed expiration claim and cools down the failing attempt', async () => {
    const fixture = await createPublishedTest({
      releaseMode: 'ON_FINALIZATION',
      timeLimitMinutes: 1,
    });
    const first = await attempts.startOrResumeAttempt(studentId, fixture.joinCode);
    const second = await attempts.startOrResumeAttempt(otherId, fixture.joinCode);
    const deadline = new Date(Date.now() - 60_000);
    await prisma.attempt.updateMany({
      where: { id: { in: [first.id, second.id] } },
      data: { expiresAt: deadline },
    });

    const attemptGradingService = (attempts as unknown as { gradingService: GradingService })
      .gradingService;
    const originalGrade = attemptGradingService.gradeSubmittedAttempt.bind(attemptGradingService);
    const gradeSpy = jest
      .spyOn(attemptGradingService, 'gradeSubmittedAttempt')
      .mockImplementation((tx, attemptId) => {
        if (attemptId === first.id) throw new Error('simulated grading failure');
        return originalGrade(tx, attemptId);
      });
    let gradeCallCount = 0;
    try {
      await expect(attempts.processExpiredAttempts()).resolves.toBe(1);
      await expect(attempts.processExpiredAttempts()).resolves.toBe(0);
      gradeCallCount = gradeSpy.mock.calls.length;
    } finally {
      gradeSpy.mockRestore();
    }

    const stored = await prisma.attempt.findMany({ where: { id: { in: [first.id, second.id] } } });
    const byId = new Map(stored.map((attempt) => [attempt.id, attempt]));
    expect(byId.get(first.id)?.status).toBe('IN_PROGRESS');
    expect(byId.get(second.id)?.status).toBe('RELEASED');
    expect(gradeCallCount).toBe(2);
  });

  it('rejects cross-user access and blocks grading after release', async () => {
    const fixture = await createPublishedTest({ releaseMode: 'MANUAL', type: 'ESSAY' });
    const submission = await startAndSubmit(studentId, fixture.joinCode, undefined, 'Bai tu luan');

    await expect(attempts.getAttemptDetail(otherId, submission.id)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      attempts.saveAnswers(otherId, submission.id, {
        answers: [{ snapshotId: fixture.snapshotId, textAnswer: 'Gian lan' }],
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(attempts.submitAttempt(otherId, submission.id)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(grading.getSubmissions(otherId, fixture.testId, {})).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      grading.getSubmissionDetail(otherId, fixture.testId, submission.id),
    ).rejects.toThrow(ForbiddenException);

    const answer = await prisma.answer.findFirstOrThrow({ where: { attemptId: submission.id } });
    await expect(grading.gradeAnswer(otherId, answer.id, { score: 10 })).rejects.toThrow(
      ForbiddenException,
    );

    await grading.gradeAnswer(teacherId, answer.id, { score: 10 });
    await grading.finalizeAttempt(teacherId, fixture.testId, submission.id);
    await grading.releaseResults(teacherId, fixture.testId, { attemptIds: [submission.id] });
    await expect(
      grading.gradeAnswer(teacherId, answer.id, {
        score: 9,
        reason: 'Sau công bố',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
