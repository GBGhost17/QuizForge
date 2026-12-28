import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { QuestionBanksModule } from './modules/question-banks/question-banks.module';
import { QuestionsModule } from './modules/questions/questions.module';
import { ImportsModule } from './modules/imports/imports.module';
import { MediaModule } from './modules/media/media.module';
import { TestsModule } from './modules/tests/tests.module';
import { ExportsModule } from './modules/exports/exports.module';
import { AttemptsModule } from './modules/attempts/attempts.module';
import { GradingModule } from './modules/grading/grading.module';
import { ResultsModule } from './modules/results/results.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    QuestionBanksModule,
    QuestionsModule,
    ImportsModule,
    MediaModule,
    TestsModule,
    ExportsModule,
    GradingModule,
    ResultsModule,
    AttemptsModule,
  ],
})
export class AppModule {}
