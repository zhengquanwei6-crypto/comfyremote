import { Module } from '@nestjs/common';

import { JobController } from './job.controller';
import { JobProcessor } from './job.processor';
import { JobQueue } from './job.queue';
import { JobService } from './job.service';

@Module({
  controllers: [JobController],
  providers: [JobQueue, JobService, JobProcessor],
  exports: [JobQueue, JobService],
})
export class JobModule {}
