import { Global, Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';

import { WorkflowAnalyzerService } from './workflow-analyzer.service';
import { WorkflowController } from './workflow.controller';
import { WorkflowPresetService } from './workflow-preset.service';
import { WorkflowService } from './workflow.service';

@Global()
@Module({
  imports: [AiModule],
  controllers: [WorkflowController],
  providers: [WorkflowService, WorkflowAnalyzerService, WorkflowPresetService],
  exports: [WorkflowService, WorkflowAnalyzerService, WorkflowPresetService],
})
export class WorkflowModule {}
