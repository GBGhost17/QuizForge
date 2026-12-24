import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional, IsUUID } from 'class-validator';

export class ReleaseResultsDto {
  @ApiPropertyOptional({
    description: 'Danh sách attempt cần công bố. Bỏ trống để công bố toàn bộ attempt đã finalize.',
    type: [String],
  })
  @IsOptional()
  @IsArray({ message: 'attemptIds phải là mảng' })
  @IsUUID('4', { each: true, message: 'ID bài làm không hợp lệ' })
  attemptIds?: string[];
}
