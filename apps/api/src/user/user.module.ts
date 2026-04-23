import { Global, Module } from '@nestjs/common';

import { JobModule } from '../jobs/job.module';
import { StatsModule } from '../stats/stats.module';
import { AdminController, AdminOpsController } from './admin.controller';
import { UserService } from './user.service';

@Global()
@Module({
  imports: [JobModule, StatsModule],
  controllers: [AdminController, AdminOpsController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
