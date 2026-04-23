import { Controller, Get, Query } from '@nestjs/common';

import {
  listInviteReferralsQuerySchema,
  type InviteOverview,
  type ListInviteReferralsQuery,
  type ListInviteReferralsResponse,
  type Me,
} from '@comfyremote/shared';

import { CurrentUser } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { InviteService } from './invite.service';

@Controller('invites')
export class InviteController {
  constructor(private readonly invites: InviteService) {}

  @Get('me')
  getOverview(@CurrentUser() user: Me): Promise<InviteOverview> {
    return this.invites.getOverview(user.id);
  }

  @Get('referrals')
  listReferrals(
    @CurrentUser() user: Me,
    @Query(new ZodValidationPipe(listInviteReferralsQuerySchema))
    query: ListInviteReferralsQuery,
  ): Promise<ListInviteReferralsResponse> {
    return this.invites.listReferrals(user.id, query);
  }
}
