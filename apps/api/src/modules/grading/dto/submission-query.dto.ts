import { ApiPropertyOptional } from '@nestjs/swagger';
import { AttemptStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class SubmissionQueryDto {
  @ApiPropertyOptional({ enum: AttemptStatus, description: 'Lọc theo trạng thái bài nộp' })
  @IsOptional()
  @IsEnum(AttemptStatus, { message: 'Trạng thái bài nộp không hợp lệ' })
  status?: AttemptStatus;

  @ApiPropertyOptional({ description: 'Tìm theo tên hoặc email học sinh' })
  @IsOptional()
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi ký tự' })
  q?: string;

  @ApiPropertyOptional({ example: 1, description: 'Số thứ tự trang', default: 1 })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? parseInt(value, 10) : 1))
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page tối thiểu là 1' })
  page: number = 1;

  @ApiPropertyOptional({ example: 20, description: 'Số bản ghi mỗi trang', default: 20 })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? parseInt(value, 10) : 20))
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(100, { message: 'limit tối đa là 100' })
  limit: number = 20;
}
