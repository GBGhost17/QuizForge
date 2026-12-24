import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { GradingService } from './grading.service';
import { ReleaseResultsDto, SubmissionQueryDto } from './dto';
import { CurrentUser } from '../auth/decorators';
import { JwtAuthGuard } from '../auth/guards';
import type {
  FinalizeResponse,
  ReleaseResultsResponse,
  SubmissionDetail,
  SubmissionListResponse,
} from '@quizforge/shared-types';

@ApiTags('grading')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('tests')
export class GradingController {
  constructor(private readonly gradingService: GradingService) {}

  @Get(':testId/submissions')
  @ApiOperation({ summary: 'Lấy danh sách bài nộp của đề thi (giáo viên sở hữu)' })
  @ApiOkResponse({ description: 'Danh sách bài nộp' })
  @ApiUnauthorizedResponse({ description: 'Chưa xác thực' })
  async getSubmissions(
    @CurrentUser('id') teacherId: string,
    @Param('testId') testId: string,
    @Query() query: SubmissionQueryDto,
  ): Promise<SubmissionListResponse> {
    return this.gradingService.getSubmissions(teacherId, testId, query);
  }

  @Get(':testId/submissions/:attemptId')
  @ApiOperation({ summary: 'Lấy chi tiết bài nộp kèm đáp án và rubric (giáo viên sở hữu)' })
  @ApiOkResponse({ description: 'Chi tiết bài nộp' })
  @ApiUnauthorizedResponse({ description: 'Chưa xác thực' })
  async getSubmissionDetail(
    @CurrentUser('id') teacherId: string,
    @Param('testId') testId: string,
    @Param('attemptId') attemptId: string,
  ): Promise<SubmissionDetail> {
    return this.gradingService.getSubmissionDetail(teacherId, testId, attemptId);
  }

  @Post(':testId/submissions/:attemptId/finalize')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Chốt kết quả một bài nộp sau khi đã chấm đủ câu' })
  @ApiOkResponse({ description: 'Kết quả finalize' })
  @ApiUnauthorizedResponse({ description: 'Chưa xác thực' })
  async finalizeAttempt(
    @CurrentUser('id') teacherId: string,
    @Param('testId') testId: string,
    @Param('attemptId') attemptId: string,
  ): Promise<FinalizeResponse> {
    return this.gradingService.finalizeAttempt(teacherId, testId, attemptId);
  }

  @Post(':testId/release')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Công bố kết quả thủ công cho các bài đã finalize' })
  @ApiOkResponse({ description: 'Số bài đã công bố' })
  @ApiUnauthorizedResponse({ description: 'Chưa xác thực' })
  async releaseResults(
    @CurrentUser('id') teacherId: string,
    @Param('testId') testId: string,
    @Body() dto: ReleaseResultsDto,
  ): Promise<ReleaseResultsResponse> {
    return this.gradingService.releaseResults(teacherId, testId, dto);
  }
}
