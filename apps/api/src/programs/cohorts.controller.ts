import { Body, Controller, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { CohortStaffInput, CreateCohortInput, UpdateCohortInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { CohortsService } from './cohorts.service.js';

/** Staff routes. Which cohorts the caller may see or change is checked per cohort in the service. */
@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class CohortsController {
  constructor(private readonly cohorts: CohortsService) {}

  @Get('programs/:programId/cohorts')
  @RequirePermission('read', 'Program')
  list(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.cohorts.list(req.tenant!, programId);
  }

  @Post('programs/:programId/cohorts')
  @RequirePermission('read', 'Program')
  create(@Req() req: AppRequest, @Param('programId') programId: string, @Body(new ZodPipe(CreateCohortInput)) body: CreateCohortInput) {
    return this.cohorts.create(req.tenant!, programId, body);
  }

  @Patch('cohorts/:id')
  @RequirePermission('read', 'Program')
  update(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(UpdateCohortInput)) body: UpdateCohortInput) {
    return this.cohorts.update(req.tenant!, id, body);
  }

  @Put('cohorts/:id/staff')
  @RequirePermission('read', 'Program')
  setStaff(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(CohortStaffInput)) body: CohortStaffInput) {
    return this.cohorts.setStaff(req.tenant!, id, body);
  }
}
