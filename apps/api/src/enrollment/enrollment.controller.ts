import { Body, Controller, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { MoveEnrollmentInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { EnrollmentService } from './enrollment.service.js';

/** Staff routes. Who sees which participants is decided per cohort in the service. */
@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class EnrollmentController {
  constructor(private readonly enrollment: EnrollmentService) {}

  @Get('programs/:programId/enrollments')
  @RequirePermission('read', 'Program')
  roster(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.enrollment.roster(req.tenant!, programId);
  }

  @Patch('enrollments/:id')
  @RequirePermission('read', 'Program')
  move(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(MoveEnrollmentInput)) body: MoveEnrollmentInput) {
    return this.enrollment.move(req.tenant!, id, body);
  }
}
