import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AnswersController } from './answers.controller';
import { GradingController } from './grading.controller';
import { GradingService } from './grading.service';

@Module({
  imports: [PrismaModule],
  controllers: [GradingController, AnswersController],
  providers: [GradingService],
  exports: [GradingService],
})
export class GradingModule {}
