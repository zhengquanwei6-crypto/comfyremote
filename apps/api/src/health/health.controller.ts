import { Controller, Get } from '@nestjs/common';

import { Public } from '../auth/auth.decorators';

export interface HealthStatus {
  status: 'ok';
  timestamp: string;
  uptime: number;
}

@Public()
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthStatus {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    };
  }
}
