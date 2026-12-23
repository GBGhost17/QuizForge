import { Module } from '@nestjs/common';
import { TestsController } from './tests.controller';
import { TestsService } from './tests.service';
import { PrismaModule } from '../../prisma/prisma.module';
import { GradingModule } from '../grading/grading.module';

@Module({
  imports: [PrismaModule, GradingModule],
  controllers: [TestsController],
  providers: [TestsService],
  exports: [TestsService],
})
export class TestsModule {}
