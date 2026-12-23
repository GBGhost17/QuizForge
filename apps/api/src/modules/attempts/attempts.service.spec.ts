import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AttemptsService } from './attempts.service';
import { GradingService } from '../grading/grading.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('AttemptsService', () => {
  let service: AttemptsService;

  const mockSnapshot = {
    id: 'snap-1',
    versionId: 'ver-1',
    order: 1,
    points: 10,
    type: 'SINGLE_CHOICE',
    prompt: 'What is 1 + 1?',
    explanation: 'Secret explanation that must NOT be exposed',
    rubric: { secretRubric: true },
    options: [
      { id: 'opt-1', text: '2', isCorrect: true, explanation: 'Correct answer explanation' },
      { id: 'opt-2', text: '3', isCorrect: false },
    ],
  };

  const mockSession = {
    id: 'sess-1',
    joinCode: 'ABC123',
    status: 'ACTIVE',
    version: {
      id: 'ver-1',
      title: 'Math Quiz',
      description: 'Quiz description',
      instructions: 'Do your best',
      timeLimitMinutes: 30,
      maxAttempts: 2,
      totalPoints: 10,
      shuffleQuestions: false,
      shuffleOptions: false,
      test: {
        id: 'test-1',
        title: 'Math Test',
        status: 'PUBLISHED',
        author: { id: 'teacher-1', name: 'Teacher 1' },
      },
      questionSnapshots: [mockSnapshot],
      attempts: [],
    },
  };

  const mockPrisma = {
    testSession: {
      findFirst: jest.fn(),
    },
    attempt: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    attemptQuestionOrder: {
      createMany: jest.fn(),
    },
    answer: {
      upsert: jest.fn(),
    },
    $transaction: jest.fn().mockImplementation((args: (tx: unknown) => unknown) => {
      if (typeof args === 'function') {
        return args(mockPrisma);
      }
      return Promise.resolve(args);
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AttemptsService,
        { provide: PrismaService, useValue: mockPrisma },
        {
          provide: GradingService,
          useValue: {
            gradeSubmittedAttempt: jest.fn().mockResolvedValue({
              status: 'FINALIZED',
              score: 0,
              needsManualReview: false,
            }),
          },
        },
      ],
    }).compile();

    service = module.get<AttemptsService>(AttemptsService);
  });

  describe('getJoinSessionPreview', () => {
    it('throws BadRequestException for invalid join code length or format', async () => {
      await expect(service.getJoinSessionPreview('user-1', 'INVALID_CODE')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('throws NotFoundException when session is not found', async () => {
      mockPrisma.testSession.findFirst.mockResolvedValue(null);
      await expect(service.getJoinSessionPreview('user-1', 'ABC123')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns preview with sanitized metadata', async () => {
      mockPrisma.testSession.findFirst.mockResolvedValue(mockSession);
      const preview = await service.getJoinSessionPreview('user-1', 'ABC123');

      expect(preview.joinCode).toBe('ABC123');
      expect(preview.testTitle).toBe('Math Quiz');
      expect(preview.totalQuestions).toBe(1);
      expect(preview.maxAttempts).toBe(2);
      expect(preview.canAttempt).toBe(true);
    });

    it('flags canAttempt false when max attempts reached', async () => {
      const sessionWithAttempts = {
        ...mockSession,
        version: {
          ...mockSession.version,
          attempts: [
            { id: 'att-1', attemptNumber: 1, status: 'SUBMITTED' },
            { id: 'att-2', attemptNumber: 2, status: 'SUBMITTED' },
          ],
        },
      };
      mockPrisma.testSession.findFirst.mockResolvedValue(sessionWithAttempts);
      const preview = await service.getJoinSessionPreview('user-1', 'ABC123');

      expect(preview.canAttempt).toBe(false);
      expect(preview.usedAttempts).toBe(2);
      expect(preview.reason).toBeDefined();
    });
  });

  describe('getAttemptDetail & Data Sanitization', () => {
    it('strictly sanitizes questions and options (no isCorrect, explanation, rubric)', async () => {
      const mockAttempt = {
        id: 'att-1',
        versionId: 'ver-1',
        sessionId: 'sess-1',
        userId: 'user-1',
        attemptNumber: 1,
        status: 'IN_PROGRESS',
        totalPoints: 10,
        startedAt: new Date('2026-11-11T20:00:00Z'),
        submittedAt: null,
        expiresAt: new Date('2026-11-11T20:30:00Z'),
        version: {
          title: 'Math Test',
          timeLimitMinutes: 30,
          test: { title: 'Math Test', instructions: 'No calculators' },
          questionSnapshots: [mockSnapshot],
        },
        questionOrders: [
          { attemptId: 'att-1', snapshotId: 'snap-1', assignedOrder: 1, shuffledOptionIds: null },
        ],
        answers: [],
      };

      mockPrisma.attempt.findUnique.mockResolvedValue(mockAttempt);

      const detail = await service.getAttemptDetail('user-1', 'att-1');

      expect(detail.id).toBe('att-1');
      expect(detail.questions).toHaveLength(1);

      const q = detail.questions[0];
      expect(q).toBeDefined();
      if (!q) return;
      expect(q.prompt).toBe('What is 1 + 1?');
      const qRecord = q as unknown as Record<string, unknown>;
      expect(qRecord['explanation']).toBeUndefined();
      expect(qRecord['rubric']).toBeUndefined();

      expect(q.options).toHaveLength(2);
      const optRecord = q.options[0] as unknown as Record<string, unknown>;
      expect(optRecord['isCorrect']).toBeUndefined();
      expect(optRecord['explanation']).toBeUndefined();
      expect(q.options[0]?.text).toBeDefined();
    });

    it('rejects access from another user (IDOR prevention)', async () => {
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'att-1',
        userId: 'different-user',
      });

      await expect(service.getAttemptDetail('user-1', 'att-1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getUserAttempts & Release Policy', () => {
    it('hides scores until an attempt is released', async () => {
      mockPrisma.attempt.findMany.mockResolvedValue([
        {
          id: 'att-finalized',
          versionId: 'ver-1',
          sessionId: 'sess-1',
          attemptNumber: 1,
          status: 'FINALIZED',
          score: 8,
          totalPoints: 10,
          startedAt: new Date('2026-11-11T20:00:00Z'),
          submittedAt: new Date('2026-11-11T20:20:00Z'),
          version: { title: 'Math Quiz', test: { title: 'Math Test' } },
        },
        {
          id: 'att-released',
          versionId: 'ver-1',
          sessionId: 'sess-1',
          attemptNumber: 2,
          status: 'RELEASED',
          score: 9,
          totalPoints: 10,
          startedAt: new Date('2026-11-12T20:00:00Z'),
          submittedAt: new Date('2026-11-12T20:20:00Z'),
          version: { title: 'Math Quiz', test: { title: 'Math Test' } },
        },
      ]);

      const attempts = await service.getUserAttempts('user-1');

      expect(mockPrisma.attempt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-1' } }),
      );
      expect(attempts).toEqual([
        expect.objectContaining({ id: 'att-finalized', status: 'FINALIZED', score: null }),
        expect.objectContaining({ id: 'att-released', status: 'RELEASED', score: 9 }),
      ]);
    });
  });

  describe('saveAnswers (Autosave)', () => {
    it('saves answers batch within time limit', async () => {
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'att-1',
        userId: 'user-1',
        status: 'IN_PROGRESS',
        expiresAt: new Date(Date.now() + 600000), // 10 minutes in future
      });

      const res = await service.saveAnswers('user-1', 'att-1', {
        answers: [{ snapshotId: 'snap-1', selectedOptionIds: ['opt-1'] }],
      });

      expect(res.success).toBe(true);
      expect(res.savedCount).toBe(1);
      expect(mockPrisma.answer.upsert).toHaveBeenCalledTimes(1);
    });

    it('rejects saving when attempt is already submitted', async () => {
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'att-1',
        userId: 'user-1',
        status: 'SUBMITTED',
      });

      await expect(
        service.saveAnswers('user-1', 'att-1', {
          answers: [{ snapshotId: 'snap-1' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('submitAttempt (Submit-once Semantics)', () => {
    it('submits an in-progress attempt successfully', async () => {
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'att-1',
        userId: 'user-1',
        status: 'IN_PROGRESS',
      });

      mockPrisma.attempt.update.mockResolvedValue({
        id: 'att-1',
        status: 'SUBMITTED',
        submittedAt: new Date(),
      });

      const res = await service.submitAttempt('user-1', 'att-1');
      expect(res.status).toBe('FINALIZED');
      expect(mockPrisma.attempt.update).toHaveBeenCalled();
    });

    it('rejects duplicate submission', async () => {
      mockPrisma.attempt.findUnique.mockResolvedValue({
        id: 'att-1',
        userId: 'user-1',
        status: 'SUBMITTED',
      });

      await expect(service.submitAttempt('user-1', 'att-1')).rejects.toThrow(BadRequestException);
    });
  });
});
