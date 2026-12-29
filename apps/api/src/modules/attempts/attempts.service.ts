import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GradingService } from '../grading/grading.service';
import { orderedAttachments, toAnswerAttachments } from '../media/answer-attachment-view';
import { Prisma } from '@prisma/client';
import type {
  AttemptDetail,
  AttemptQuestion,
  AttemptSummary,
  SanitizedOption,
  SaveAnswersBatchDto,
  SaveAnswersResponse,
  SavedAnswer,
  SessionPreview,
  SubmitAttemptResponse,
} from '@quizforge/shared-types';

function expirationCutoff(now = new Date()): Date {
  return new Date(now.getTime() - 30_000);
}

function assertSessionOpen(
  session: {
    status: string;
    startsAt: Date | null;
    endsAt: Date | null;
    version: { isPublished: boolean; test: { status: string } };
  },
  now: Date,
): void {
  if (session.version.test.status === 'CLOSED') {
    throw new BadRequestException('Bài kiểm tra này đã bị đóng bởi người tạo');
  }
  if (session.status !== 'ACTIVE') {
    throw new BadRequestException('Phòng thi chưa mở hoặc đã kết thúc');
  }
  if (session.version.test.status !== 'PUBLISHED' || !session.version.isPublished) {
    throw new BadRequestException('Bài kiểm tra chưa được mở để làm bài');
  }
  if (session.startsAt && session.startsAt > now) {
    throw new BadRequestException('Phòng thi chưa đến giờ mở');
  }
  if (session.endsAt && session.endsAt <= now) {
    throw new BadRequestException('Phòng thi đã hết giờ tham gia');
  }
}

@Injectable()
export class AttemptsService {
  private readonly logger = new Logger(AttemptsService.name);
  private readonly expirationFailures = new Map<string, number>();
  private static readonly EXPIRATION_COOLDOWN_MS = 60_000;
  private static readonly MAX_EXPIRATION_COOLDOWNS = 500;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gradingService: GradingService,
  ) {}

  /**
   * Xem trước thông tin phòng thi trước khi thí sinh bắt đầu làm bài
   */
  async getJoinSessionPreview(userId: string, rawCode: string): Promise<SessionPreview> {
    const joinCode = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(joinCode)) {
      throw new BadRequestException('Mã phòng thi phải gồm đúng 6 ký tự chữ hoa hoặc chữ số');
    }

    const session = await this.prisma.testSession.findFirst({
      where: { joinCode },
      include: {
        version: {
          include: {
            test: {
              include: {
                author: {
                  select: { id: true, name: true },
                },
              },
            },
            questionSnapshots: {
              select: { id: true, points: true },
            },
            attempts: {
              where: { userId },
              select: { id: true, attemptNumber: true, status: true, startedAt: true },
            },
          },
        },
      },
    });

    if (!session) {
      throw new NotFoundException('Không tìm thấy phòng thi với mã đã cung cấp');
    }

    assertSessionOpen(session, new Date());

    const activeAttempt = session.version.attempts.find((a) => a.status === 'IN_PROGRESS');
    const usedAttempts = session.version.attempts.filter((a) => a.status !== 'IN_PROGRESS').length;

    let canAttempt = true;
    let reason: string | undefined;

    if (activeAttempt) {
      canAttempt = true;
    } else if (usedAttempts >= session.version.maxAttempts) {
      canAttempt = false;
      reason = 'Bạn đã sử dụng hết số lượt làm bài cho phép cho bài thi này';
    }

    const totalQuestions = session.version.questionSnapshots.length;
    const totalPoints = session.version.totalPoints;

    return {
      sessionId: session.id,
      joinCode: session.joinCode ?? joinCode,
      testTitle: session.version.title || session.version.test.title,
      description: session.version.description ?? session.version.test.description,
      instructions: session.version.instructions ?? session.version.test.instructions,
      authorName: session.version.test.author.name,
      timeLimitMinutes: session.version.timeLimitMinutes,
      totalQuestions,
      totalPoints,
      maxAttempts: session.version.maxAttempts,
      usedAttempts,
      activeAttemptId: activeAttempt?.id ?? null,
      canAttempt,
      reason,
    };
  }

  /**
   * Bắt đầu một lượt làm bài mới hoặc tiếp tục bài thi đang dở dang (resume)
   */
  async startOrResumeAttempt(userId: string, rawCode: string): Promise<AttemptDetail> {
    const joinCode = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(joinCode)) {
      throw new BadRequestException('Mã phòng thi phải gồm đúng 6 ký tự chữ hoa hoặc chữ số');
    }

    const session = await this.prisma.testSession.findFirst({
      where: { joinCode },
      select: { id: true, versionId: true },
    });

    if (!session) {
      throw new NotFoundException('Không tìm thấy phòng thi với mã đã cung cấp');
    }

    const attempt = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "test_versions" WHERE id = ${session.versionId} FOR UPDATE`;
      const lockedSession = await tx.testSession.findUnique({
        where: { id: session.id },
        include: {
          version: {
            include: {
              test: { select: { status: true } },
              questionSnapshots: { orderBy: { order: 'asc' } },
            },
          },
        },
      });
      if (!lockedSession || lockedSession.versionId !== session.versionId) {
        throw new NotFoundException('Không tìm thấy phòng thi với mã đã cung cấp');
      }
      const now = new Date();
      assertSessionOpen(lockedSession, now);
      const { version } = lockedSession;
      if (version.questionSnapshots.length === 0) {
        throw new BadRequestException('Bài kiểm tra chưa có câu hỏi nào để làm bài');
      }

      const activeAttempt = await tx.attempt.findFirst({
        where: {
          versionId: version.id,
          userId,
          status: 'IN_PROGRESS',
        },
        select: { id: true, expiresAt: true },
      });
      if (activeAttempt) {
        const cutoff = expirationCutoff(now);
        if (!activeAttempt.expiresAt || activeAttempt.expiresAt > cutoff) return activeAttempt;
        await this.claimExpiredAttempt(tx, activeAttempt.id, activeAttempt.expiresAt, cutoff);
      }

      const completedAttempts = await tx.attempt.count({
        where: {
          versionId: version.id,
          userId,
          status: { not: 'IN_PROGRESS' },
        },
      });
      // Commit any expiration even if no further attempt is available.
      if (completedAttempts >= version.maxAttempts) return null;

      const startedAt = new Date();
      const expiresAt = version.timeLimitMinutes
        ? new Date(startedAt.getTime() + version.timeLimitMinutes * 60_000)
        : null;
      const snapshots = [...version.questionSnapshots];
      if (snapshots.length > 1) this.shuffleArray(snapshots);
      const questionOrderItems = snapshots.map((snapshot) => {
        let shuffledOptionIds: string[] | null = null;
        if (
          Array.isArray(snapshot.options) &&
          snapshot.options.length > 1 &&
          (snapshot.type === 'SINGLE_CHOICE' || snapshot.type === 'MULTIPLE_CHOICE')
        ) {
          const rawOpts = snapshot.options as Array<{ id?: string; text?: string }>;
          const optsCopy = [...rawOpts];
          this.shuffleArray(optsCopy);
          shuffledOptionIds = optsCopy.map((o, idx) => String(o.id ?? `opt-${idx}`));
        }
        return { snapshotId: snapshot.id, shuffledOptionIds };
      });

      const created = await tx.attempt.create({
        data: {
          versionId: version.id,
          sessionId: session.id,
          userId,
          attemptNumber: completedAttempts + 1,
          status: 'IN_PROGRESS',
          totalPoints: version.totalPoints,
          startedAt,
          expiresAt,
        },
      });

      await tx.attemptQuestionOrder.createMany({
        data: questionOrderItems.map((item, index) => ({
          attemptId: created.id,
          snapshotId: item.snapshotId,
          assignedOrder: index + 1,
          shuffledOptionIds: item.shuffledOptionIds ?? Prisma.DbNull,
        })),
      });

      return created;
    });

    if (!attempt) throw new BadRequestException('Bạn đã sử dụng hết số lượt làm bài cho phép');
    return this.getAttemptDetail(userId, attempt.id);
  }

  async processExpiredAttempts(now = new Date()): Promise<number> {
    const cutoff = expirationCutoff(now);
    this.clearExpiredCooldowns(now.getTime());
    const expiredAttempts = await this.prisma.attempt.findMany({
      where: {
        status: 'IN_PROGRESS',
        expiresAt: { lte: cutoff },
      },
      select: { id: true, expiresAt: true, versionId: true },
      orderBy: { expiresAt: 'asc' },
      take: 100 + this.expirationFailures.size,
    });

    let processedCount = 0;
    let attemptedCount = 0;
    for (const attempt of expiredAttempts) {
      if (attemptedCount >= 100) break;
      if ((this.expirationFailures.get(attempt.id) ?? 0) > now.getTime()) continue;
      if (!attempt.expiresAt) continue;
      attemptedCount += 1;
      try {
        if (
          await this.submitExpiredAttempt(attempt.id, attempt.expiresAt, cutoff, attempt.versionId)
        ) {
          processedCount += 1;
        }
        this.expirationFailures.delete(attempt.id);
      } catch (error) {
        this.expirationFailures.delete(attempt.id);
        if (this.expirationFailures.size >= AttemptsService.MAX_EXPIRATION_COOLDOWNS) {
          const oldestAttemptId = this.expirationFailures.keys().next().value;
          if (oldestAttemptId) this.expirationFailures.delete(oldestAttemptId);
        }
        this.expirationFailures.set(
          attempt.id,
          now.getTime() + AttemptsService.EXPIRATION_COOLDOWN_MS,
        );
        const errorType = error instanceof Error ? error.constructor.name : typeof error;
        this.logger.warn(
          JSON.stringify({ event: 'attempt_expiration_failed', attemptId: attempt.id, errorType }),
        );
      }
    }
    return processedCount;
  }

  private clearExpiredCooldowns(now: number): void {
    for (const [attemptId, cooldownUntil] of this.expirationFailures) {
      if (cooldownUntil <= now) this.expirationFailures.delete(attemptId);
    }
  }

  private async submitExpiredAttempt(
    attemptId: string,
    expiresAt: Date,
    cutoff: Date,
    versionId: string,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "test_versions" WHERE id = ${versionId} FOR UPDATE`;
      return this.claimExpiredAttempt(tx, attemptId, expiresAt, cutoff);
    });
  }

  private async claimExpiredAttempt(
    tx: Prisma.TransactionClient,
    attemptId: string,
    expiresAt: Date,
    cutoff: Date,
  ): Promise<boolean> {
    await tx.$queryRaw`SELECT id FROM "attempts" WHERE id = ${attemptId} FOR UPDATE`;
    const updated = await tx.attempt.updateMany({
      where: { id: attemptId, status: 'IN_PROGRESS', expiresAt: { lte: cutoff } },
      data: { status: 'SUBMITTED', submittedAt: expiresAt },
    });
    if (updated.count !== 1) return false;
    await this.gradingService.gradeSubmittedAttempt(tx, attemptId);
    return true;
  }

  /**
   * Lấy chi tiết bài làm với dữ liệu đã được khử trùng bảo mật (Sanitization: Không lộ đáp án đúng, giải thích hay rubric)
   */
  async getAttemptDetail(userId: string, attemptId: string): Promise<AttemptDetail> {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        version: {
          include: {
            test: {
              select: { title: true, description: true, instructions: true, status: true },
            },
            questionSnapshots: true,
          },
        },
        questionOrders: {
          orderBy: { assignedOrder: 'asc' },
        },
        answers: { include: { attachments: orderedAttachments } },
      },
    });

    if (!attempt) {
      throw new NotFoundException('Không tìm thấy bài làm');
    }

    if (attempt.userId !== userId) {
      throw new ForbiddenException('Bạn không có quyền truy cập bài làm này');
    }

    // Map câu hỏi theo đúng thứ tự đã lưu trong questionOrders
    const snapshotMap = new Map(attempt.version.questionSnapshots.map((s) => [s.id, s]));

    const questions: AttemptQuestion[] = attempt.questionOrders.map((qo) => {
      const snapshot = snapshotMap.get(qo.snapshotId);
      if (!snapshot) {
        throw new NotFoundException(`Không tìm thấy câu hỏi snapshot ${qo.snapshotId}`);
      }

      let rawOptions: Array<{ id: string; text?: string; order?: number }> = [];
      if (Array.isArray(snapshot.options)) {
        rawOptions = snapshot.options as Array<{ id: string; text?: string; order?: number }>;
      }

      // Nếu có thứ tự xáo trộn phương án đã lưu, sắp xếp lại theo danh sách ID
      let orderList: string[] | null = null;
      if (Array.isArray(qo.shuffledOptionIds)) {
        orderList = qo.shuffledOptionIds as string[];
      } else if (typeof qo.shuffledOptionIds === 'string') {
        try {
          const parsed = JSON.parse(qo.shuffledOptionIds);
          if (Array.isArray(parsed)) {
            orderList = parsed as string[];
          }
        } catch {
          orderList = null;
        }
      }

      if (orderList && orderList.length > 0) {
        const optMap = new Map(rawOptions.map((o, idx) => [String(o.id ?? `opt-${idx}`), o]));
        const sorted: typeof rawOptions = [];
        for (const optId of orderList) {
          const found = optMap.get(String(optId));
          if (found) sorted.push(found);
        }
        for (let idx = 0; idx < rawOptions.length; idx++) {
          const opt = rawOptions[idx];
          if (opt) {
            const optKey = String(opt.id ?? `opt-${idx}`);
            if (!orderList.includes(optKey) && !sorted.includes(opt)) {
              sorted.push(opt);
            }
          }
        }
        rawOptions = sorted;
      } else if (
        rawOptions.length > 1 &&
        (snapshot.type === 'SINGLE_CHOICE' || snapshot.type === 'MULTIPLE_CHOICE')
      ) {
        // Fallback: nếu bài làm cũ chưa có shuffledOptionIds đã lưu, xáo trộn trực tiếp để không bị cố định đáp án A
        const optsCopy = [...rawOptions];
        this.shuffleArray(optsCopy);
        rawOptions = optsCopy;
      }

      // Khử trùng tuyệt đối: CHỈ trả về id, text, order. KHÔNG BAO GIỜ gửi isCorrect hay explanation!
      const sanitizedOptions: SanitizedOption[] = rawOptions.map((opt, idx) => ({
        id: String(opt.id),
        text: String(opt.text ?? ''),
        order: idx + 1,
      }));

      return {
        snapshotId: snapshot.id,
        order: qo.assignedOrder,
        points: snapshot.points,
        type: snapshot.type,
        prompt: snapshot.prompt,
        options: sanitizedOptions,
      };
    });

    // Map câu trả lời đã lưu
    const answersRecord: Record<string, SavedAnswer> = {};
    for (const ans of attempt.answers) {
      answersRecord[ans.snapshotId] = {
        snapshotId: ans.snapshotId,
        selectedOptionIds: Array.isArray(ans.selectedOptionIds)
          ? (ans.selectedOptionIds as string[])
          : undefined,
        textAnswer: ans.textAnswer ?? undefined,
        attachments: toAnswerAttachments(ans.attachments),
        updatedAt: ans.updatedAt.toISOString(),
      };
    }

    return {
      id: attempt.id,
      versionId: attempt.versionId,
      sessionId: attempt.sessionId,
      userId: attempt.userId,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      totalPoints: attempt.totalPoints,
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      expiresAt: attempt.expiresAt?.toISOString() ?? null,
      serverTime: new Date().toISOString(),
      timeLimitMinutes: attempt.version.timeLimitMinutes,
      title: attempt.version.title || attempt.version.test.title,
      instructions: attempt.version.instructions ?? attempt.version.test.instructions,
      questions,
      answers: answersRecord,
    };
  }

  /**
   * Tự động lưu câu trả lời (Autosave Answers)
   */
  async saveAnswers(
    userId: string,
    attemptId: string,
    dto: SaveAnswersBatchDto,
  ): Promise<SaveAnswersResponse> {
    const attachmentItems = dto.answers.filter((item) => item.attachmentMediaIds !== undefined);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "attempts" WHERE id = ${attemptId} FOR UPDATE`;
      const attempt = await tx.attempt.findUnique({ where: { id: attemptId } });

      if (!attempt) {
        throw new NotFoundException('Không tìm thấy bài làm');
      }

      if (attempt.userId !== userId) {
        throw new ForbiddenException('Bạn không có quyền cập nhật bài làm này');
      }

      if (attempt.status !== 'IN_PROGRESS') {
        throw new BadRequestException('Bài làm đã được nộp hoặc không ở trạng thái mở');
      }

      const assertWithinDeadline = () => {
        const now = new Date();
        const deadlineCutoff = attachmentItems.length ? now : expirationCutoff(now);
        if (attempt.expiresAt && attempt.expiresAt <= deadlineCutoff) {
          throw new BadRequestException('Đã hết thời gian làm bài thi');
        }
      };
      assertWithinDeadline();

      if (attachmentItems.length) {
        const snapshots = await tx.testQuestionSnapshot.findMany({
          where: {
            id: { in: attachmentItems.map((item) => item.snapshotId) },
            versionId: attempt.versionId,
            type: { in: ['ESSAY', 'SHORT_ANSWER'] },
          },
          select: { id: true },
        });
        const eligible = new Set(snapshots.map(({ id }) => id));
        if (attachmentItems.some(({ snapshotId }) => !eligible.has(snapshotId))) {
          throw new BadRequestException(
            'Chỉ câu tự luận hoặc trả lời ngắn của bài làm mới được đính kèm ảnh',
          );
        }

        const mediaIds = [
          ...new Set(
            attachmentItems.flatMap(
              ({ attachmentMediaIds }) => attachmentMediaIds?.map((id) => id.toLowerCase()) ?? [],
            ),
          ),
        ];
        if (mediaIds.length) {
          const available = await tx.mediaAsset.count({
            where: { id: { in: mediaIds }, ownerId: userId, isAnswerImage: true },
          });
          if (available !== mediaIds.length) {
            throw new BadRequestException('Ảnh đính kèm không khả dụng');
          }
        }
      }

      for (const item of dto.answers) {
        const selectedOptionIds = item.selectedOptionIds ?? Prisma.DbNull;
        const textAnswer = item.textAnswer ?? null;
        const answer = await tx.answer.upsert({
          where: {
            attemptId_snapshotId: {
              attemptId,
              snapshotId: item.snapshotId,
            },
          },
          update: {
            selectedOptionIds:
              item.attachmentMediaIds === undefined ? selectedOptionIds : item.selectedOptionIds,
            textAnswer: item.attachmentMediaIds === undefined ? textAnswer : item.textAnswer,
            updatedAt: new Date(),
          },
          create: {
            attemptId,
            snapshotId: item.snapshotId,
            selectedOptionIds,
            textAnswer,
          },
          select: { id: true },
        });

        if (item.attachmentMediaIds !== undefined) {
          const answerId = answer.id;
          await tx.answerImageAttachment.deleteMany({ where: { answerId } });
          if (item.attachmentMediaIds.length) {
            await tx.answerImageAttachment.createMany({
              data: item.attachmentMediaIds.map((id, position) => ({
                answerId,
                mediaId: id.toLowerCase(),
                position,
              })),
            });
          }
        }
      }
      if (attachmentItems.length) assertWithinDeadline();
    });

    return {
      success: true,
      savedCount: dto.answers.length,
      serverTime: new Date().toISOString(),
    };
  }

  /**
   * Nộp bài thi một lần (Atomic Submit-Once Semantics)
   */
  async submitAttempt(userId: string, attemptId: string): Promise<SubmitAttemptResponse> {
    return this.prisma.$transaction(async (tx) => {
      const initialAttempt = await tx.attempt.findUnique({ where: { id: attemptId } });

      if (!initialAttempt) {
        throw new NotFoundException('Không tìm thấy bài làm');
      }

      if (initialAttempt.userId !== userId) {
        throw new ForbiddenException('Bạn không có quyền nộp bài làm này');
      }

      await tx.$queryRaw`SELECT id FROM "test_versions" WHERE id = ${initialAttempt.versionId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "attempts" WHERE id = ${attemptId} FOR UPDATE`;
      const attempt = await tx.attempt.findUnique({ where: { id: attemptId } });
      if (!attempt) throw new NotFoundException('Không tìm thấy bài làm');
      if (attempt.userId !== userId) {
        throw new ForbiddenException('Bạn không có quyền nộp bài làm này');
      }

      if (attempt.status !== 'IN_PROGRESS') {
        throw new BadRequestException('Bài làm đã được nộp trước đó hoặc không ở trạng thái mở');
      }

      const submittedAt = new Date();
      if (attempt.expiresAt && attempt.expiresAt <= expirationCutoff(submittedAt)) {
        throw new BadRequestException('Đã hết thời gian nộp bài thi');
      }
      const submitted = await tx.attempt.updateMany({
        where: { id: attemptId, userId, status: 'IN_PROGRESS' },
        data: {
          status: 'SUBMITTED',
          submittedAt,
        },
      });
      if (submitted.count !== 1) {
        throw new BadRequestException('Bài làm đã được nộp trước đó hoặc không ở trạng thái mở');
      }

      const grading = await this.gradingService.gradeSubmittedAttempt(tx, attemptId);

      return {
        id: attemptId,
        status: grading.status,
        submittedAt: submittedAt.toISOString(),
        message: grading.needsManualReview
          ? 'Nộp bài thi thành công. Bài làm đang chờ giáo viên chấm phần tự luận.'
          : 'Nộp bài thi thành công',
      };
    });
  }

  /**
   * Lấy lịch sử các bài thi của thí sinh
   */
  async getUserAttempts(userId: string): Promise<AttemptSummary[]> {
    const attempts = await this.prisma.attempt.findMany({
      where: { userId },
      include: {
        version: {
          include: {
            test: {
              select: { title: true },
            },
          },
        },
      },
      orderBy: { startedAt: 'desc' },
    });

    return attempts.map((a) => {
      const resultAvailable = a.status === 'RELEASED';
      return {
        id: a.id,
        versionId: a.versionId,
        sessionId: a.sessionId,
        testTitle: a.version.title || a.version.test.title,
        attemptNumber: a.attemptNumber,
        status: a.status,
        startedAt: a.startedAt.toISOString(),
        submittedAt: a.submittedAt?.toISOString() ?? null,
        gradedAt: a.gradedAt?.toISOString() ?? null,
        finalizedAt: a.finalizedAt?.toISOString() ?? null,
        releasedAt: a.releasedAt?.toISOString() ?? null,
        score: resultAvailable ? a.score : null,
        totalPoints: a.totalPoints,
        resultAvailable,
      };
    });
  }

  /**
   * Thuật toán xáo trộn Fisher-Yates
   */
  private shuffleArray<T>(array: T[]): void {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = array[i];
      if (temp !== undefined && array[j] !== undefined) {
        array[i] = array[j] as T;
        array[j] = temp;
      }
    }
  }
}
