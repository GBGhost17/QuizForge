import { Module } from '@nestjs/common';
import { TestsModule } from '../tests/tests.module';
import { ExportsController } from './exports.controller';
import { ExportsService } from './exports.service';

@Module({
  imports: [TestsModule],
  controllers: [ExportsController],
  providers: [ExportsService],
})
export class ExportsModule {}
