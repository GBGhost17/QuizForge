import { Module } from '@nestjs/common';
import { GradingModule } from '../grading/grading.module';
import { ResultsController } from './results.controller';

@Module({
  imports: [GradingModule],
  controllers: [ResultsController],
})
export class ResultsModule {}
