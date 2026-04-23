import { Module } from '@nestjs/common';

import {
  AdminAnnouncementController,
  AnnouncementController,
} from './announcement.controller';
import { AnnouncementService } from './announcement.service';

@Module({
  controllers: [AnnouncementController, AdminAnnouncementController],
  providers: [AnnouncementService],
  exports: [AnnouncementService],
})
export class AnnouncementModule {}
