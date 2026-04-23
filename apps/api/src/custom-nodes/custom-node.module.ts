import { Module } from '@nestjs/common';

import { MessageModule } from '../messages/message.module';
import {
  AdminCustomNodeController,
  CustomNodeController,
} from './custom-node.controller';
import { CustomNodeService } from './custom-node.service';

@Module({
  imports: [MessageModule],
  controllers: [CustomNodeController, AdminCustomNodeController],
  providers: [CustomNodeService],
  exports: [CustomNodeService],
})
export class CustomNodeModule {}
