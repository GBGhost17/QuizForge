import { Module } from '@nestjs/common';
import { AttemptsController } from './attempts.controller';
import { SessionsJoinController } from './sessions-join.controller';
import { AttemptsService } from './attempts.service';
import { AttemptExpirationWorker } from './attempt-expiration.worker';
import { GradingModule } from '../grading/grading.module';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [PrismaModule, GradingModule],
  controllers: [AttemptsController, SessionsJoinController],
  providers: [AttemptsService, AttemptExpirationWorker],
  exports: [AttemptsService],
})
export class AttemptsModule {}
