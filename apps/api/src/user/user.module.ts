import { Global, Module } from '@nestjs/common';

import { AdminController } from './admin.controller';
import { UserService } from './user.service';

@Global()
@Module({
  controllers: [AdminController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
