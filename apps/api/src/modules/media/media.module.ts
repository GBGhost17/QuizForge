import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { SupabaseMediaStorageService } from './supabase-media-storage.service';
import { LocalDiskMediaStorageService } from './local-disk-media-storage.service';
import { MEDIA_STORAGE } from './media-storage.interface';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';

@Module({
  imports: [AuthModule],
  controllers: [MediaController],
  providers: [
    MediaService,
    {
      provide: MEDIA_STORAGE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.get('MEDIA_STORAGE_DRIVER') === 'supabase'
          ? new SupabaseMediaStorageService(config)
          : new LocalDiskMediaStorageService(config),
    },
  ],
})
export class MediaModule {}
