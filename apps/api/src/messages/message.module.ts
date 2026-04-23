import { Module } from '@nestjs/common';

import { AdminMessageController, MessageController } from './message.controller';
import { MessageService } from './message.service';

@Module({
  controllers: [MessageController, AdminMessageController],
  providers: [MessageService],
  exports: [MessageService],
})
export class MessageModule {}
