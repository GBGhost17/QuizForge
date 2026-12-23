import { Body, Controller, HttpCode, HttpStatus, Param, Patch, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { GradingService } from './grading.service';
import { GradeAnswerDto } from './dto';
import { CurrentUser } from '../auth/decorators';
import { JwtAuthGuard } from '../auth/guards';

@ApiTags('grading')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('answers')
export class AnswersController {
  constructor(private readonly gradingService: GradingService) {}

  @Patch(':answerId/grade')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Chấm điểm thủ công một câu trả lời' })
  @ApiOkResponse({ description: 'Chấm điểm thành công' })
  @ApiUnauthorizedResponse({ description: 'Chưa xác thực' })
  async gradeAnswer(
    @CurrentUser('id') teacherId: string,
    @Param('answerId') answerId: string,
    @Body() dto: GradeAnswerDto,
  ): Promise<{ success: boolean; score: number }> {
    return this.gradingService.gradeAnswer(teacherId, answerId, dto);
  }
}
