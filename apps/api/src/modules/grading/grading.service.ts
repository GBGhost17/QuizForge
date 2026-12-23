import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import type {
  AttemptStatus,
  FinalizeResponse,
  GradeAnswerDto,
  GradingAuditEntry,
  ReleaseResultsDto,
  ReleaseResultsResponse,
  ResultDetail,
  ResultQuestion,
  ResultSummary,
  SubmissionAnswer,
  SubmissionDetail,
  SubmissionListResponse,
  SubmissionQueryDto,
} from '@quizforge/shared-types';
import { gradeQuestion } from './grading-engine';

interface SnapshotOption {
  id: string;
  text: string;
  isCorrect: boolean;
  order: number;
  explanation?: string | null;
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseOptions(raw: Prisma.JsonValue): SnapshotOption[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, index) => {
    const option =
      typeof item === 'object' && item !== null && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : {};

    return {
      id: String(option.id ?? `opt-${index}`),
      text: String(option.text ?? ''),
      isCorrect: Boolean(option.isCorrect),
      order: Number(option.order ?? index),
      explanation: typeof option.explanation === 'string' ? option.explanation : null,
    };
  });
}

function parseRubric(raw: Prisma.JsonValue): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function parseStringArray(raw: Prisma.JsonValue): string[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.map((item) => String(item));
}

@Injectable()
export class GradingService {
  constructor(private readonly prisma: PrismaService) {}

  // -------------------------------------------------------
  // Core: chấm điểm một attempt đã nộp
  // -------------------------------------------------------

  /**
   * Chấm toàn bộ câu trả lời của attempt trong transaction hiện tại.
   * Đảm bảo mọi snapshot đều có Answer row trước khi chấm.
   */
  async gradeSubmittedAttempt(
    tx: Prisma.TransactionClient,
    attemptId: string,
  ): Promise<{ status: AttemptStatus; score: number; needsManualReview: boolean }> {
    const attempt = await tx.attempt.findUnique({
      where: { id: attemptId },
      include: {
        answers: true,
        version: {
          include: {
            questionSnapshots: true,
          },
        },
      },
    });

    if (!attempt) {
      throw new NotFoundException('Không tìm thấy bài làm để chấm');
    }

    const snapshots = attempt.version.questionSnapshots;
    const existingSnapshotIds = new Set(attempt.answers.map((answer) => answer.snapshotId));
    const missingSnapshots = snapshots.filter((snapshot) => !existingSnapshotIds.has(snapshot.id));

    if (missingSnapshots.length > 0) {
      await tx.answer.createMany({
        data: missingSnapshots.map((snapshot) => ({
          attemptId,
          snapshotId: snapshot.id,
        })),
        skipDuplicates: true,
      });
    }

    const answers = await tx.answer.findMany({ where: { attemptId } });
    const snapshotMap = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]));
    const multipleChoiceScoring = attempt.version.multipleChoiceScoring ?? 'EXACT_MATCH';

    let totalScore = 0;
    let needsManualReview = false;

    for (const answer of answers) {
      const snapshot = snapshotMap.get(answer.snapshotId);
      if (!snapshot) continue;

      const rubric = parseRubric(snapshot.rubric);
      const options = parseOptions(snapshot.options);

      const result = gradeQuestion(
        {
          type: snapshot.type,
          points: snapshot.points,
          options,
          acceptedAnswers: Array.isArray(rubric?.acceptedAnswers)
            ? (rubric.acceptedAnswers as string[])
            : undefined,
          caseSensitive: Boolean(rubric?.caseSensitive),
          multipleChoiceScoring,
        },
        {
          selectedOptionIds: parseStringArray(answer.selectedOptionIds) ?? undefined,
          textAnswer: answer.textAnswer ?? undefined,
        },
      );

      if (result.needsManualReview) {
        needsManualReview = true;
      }

      totalScore += result.score;

      await tx.answer.update({
        where: { id: answer.id },
        data: {
          isAutoGraded: result.isAutoGraded,
          score: result.isAutoGraded ? result.score : null,
        },
      });

      if (result.isAutoGraded) {
        await tx.grade.upsert({
          where: { answerId: answer.id },
          update: {
            score: result.score,
            maxScore: snapshot.points,
            isOverride: false,
          },
          create: {
            answerId: answer.id,
            score: result.score,
            maxScore: snapshot.points,
            isOverride: false,
          },
        });
      }
    }

    const roundedScore = roundScore(totalScore);
    const now = new Date();
    const nextStatus: AttemptStatus = needsManualReview ? 'PENDING_REVIEW' : 'FINALIZED';

    await tx.attempt.update({
      where: { id: attemptId },
      data: {
        status: nextStatus,
        score: roundedScore,
        gradedAt: now,
        ...(needsManualReview ? {} : { finalizedAt: now }),
      },
    });

    if (needsManualReview) {
      return { status: nextStatus, score: roundedScore, needsManualReview: true };
    }

    if (attempt.version.releaseMode === 'ON_FINALIZATION') {
      await tx.attempt.update({
        where: { id: attemptId },
        data: { status: 'RELEASED', releasedAt: now },
      });
      return { status: 'RELEASED', score: roundedScore, needsManualReview: false };
    }

    if (attempt.version.releaseMode === 'AFTER_ALL_GRADED') {
      const releasedCount = await this.checkAndReleaseAllFinalized(tx, attempt.versionId);
      if (releasedCount > 0) {
        return { status: 'RELEASED', score: roundedScore, needsManualReview: false };
      }
    }

    return { status: 'FINALIZED', score: roundedScore, needsManualReview: false };
  }

  /**
   * Khi tất cả attempt của version đã finalize, release toàn bộ attempt FINALIZED.
   */
  private async checkAndReleaseAllFinalized(
    tx: Prisma.TransactionClient,
    versionId: string,
  ): Promise<number> {
    const pendingCount = await tx.attempt.count({
      where: {
        versionId,
        status: {
          in: ['IN_PROGRESS', 'SUBMITTED', 'AUTO_GRADED', 'PENDING_REVIEW'],
        },
      },
    });

    if (pendingCount > 0) return 0;

    const now = new Date();
    const released = await tx.attempt.updateMany({
      where: { versionId, status: 'FINALIZED' },
      data: { status: 'RELEASED', releasedAt: now },
    });

    return released.count;
  }

  // -------------------------------------------------------
  // Teacher: danh sách bài nộp
  // -------------------------------------------------------

  async getSubmissions(
    teacherId: string,
    testId: string,
    query: SubmissionQueryDto,
  ): Promise<SubmissionListResponse> {
    const test = await this.prisma.test.findUnique({
      where: { id: testId },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
    });

    if (!test) throw new NotFoundException('Không tìm thấy đề thi');
    if (test.authorId !== teacherId) {
      throw new ForbiddenException('Bạn không có quyền xem danh sách bài nộp này');
    }

    const latestVersion = test.versions[0];
    if (!latestVersion) {
      return { items: [], total: 0, page: query.page ?? 1, limit: query.limit ?? 20 };
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.AttemptWhereInput = {
      versionId: latestVersion.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            user: {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { email: { contains: query.q, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.attempt.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true } },
          answers: { select: { score: true, snapshotId: true } },
          version: { select: { questionSnapshots: { select: { id: true, type: true } } } },
        },
        orderBy: { submittedAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.attempt.count({ where }),
    ]);

    return {
      items: items.map((attempt) => {
        const manualTypes = new Set(['ESSAY', 'SHORT_ANSWER']);
        const pendingManualCount = attempt.version.questionSnapshots.filter((snapshot) => {
          if (!manualTypes.has(snapshot.type)) return false;
          const answer = attempt.answers.find((item) => item.snapshotId === snapshot.id);
          return !answer || answer.score == null;
        }).length;

        return {
          id: attempt.id,
          versionId: attempt.versionId,
          userId: attempt.userId,
          studentName: attempt.user.name,
          studentEmail: attempt.user.email,
          attemptNumber: attempt.attemptNumber,
          status: attempt.status,
          startedAt: attempt.startedAt.toISOString(),
          submittedAt: attempt.submittedAt?.toISOString() ?? null,
          gradedAt: attempt.gradedAt?.toISOString() ?? null,
          finalizedAt: attempt.finalizedAt?.toISOString() ?? null,
          releasedAt: attempt.releasedAt?.toISOString() ?? null,
          score:
            attempt.status === 'FINALIZED' || attempt.status === 'RELEASED'
              ? attempt.score
              : undefined,
          totalPoints: attempt.totalPoints,
          pendingManualCount,
        };
      }),
      total,
      page,
      limit,
    };
  }

  // -------------------------------------------------------
  // Teacher: chi tiết bài nộp
  // -------------------------------------------------------

  async getSubmissionDetail(
    teacherId: string,
    testId: string,
    attemptId: string,
  ): Promise<SubmissionDetail> {
    const test = await this.prisma.test.findUnique({ where: { id: testId } });
    if (!test) throw new NotFoundException('Không tìm thấy đề thi');
    if (test.authorId !== teacherId) {
      throw new ForbiddenException('Bạn không có quyền xem bài nộp này');
    }

    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        user: { select: { id: true, name: true, email: true } },
        answers: {
          include: {
            grade: { include: { grader: { select: { id: true, name: true } } } },
            gradingAudits: {
              include: { grader: { select: { id: true, name: true } } },
              orderBy: { createdAt: 'asc' },
            },
          },
        },
        version: {
          include: {
            questionSnapshots: { orderBy: { order: 'asc' } },
            test: { select: { id: true } },
          },
        },
        questionOrders: { orderBy: { assignedOrder: 'asc' } },
      },
    });

    if (!attempt) throw new NotFoundException('Không tìm thấy bài nộp');
    if (attempt.version.testId !== testId) {
      throw new ForbiddenException('Bài nộp không thuộc đề thi này');
    }

    const snapshotMap = new Map(attempt.version.questionSnapshots.map((item) => [item.id, item]));
    const orderMap = new Map(
      attempt.questionOrders.map((item) => [item.snapshotId, item.assignedOrder]),
    );

    const answers: SubmissionAnswer[] = attempt.answers.map((answer) => {
      const snapshot = snapshotMap.get(answer.snapshotId);
      const options = snapshot ? parseOptions(snapshot.options) : [];

      const auditTrail: GradingAuditEntry[] = answer.gradingAudits.map((audit) => ({
        id: audit.id,
        graderId: audit.graderId ?? null,
        graderName: audit.grader?.name ?? null,
        previousScore: audit.previousScore ?? null,
        newScore: audit.newScore,
        previousFeedback: audit.previousFeedback ?? null,
        newFeedback: audit.newFeedback ?? null,
        reason: audit.reason ?? null,
        createdAt: audit.createdAt.toISOString(),
      }));

      return {
        answerId: answer.id,
        snapshotId: answer.snapshotId,
        questionOrder: orderMap.get(answer.snapshotId) ?? snapshot?.order ?? 0,
        questionType: snapshot?.type ?? 'ESSAY',
        prompt: snapshot?.prompt ?? '',
        points: snapshot?.points ?? 0,
        options,
        explanation: snapshot?.explanation ?? null,
        selectedOptionIds: parseStringArray(answer.selectedOptionIds),
        textAnswer: answer.textAnswer ?? null,
        isAutoGraded: answer.isAutoGraded,
        score: answer.score ?? null,
        feedback: answer.feedback ?? null,
        auditTrail,
        rubric: snapshot ? parseRubric(snapshot.rubric) : null,
      };
    });

    return {
      id: attempt.id,
      versionId: attempt.versionId,
      userId: attempt.userId,
      studentName: attempt.user.name,
      studentEmail: attempt.user.email,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      gradedAt: attempt.gradedAt?.toISOString() ?? null,
      finalizedAt: attempt.finalizedAt?.toISOString() ?? null,
      releasedAt: attempt.releasedAt?.toISOString() ?? null,
      score: attempt.score ?? null,
      totalPoints: attempt.totalPoints,
      answers,
    };
  }

  // -------------------------------------------------------
  // Teacher: chấm thủ công một câu trả lời
  // -------------------------------------------------------

  async gradeAnswer(
    teacherId: string,
    answerId: string,
    dto: GradeAnswerDto,
  ): Promise<{ success: boolean; score: number }> {
    const answer = await this.prisma.answer.findUnique({
      where: { id: answerId },
      include: {
        attempt: {
          include: { version: { include: { test: true } } },
        },
        grade: true,
      },
    });

    if (!answer) throw new NotFoundException('Không tìm thấy câu trả lời');

    const test = answer.attempt.version.test;
    if (!test || test.authorId !== teacherId) {
      throw new ForbiddenException('Bạn không có quyền chấm điểm bài làm này');
    }

    if (answer.attempt.status === 'RELEASED') {
      throw new ConflictException('Không thể chỉnh sửa điểm sau khi kết quả đã được phát hành');
    }

    if (
      !['SUBMITTED', 'AUTO_GRADED', 'PENDING_REVIEW', 'FINALIZED'].includes(answer.attempt.status)
    ) {
      throw new BadRequestException('Bài làm chưa ở trạng thái có thể chấm điểm');
    }

    const snapshot = await this.prisma.testQuestionSnapshot.findUnique({
      where: { id: answer.snapshotId },
    });
    if (!snapshot) throw new NotFoundException('Không tìm thấy câu hỏi trong đề thi');

    const score = roundScore(dto.score);
    if (score > snapshot.points) {
      throw new BadRequestException(
        `Điểm chấm không được vượt quá điểm tối đa của câu hỏi (${snapshot.points})`,
      );
    }

    const hasPreviousGrade = answer.grade != null;
    const previousScore = answer.grade?.score ?? null;
    const previousFeedback = answer.grade?.feedback ?? null;
    const nextFeedback = dto.feedback ?? null;
    // Mọi chỉnh sửa trên điểm/nhận xét đã có đều cần lý do, kể cả chỉ đổi feedback.
    const isScoreChanged =
      hasPreviousGrade && Math.abs((previousScore ?? score) - score) > Number.EPSILON;
    const isFeedbackChanged = hasPreviousGrade && nextFeedback !== previousFeedback;

    if ((isScoreChanged || isFeedbackChanged) && !dto.reason?.trim()) {
      throw new BadRequestException('Cần nhập lý do khi chỉnh sửa điểm hoặc nhận xét đã chấm');
    }

    // No-op trên bài đã chấm: không ghi audit, không đụng trạng thái/mốc finalizedAt, gradedAt.
    // Chấm lần đầu (chưa có Grade) vẫn phải đi vào transaction để tạo điểm và audit.
    const hasChanges = !hasPreviousGrade || isScoreChanged || isFeedbackChanged;
    if (!hasChanges) {
      return { success: true, score };
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.answer.update({
        where: { id: answerId },
        data: {
          score,
          feedback: nextFeedback,
          isAutoGraded: false,
        },
      });

      await tx.grade.upsert({
        where: { answerId },
        update: {
          score,
          maxScore: snapshot.points,
          feedback: nextFeedback,
          graderId: teacherId,
          isOverride: previousScore !== null,
        },
        create: {
          answerId,
          score,
          maxScore: snapshot.points,
          feedback: nextFeedback,
          graderId: teacherId,
          isOverride: false,
        },
      });

      await tx.gradingAudit.create({
        data: {
          answerId,
          graderId: teacherId,
          previousScore,
          newScore: score,
          previousFeedback,
          newFeedback: nextFeedback,
          reason: dto.reason?.trim() || null,
        },
      });

      const allAnswers = await tx.answer.findMany({
        where: { attemptId: answer.attemptId },
        select: { score: true },
      });
      const totalScore = roundScore(allAnswers.reduce((sum, item) => sum + (item.score ?? 0), 0));

      // Chỉnh điểm/feedback có thay đổi sau khi finalize: mở lại bài (PENDING_REVIEW, xóa finalizedAt)
      // để điểm, trạng thái và mốc thời gian luôn nhất quán; phải finalize lại trước khi phát hành.
      // Trường hợp no-op đã return ở trên nên finalizedAt/gradedAt được giữ nguyên.
      const reopenUpdate =
        answer.attempt.status === 'FINALIZED'
          ? { status: 'PENDING_REVIEW' as const, finalizedAt: null }
          : {};

      await tx.attempt.update({
        where: { id: answer.attemptId },
        data: {
          score: totalScore,
          gradedAt: new Date(),
          ...reopenUpdate,
        },
      });
    });

    return { success: true, score };
  }

  // -------------------------------------------------------
  // Teacher: finalize một attempt
  // -------------------------------------------------------

  async finalizeAttempt(
    teacherId: string,
    testId: string,
    attemptId: string,
  ): Promise<FinalizeResponse> {
    const test = await this.prisma.test.findUnique({ where: { id: testId } });
    if (!test) throw new NotFoundException('Không tìm thấy đề thi');
    if (test.authorId !== teacherId) {
      throw new ForbiddenException('Bạn không có quyền finalize bài nộp này');
    }

    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        answers: { select: { score: true } },
        version: {
          include: { questionSnapshots: { select: { id: true } } },
        },
      },
    });
    if (!attempt) throw new NotFoundException('Không tìm thấy bài nộp');
    if (attempt.version.testId !== testId) {
      throw new ForbiddenException('Bài nộp không thuộc đề thi này');
    }

    if (attempt.status === 'RELEASED' || attempt.status === 'FINALIZED') {
      return {
        attemptId,
        status: attempt.status,
        finalizedAt: (attempt.finalizedAt ?? new Date()).toISOString(),
        releasedImmediately: attempt.status === 'RELEASED',
      };
    }

    if (!['PENDING_REVIEW', 'AUTO_GRADED'].includes(attempt.status)) {
      throw new BadRequestException(
        'Chỉ có thể finalize bài làm đang ở trạng thái PENDING_REVIEW hoặc AUTO_GRADED',
      );
    }

    if (
      attempt.answers.length < attempt.version.questionSnapshots.length ||
      attempt.answers.some((answer) => answer.score === null)
    ) {
      throw new BadRequestException('Còn câu hỏi chưa được chấm điểm, không thể finalize');
    }

    const now = new Date();
    let finalStatus: AttemptStatus = 'FINALIZED';
    let releasedImmediately = false;

    await this.prisma.$transaction(async (tx) => {
      await tx.attempt.update({
        where: { id: attemptId },
        data: { status: 'FINALIZED', finalizedAt: now },
      });

      if (attempt.version.releaseMode === 'ON_FINALIZATION') {
        await tx.attempt.update({
          where: { id: attemptId },
          data: { status: 'RELEASED', releasedAt: now },
        });
        finalStatus = 'RELEASED';
        releasedImmediately = true;
        return;
      }

      if (attempt.version.releaseMode === 'AFTER_ALL_GRADED') {
        const releasedCount = await this.checkAndReleaseAllFinalized(tx, attempt.versionId);
        if (releasedCount > 0) {
          finalStatus = 'RELEASED';
          releasedImmediately = true;
        }
      }
    });

    return {
      attemptId,
      status: finalStatus,
      finalizedAt: now.toISOString(),
      releasedImmediately,
    };
  }

  // -------------------------------------------------------
  // Teacher: release kết quả thủ công
  // -------------------------------------------------------

  async releaseResults(
    teacherId: string,
    testId: string,
    dto: ReleaseResultsDto,
  ): Promise<ReleaseResultsResponse> {
    const test = await this.prisma.test.findUnique({
      where: { id: testId },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
    });
    if (!test) throw new NotFoundException('Không tìm thấy đề thi');
    if (test.authorId !== teacherId) {
      throw new ForbiddenException('Bạn không có quyền phát hành kết quả');
    }

    const latestVersion = test.versions[0];
    if (!latestVersion) throw new BadRequestException('Đề thi chưa được xuất bản');
    if (latestVersion.releaseMode !== 'MANUAL') {
      throw new BadRequestException('Đề thi không sử dụng chế độ công bố thủ công');
    }

    const where: Prisma.AttemptWhereInput = {
      versionId: latestVersion.id,
      status: 'FINALIZED',
      ...(dto.attemptIds?.length ? { id: { in: dto.attemptIds } } : {}),
    };

    const now = new Date();
    const result = await this.prisma.attempt.updateMany({
      where,
      data: { status: 'RELEASED', releasedAt: now },
    });

    const totalRequested = dto.attemptIds?.length ?? 0;
    return {
      releasedCount: result.count,
      skippedCount: totalRequested > 0 ? totalRequested - result.count : 0,
    };
  }

  // -------------------------------------------------------
  // Student: kết quả đã công bố
  // -------------------------------------------------------

  async getMyResults(userId: string): Promise<ResultSummary[]> {
    const attempts = await this.prisma.attempt.findMany({
      where: { userId, status: 'RELEASED' },
      include: {
        version: {
          include: {
            test: { select: { title: true } },
          },
        },
      },
      orderBy: { releasedAt: 'desc' },
    });

    return attempts.map((attempt) => {
      const passScore = attempt.version.passScore;
      const score = attempt.score ?? 0;
      return {
        id: attempt.id,
        testTitle: attempt.version.title || attempt.version.test.title,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
        releasedAt: attempt.releasedAt?.toISOString() ?? null,
        score,
        totalPoints: attempt.totalPoints,
        passScore: passScore ?? null,
        passed: passScore !== null ? score >= passScore : null,
      };
    });
  }

  async getResultDetail(userId: string, attemptId: string): Promise<ResultDetail> {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        answers: true,
        version: {
          include: {
            test: { select: { title: true, instructions: true } },
            questionSnapshots: { orderBy: { order: 'asc' } },
          },
        },
        questionOrders: { orderBy: { assignedOrder: 'asc' } },
      },
    });

    if (!attempt) throw new NotFoundException('Không tìm thấy bài làm');
    if (attempt.userId !== userId) {
      throw new ForbiddenException('Bạn không có quyền xem kết quả này');
    }
    if (attempt.status !== 'RELEASED') {
      throw new BadRequestException('Kết quả chưa được phát hành');
    }

    const orderMap = new Map(
      attempt.questionOrders.map((item) => [item.snapshotId, item.assignedOrder]),
    );
    const answerMap = new Map(attempt.answers.map((item) => [item.snapshotId, item]));
    const orderedSnapshots = [...attempt.version.questionSnapshots].sort(
      (a, b) => (orderMap.get(a.id) ?? a.order) - (orderMap.get(b.id) ?? b.order),
    );

    const questions: ResultQuestion[] = orderedSnapshots.map((snapshot) => {
      const answer = answerMap.get(snapshot.id);
      const options = parseOptions(snapshot.options);

      return {
        snapshotId: snapshot.id,
        questionOrder: orderMap.get(snapshot.id) ?? snapshot.order,
        questionType: snapshot.type,
        prompt: snapshot.prompt,
        points: snapshot.points,
        options: options.map((option) => ({
          id: option.id,
          text: option.text,
          order: option.order,
          isCorrect: option.isCorrect,
          explanation: option.explanation ?? null,
        })),
        explanation: snapshot.explanation ?? null,
        rubric: parseRubric(snapshot.rubric),
        selectedOptionIds: answer ? parseStringArray(answer.selectedOptionIds) : null,
        textAnswer: answer?.textAnswer ?? null,
        score: answer?.score ?? null,
        feedback: answer?.feedback ?? null,
        isAutoGraded: answer?.isAutoGraded ?? false,
      };
    });

    const passScore = attempt.version.passScore;
    const score = attempt.score ?? 0;

    return {
      id: attempt.id,
      testTitle: attempt.version.title || attempt.version.test.title,
      instructions: attempt.version.test.instructions ?? null,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      releasedAt: attempt.releasedAt?.toISOString() ?? null,
      score,
      totalPoints: attempt.totalPoints,
      passScore: passScore ?? null,
      passed: passScore !== null ? score >= passScore : null,
      questions,
    };
  }
}
