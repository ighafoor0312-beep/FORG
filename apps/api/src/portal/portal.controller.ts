import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PortalService } from './portal.service.js';

/** The signed-in person's own programs, in every organization. */
@Controller('me/programs')
@UseGuards(SessionGuard)
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get()
  programs(@Req() req: AppRequest) {
    return this.portal.programs(req.auth!.userId);
  }
}
