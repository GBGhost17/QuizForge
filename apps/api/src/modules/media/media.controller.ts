import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { MediaUploadResponse, UserProfile } from '@quizforge/shared-types';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { MAX_MEDIA_BYTES } from './media-validation';
import { MediaService, type MediaAccess, type MediaUpload } from './media.service';

const imageUploadBody = {
  schema: {
    type: 'object',
    required: ['file'],
    properties: { file: { type: 'string', format: 'binary' } },
  },
};

// Multer rejects at its limit; allow exactly 5 MiB through to the byte validator.
const ImageFileInterceptor = FileInterceptor('file', {
  limits: { fileSize: MAX_MEDIA_BYTES + 1, fields: 0 },
});

@ApiTags('Media')
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post()
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @ApiBody(imageUploadBody)
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(ImageFileInterceptor)
  upload(
    @CurrentUser() user: UserProfile,
    @UploadedFile() file: MediaUpload | undefined,
  ): Promise<MediaUploadResponse> {
    return this.media.upload(user.id, file);
  }

  @Post('answer-attachments')
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @ApiBody(imageUploadBody)
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(ImageFileInterceptor)
  uploadAnswerImage(
    @CurrentUser('id') userId: string,
    @UploadedFile() file: MediaUpload | undefined,
  ): Promise<MediaUploadResponse> {
    return this.media.upload(userId, file, true);
  }

  @Get('answer-attachments/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  getAnswerImage(
    @CurrentUser('id') userId: string,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return this.stream(id, response, { kind: 'answer', viewerId: userId });
  }

  @Get(':id')
  get(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return this.stream(id, response, { kind: 'public' });
  }

  private async stream(
    id: string,
    response: Response,
    access: MediaAccess,
  ): Promise<StreamableFile> {
    const { buffer, mimeType } = await this.media.get(id, access);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader(
      'Cache-Control',
      access.kind === 'public' ? 'public, max-age=31536000, immutable' : 'private, no-store',
    );
    return new StreamableFile(buffer, { type: mimeType, length: buffer.length });
  }
}
