import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';

import { CleanupService } from './cleanup.service';

@Module({
  imports: [PrismaModule, StorageModule],
  providers: [CleanupService],
})
export class TasksModule {}
