import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ProgressInput, ReviewProgressInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { ProgressService } from './progress.service.js';

/** Staff routes. Which participants the caller may see is checked in the service. */
@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get('cohorts/:cohortId/progress')
  @RequirePermission('read', 'Program')
  cohort(@Req() req: AppRequest, @Param('cohortId') cohortId: string) {
    return this.progress.cohort(req.tenant!, cohortId);
  }

  @Get('enrollments/:id/progress')
  @RequirePermission('read', 'Program')
  participant(@Req() req: AppRequest, @Param('id') id: string) {
    return this.progress.participant(req.tenant!, id);
  }

  @Post('enrollments/:id/progress')
  @RequirePermission('read', 'Program')
  record(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(ProgressInput)) body: ProgressInput) {
    return this.progress.record(req.tenant!, id, body);
  }

  @Post('progress/:id/review')
  @HttpCode(200)
  @RequirePermission('read', 'Program')
  review(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(ReviewProgressInput)) body: ReviewProgressInput) {
    return this.progress.review(req.tenant!, id, body);
  }
}

/** A participant's own submissions. Any signed-in user; the service finds their enrollment. */
@Controller('public/o/:org/programs/:programId/progress')
@UseGuards(SessionGuard)
export class MyProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Post()
  submit(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string,
    @Body(new ZodPipe(ProgressInput)) body: ProgressInput) {
    return this.progress.submit(org, req.auth!, programId, body);
  }
}
