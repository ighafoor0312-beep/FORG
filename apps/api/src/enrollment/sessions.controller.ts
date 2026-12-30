import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AttendanceInput, CreateSessionInput, UpdateSessionInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { SessionsService } from './sessions.service.js';

/** Staff routes. Which cohorts the caller may see or record in is checked per cohort in the service. */
@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get('cohorts/:cohortId/class-sessions')
  @RequirePermission('read', 'Program')
  list(@Req() req: AppRequest, @Param('cohortId') cohortId: string) {
    return this.sessions.list(req.tenant!, cohortId);
  }

  @Post('cohorts/:cohortId/class-sessions')
  @RequirePermission('read', 'Program')
  create(@Req() req: AppRequest, @Param('cohortId') cohortId: string, @Body(new ZodPipe(CreateSessionInput)) body: CreateSessionInput) {
    return this.sessions.create(req.tenant!, cohortId, body);
  }

  @Get('class-sessions/:id')
  @RequirePermission('read', 'Program')
  get(@Req() req: AppRequest, @Param('id') id: string) {
    return this.sessions.get(req.tenant!, id);
  }

  @Patch('class-sessions/:id')
  @RequirePermission('read', 'Program')
  update(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(UpdateSessionInput)) body: UpdateSessionInput) {
    return this.sessions.update(req.tenant!, id, body);
  }

  @Put('class-sessions/:id/attendance')
  @HttpCode(200)
  @RequirePermission('read', 'Program')
  attendance(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(AttendanceInput)) body: AttendanceInput) {
    return this.sessions.recordAttendance(req.tenant!, id, body);
  }
}
