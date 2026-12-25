import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { GradingService } from '../grading/grading.service';
import { CurrentUser } from '../auth/decorators';
import { JwtAuthGuard } from '../auth/guards';
import type { ResultDetail, ResultSummary } from '@quizforge/shared-types';

@ApiTags('results')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('results')
export class ResultsController {
  constructor(private readonly gradingService: GradingService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách kết quả đã công bố của học sinh' })
  @ApiOkResponse({ description: 'Danh sách kết quả' })
  @ApiUnauthorizedResponse({ description: 'Chưa xác thực' })
  async getMyResults(@CurrentUser('id') userId: string): Promise<ResultSummary[]> {
    return this.gradingService.getMyResults(userId);
  }

  @Get(':attemptId')
  @ApiOperation({ summary: 'Lấy chi tiết kết quả đã công bố của học sinh' })
  @ApiOkResponse({ description: 'Chi tiết kết quả' })
  @ApiUnauthorizedResponse({ description: 'Chưa xác thực' })
  @ApiForbiddenResponse({ description: 'Kết quả chưa được phát hành hoặc không có quyền xem' })
  async getResultDetail(
    @CurrentUser('id') userId: string,
    @Param('attemptId') attemptId: string,
  ): Promise<ResultDetail> {
    return this.gradingService.getResultDetail(userId, attemptId);
  }
}
