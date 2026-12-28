import { Injectable, NotFoundException } from '@nestjs/common';
import type { ExamExportOptions, ExamExportSource } from '@quizforge/shared-types';
import { buildExamVariants, projectExamQuestion } from '@quizforge/validation';
import { TestsService } from '../tests/tests.service';
import { renderExamDocx } from './exam-docx';

@Injectable()
export class ExportsService {
  constructor(private readonly tests: TestsService) {}

  async getSource(
    userId: string,
    testId: string,
    mode: ExamExportOptions['mode'],
  ): Promise<ExamExportSource> {
    // findOne enforces ownership for both export formats before data is returned.
    const test = await this.tests.findOne(userId, testId);
    const version = test.versions?.[0];
    if (!version) throw new NotFoundException('Không tìm thấy phiên bản đề thi');

    return {
      testId: test.id,
      versionId: version.id,
      title: version.title,
      instructions: version.instructions,
      timeLimitMinutes: version.timeLimitMinutes,
      questionSnapshots: (version.questionSnapshots ?? []).map((question) =>
        projectExamQuestion(question, mode),
      ),
    };
  }

  async getDocx(userId: string, testId: string, options: ExamExportOptions): Promise<Buffer> {
    const source = await this.getSource(userId, testId, options.mode);
    return renderExamDocx(source, buildExamVariants(source, options));
  }
}
