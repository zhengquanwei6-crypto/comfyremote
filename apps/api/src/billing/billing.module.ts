import { Module } from '@nestjs/common';

import { MessageModule } from '../messages/message.module';

import {
  AdminBillingController,
  AdminBillingOrdersController,
  BillingController,
} from './billing.controller';
import { BillingService } from './billing.service';

@Module({
  imports: [MessageModule],
  controllers: [
    BillingController,
    AdminBillingController,
    AdminBillingOrdersController,
  ],
  providers: [BillingService],
  exports: [BillingService],
})
export class BillingModule {}
