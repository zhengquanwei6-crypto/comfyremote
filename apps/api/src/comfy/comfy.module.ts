import { Global, Module } from '@nestjs/common';

import { ComfyGateway } from './comfy.gateway';

@Global()
@Module({
  providers: [ComfyGateway],
  exports: [ComfyGateway],
})
export class ComfyModule {}
