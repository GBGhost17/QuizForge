import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { GradingService } from './grading.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('GradingService', () => {
  let service: GradingService;

  const mockPrisma = {
    test: { findUnique: jest.fn() },
    attempt: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    answer: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
    },
    testQuestionSnapshot: { findUnique: jest.fn() },
    grade: { upsert: jest.fn() },
    gradingAudit: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.attempt.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.$transaction.mockImplementation(
      async (callback: (tx: typeof mockPrisma) => Promise<unknown>) => callback(mockPrisma),
    );
    service = new GradingService(mockPrisma as unknown as PrismaService);
  });

  describe('getSubmissions', () => {
    it('rejects a teacher who does not own the test', async () => {
      mockPrisma.test.findUnique.mockResolvedValue({
        id: 'test-1',
        authorId: 'teacher-2',
        versions: [],
      });

      await expect(
        service.getSubmissions('teacher-1', 'test-1', { page: 1, limit: 20 }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('counts only ungraded manual questions as pending', async () => {
      mockPrisma.test.findUnique.mockResolvedValue({
        id: 'test-1',
        authorId: 'teacher-1',
        versions: [{ id: 'version-1' }],
      });
      mockPrisma.attempt.findMany.mockResolvedValue([
        {
          id: 'attempt-1',
          versionId: 'version-1',
          userId: 'student-1',
          user: { name: 'Học sinh A', email: 'a@example.com' },
          attemptNumber: 1,
          status: 'PENDING_REVIEW',
          startedAt: new Date(),
          submittedAt: new Date(),
          gradedAt: null,
          finalizedAt: null,
          releasedAt: null,
          score: null,
          totalPoints: 10,
          answers: [
            { snapshotId: 'snapshot-1', score: 10 },
            { snapshotId: 'snapshot-2', score: null },
          ],
          version: {
            questionSnapshots: [
              { id: 'snapshot-1', type: 'ESSAY' },
              { id: 'snapshot-2', type: 'ESSAY' },
            ],
          },
        },
      ]);
      mockPrisma.attempt.count.mockResolvedValue(1);

      const result = await service.getSubmissions('teacher-1', 'test-1', {
        page: 1,
        limit: 20,
      });

      expect(result.items[0]?.pendingManualCount).toBe(1);
    });
  });

  describe('getResultDetail', () => {
    it('rejects another student attempt', async () => {
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'attempt-1',
        userId: 'student-2',
        status: 'RELEASED',
        answers: [],
        questionOrders: [],
        version: { questionSnapshots: [], test: { title: 'Test' } },
      });

      await expect(service.getResultDetail('student-1', 'attempt-1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('rejects an unreleased result', async () => {
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'attempt-1',
        userId: 'student-1',
        status: 'PENDING_REVIEW',
        answers: [],
        questionOrders: [],
        version: { questionSnapshots: [], test: { title: 'Test' } },
      });

      await expect(service.getResultDetail('student-1', 'attempt-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('gradeAnswer', () => {
    const setupGradableAnswer = (
      status: string,
      grade: { score: number | null; feedback: string | null } | null,
    ): void => {
      mockPrisma.answer.findUnique.mockResolvedValue({
        id: 'answer-1',
        attemptId: 'attempt-1',
        snapshotId: 'snapshot-1',
        grade,
        attempt: {
          status,
          versionId: 'version-1',
          version: { test: { authorId: 'teacher-1' } },
        },
      });
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'attempt-1',
        versionId: 'version-1',
        status,
      });
      mockPrisma.testQuestionSnapshot.findUnique.mockResolvedValue({
        id: 'snapshot-1',
        points: 10,
      });
      mockPrisma.answer.findMany.mockResolvedValue([{ score: 9 }]);
    };

    it('blocks edits after release', async () => {
      mockPrisma.answer.findUnique.mockResolvedValue({
        id: 'answer-1',
        attemptId: 'attempt-1',
        snapshotId: 'snapshot-1',
        grade: null,
        attempt: {
          status: 'RELEASED',
          version: { test: { authorId: 'teacher-1' } },
        },
      });
      mockPrisma.testQuestionSnapshot.findUnique.mockResolvedValue({
        id: 'snapshot-1',
        points: 10,
      });
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'attempt-1',
        versionId: 'version-1',
        status: 'RELEASED',
      });

      await expect(service.gradeAnswer('teacher-1', 'answer-1', { score: 5 })).rejects.toThrow(
        ConflictException,
      );
    });

    it('allows first grading without a reason', async () => {
      setupGradableAnswer('PENDING_REVIEW', null);

      await expect(
        service.gradeAnswer('teacher-1', 'answer-1', { score: 8, feedback: 'Đạt' }),
      ).resolves.toEqual({ success: true, score: 8 });
    });

    it('requires a reason when overriding an existing score', async () => {
      setupGradableAnswer('AUTO_GRADED', { score: 8, feedback: null });

      await expect(service.gradeAnswer('teacher-1', 'answer-1', { score: 9 })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('requires a reason when changing feedback only', async () => {
      setupGradableAnswer('PENDING_REVIEW', { score: 8, feedback: 'Cũ' });

      await expect(
        service.gradeAnswer('teacher-1', 'answer-1', { score: 8, feedback: 'Mới' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('reopens a finalized attempt and clears finalizedAt when a score is edited', async () => {
      setupGradableAnswer('FINALIZED', { score: 8, feedback: null });

      const result = await service.gradeAnswer('teacher-1', 'answer-1', {
        score: 9,
        reason: 'Rà soát lại rubric',
      });

      expect(result.score).toBe(9);
      expect(mockPrisma.attempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: { not: 'RELEASED' } }) as unknown,
          data: expect.objectContaining({
            status: 'PENDING_REVIEW',
            finalizedAt: null,
            gradedAt: expect.any(Date),
          }) as unknown,
        }),
      );
      expect(mockPrisma.gradingAudit.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            previousScore: 8,
            newScore: 9,
            reason: 'Rà soát lại rubric',
          }) as unknown,
        }),
      );
    });

    it('does not write or reopen a finalized attempt when score and feedback are unchanged', async () => {
      setupGradableAnswer('FINALIZED', { score: 8, feedback: 'Đạt' });

      const result = await service.gradeAnswer('teacher-1', 'answer-1', {
        score: 8,
        feedback: 'Đạt',
      });

      expect(result).toEqual({ success: true, score: 8 });
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockPrisma.answer.update).not.toHaveBeenCalled();
      expect(mockPrisma.grade.upsert).not.toHaveBeenCalled();
      expect(mockPrisma.gradingAudit.create).not.toHaveBeenCalled();
      expect(mockPrisma.attempt.updateMany).not.toHaveBeenCalled();
    });

    it('requires a reason for a feedback-only edit on a finalized attempt', async () => {
      setupGradableAnswer('FINALIZED', { score: 8, feedback: 'Cũ' });

      await expect(
        service.gradeAnswer('teacher-1', 'answer-1', { score: 8, feedback: 'Mới' }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.$transaction).toHaveBeenCalled();
    });

    it('reopens a finalized attempt and audits a feedback-only edit with a reason', async () => {
      setupGradableAnswer('FINALIZED', { score: 8, feedback: 'Cũ' });

      await service.gradeAnswer('teacher-1', 'answer-1', {
        score: 8,
        feedback: 'Mới',
        reason: 'Sửa nhận xét',
      });

      expect(mockPrisma.attempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'PENDING_REVIEW',
            finalizedAt: null,
            gradedAt: expect.any(Date),
          }) as unknown,
        }),
      );
      expect(mockPrisma.gradingAudit.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            previousScore: 8,
            newScore: 8,
            previousFeedback: 'Cũ',
            newFeedback: 'Mới',
            reason: 'Sửa nhận xét',
          }) as unknown,
        }),
      );
    });

    it('reopens a finalized attempt when both score and feedback change', async () => {
      setupGradableAnswer('FINALIZED', { score: 8, feedback: 'Cũ' });

      await service.gradeAnswer('teacher-1', 'answer-1', {
        score: 9,
        feedback: 'Mới',
        reason: 'Chấm lại toàn bộ',
      });

      expect(mockPrisma.attempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'PENDING_REVIEW',
            finalizedAt: null,
          }) as unknown,
        }),
      );
      expect(mockPrisma.gradingAudit.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            previousScore: 8,
            newScore: 9,
            previousFeedback: 'Cũ',
            newFeedback: 'Mới',
            reason: 'Chấm lại toàn bộ',
          }) as unknown,
        }),
      );
    });
  });

  describe('finalizeAttempt', () => {
    it('rejects finalize when some answers are still ungraded', async () => {
      mockPrisma.test.findUnique.mockResolvedValue({ id: 'test-1', authorId: 'teacher-1' });
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'attempt-1',
        versionId: 'version-1',
        status: 'PENDING_REVIEW',
        answers: [{ score: null }],
        version: {
          testId: 'test-1',
          releaseMode: 'MANUAL',
          questionSnapshots: [{ id: 'snapshot-1' }],
        },
      });
      mockPrisma.attempt.updateMany.mockResolvedValue({ count: 1 });

      await expect(service.finalizeAttempt('teacher-1', 'test-1', 'attempt-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('finalizes and releases immediately in ON_FINALIZATION mode', async () => {
      mockPrisma.test.findUnique.mockResolvedValue({ id: 'test-1', authorId: 'teacher-1' });
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'attempt-1',
        versionId: 'version-1',
        status: 'PENDING_REVIEW',
        answers: [{ score: 10 }],
        version: {
          testId: 'test-1',
          releaseMode: 'ON_FINALIZATION',
          questionSnapshots: [{ id: 'snapshot-1' }],
        },
      });
      mockPrisma.attempt.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.finalizeAttempt('teacher-1', 'test-1', 'attempt-1');

      expect(result.status).toBe('RELEASED');
      expect(result.releasedImmediately).toBe(true);
      expect(mockPrisma.attempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'RELEASED' }) as unknown,
        }),
      );
    });
  });

  describe('releaseResults', () => {
    it('rejects manual release when releaseMode is not MANUAL', async () => {
      mockPrisma.test.findUnique.mockResolvedValue({
        id: 'test-1',
        authorId: 'teacher-1',
        versions: [{ id: 'version-1', releaseMode: 'ON_FINALIZATION' }],
      });

      await expect(service.releaseResults('teacher-1', 'test-1', {})).rejects.toThrow(
        BadRequestException,
      );
    });

    it('releases only finalized attempts', async () => {
      mockPrisma.test.findUnique.mockResolvedValue({
        id: 'test-1',
        authorId: 'teacher-1',
        versions: [{ id: 'version-1', releaseMode: 'MANUAL' }],
      });
      mockPrisma.attempt.updateMany.mockResolvedValue({ count: 2 });

      const result = await service.releaseResults('teacher-1', 'test-1', {});

      expect(result.releasedCount).toBe(2);
      expect(mockPrisma.attempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: 'FINALIZED' }) as unknown,
        }),
      );
    });
  });

  describe('getMyResults', () => {
    it('computes pass/fail from passScore', async () => {
      mockPrisma.attempt.findMany.mockResolvedValue([
        {
          id: 'attempt-1',
          attemptNumber: 1,
          status: 'RELEASED',
          score: 8,
          totalPoints: 10,
          submittedAt: null,
          releasedAt: null,
          version: { title: 'Math', passScore: 7, test: { title: 'Math Test' } },
        },
      ]);

      const results = await service.getMyResults('student-1');

      expect(results).toHaveLength(1);
      expect(results[0]?.passed).toBe(true);
    });
  });
});
