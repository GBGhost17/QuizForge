import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class GradeAnswerDto {
  @ApiProperty({ example: 7.5, description: 'Điểm chấm cho câu trả lời' })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Điểm phải là số với tối đa 2 chữ số thập phân' })
  @Min(0, { message: 'Điểm không được âm' })
  @Max(10000, { message: 'Điểm không được vượt quá 10000' })
  score!: number;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'Trình bày rõ ràng, đủ ý',
    description: 'Nhận xét cho học sinh. Bỏ qua để giữ nguyên, gửi null để xóa.',
  })
  @IsOptional()
  @IsString({ message: 'Nhận xét phải là chuỗi ký tự' })
  @MaxLength(2000, { message: 'Nhận xét không được vượt quá 2000 ký tự' })
  feedback?: string | null;

  @ApiPropertyOptional({
    example: 'Điều chỉnh sau khi rà soát rubric',
    description: 'Lý do bắt buộc khi thay đổi điểm hoặc nhận xét đã chấm',
  })
  @IsOptional()
  @IsString({ message: 'Lý do phải là chuỗi ký tự' })
  @MaxLength(1000, { message: 'Lý do không được vượt quá 1000 ký tự' })
  reason?: string;
}
