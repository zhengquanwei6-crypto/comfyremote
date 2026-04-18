import { Global, Module } from '@nestjs/common';

import { WorkflowAnalyzerService } from './workflow-analyzer.service';
import { WorkflowController } from './workflow.controller';
import { WorkflowService } from './workflow.service';

@Global()
@Module({
  controllers: [WorkflowController],
  providers: [WorkflowService, WorkflowAnalyzerService],
  exports: [WorkflowService, WorkflowAnalyzerService],
})
export class WorkflowModule {}
