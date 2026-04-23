import { Controller, Get } from '@nestjs/common';
import type { Me } from '@comfyremote/shared';

import { CurrentUser } from '../auth/auth.decorators';
import { StatsService } from './stats.service';

export interface UserStats {
  totalJobs: number;
  succeededJobs: number;
  failedJobs: number;
  cancelledJobs: number;
  runningJobs: number;
  queuedJobs: number;
  successRate: number;
}

@Controller('stats')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get('me')
  async myStats(@CurrentUser() user: Me): Promise<UserStats> {
    return this.stats.getUserStats(user.id);
  }
}
