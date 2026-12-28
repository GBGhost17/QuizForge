import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { DEFAULT_EXAM_EXPORT_OPTIONS, ExamExportQuerySchema } from '@quizforge/validation';
import { CurrentUser } from '../auth/decorators';
import { JwtAuthGuard } from '../auth/guards';
import { ExportsService } from './exports.service';

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

@ApiTags('tests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('tests/:id/export')
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  @Get('source')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Lấy dữ liệu in đề cho chủ sở hữu' })
  @ApiQuery({ name: 'mode', enum: ['student', 'teacher'], required: false })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  getSource(
    @CurrentUser('id') userId: string,
    @Param('id') testId: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.exports.getSource(userId, testId, this.parseQuery(query).mode);
  }

  @Get('docx')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Xuất các mã đề sang DOCX cho chủ sở hữu' })
  @ApiQuery({ name: 'mode', enum: ['student', 'teacher'], required: false })
  @ApiQuery({ name: 'variantCount', type: Number, required: false })
  @ApiQuery({ name: 'startCode', type: Number, required: false })
  @ApiQuery({ name: 'shuffleQuestions', type: Boolean, required: false })
  @ApiQuery({ name: 'shuffleOptions', type: Boolean, required: false })
  @ApiQuery({ name: 'seed', type: String, required: false })
  @ApiProduces(DOCX_TYPE)
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  async getDocx(
    @CurrentUser('id') userId: string,
    @Param('id') testId: string,
    @Query() query: Record<string, unknown>,
  ) {
    const options = this.parseQuery(query);
    const buffer = await this.exports.getDocx(userId, testId, options);
    return new StreamableFile(buffer, {
      type: DOCX_TYPE,
      disposition: `attachment; filename="de-thi-${options.mode}-${options.startCode ?? DEFAULT_EXAM_EXPORT_OPTIONS.startCode}.docx"`,
      length: buffer.length,
    });
  }

  private parseQuery(query: Record<string, unknown>) {
    const result = ExamExportQuerySchema.safeParse(query);
    if (!result.success) {
      throw new BadRequestException(
        `Tùy chọn xuất đề không hợp lệ: ${result.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
      );
    }
    return result.data;
  }
}
