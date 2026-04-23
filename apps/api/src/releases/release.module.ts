import { Module } from '@nestjs/common';

import { ReleaseController } from './release.controller';
import { ReleasePublicController } from './release-public.controller';
import { ReleaseService } from './release.service';

@Module({
  controllers: [ReleaseController, ReleasePublicController],
  providers: [ReleaseService],
  exports: [ReleaseService],
})
export class ReleaseModule {}
