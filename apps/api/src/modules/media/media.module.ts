import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LocalDiskMediaStorageService } from './local-disk-media-storage.service';
import { MEDIA_STORAGE } from './media-storage.interface';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';

@Module({
  imports: [AuthModule],
  controllers: [MediaController],
  providers: [MediaService, { provide: MEDIA_STORAGE, useClass: LocalDiskMediaStorageService }],
})
export class MediaModule {}
