import { Global, Module } from '@nestjs/common';

import { AiEnhancementService } from './ai-enhancement.service';
import { AiController } from './ai.controller';
import { LlmService } from './llm.service';

@Global()
@Module({
  controllers: [AiController],
  providers: [LlmService, AiEnhancementService],
  exports: [LlmService, AiEnhancementService],
})
export class AiModule {}
