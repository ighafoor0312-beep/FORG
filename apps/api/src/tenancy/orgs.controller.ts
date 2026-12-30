import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AddMemberInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from './tenant.guard.js';
import { OrgsService } from './orgs.service.js';

@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class OrgsController {
  constructor(private readonly orgs: OrgsService) {}

  @Get()
  @RequirePermission('read', 'Organization')
  details(@Req() req: AppRequest) {
    return this.orgs.details(req.tenant!);
  }

  @Get('members')
  @RequirePermission('read', 'Member')
  members(@Req() req: AppRequest) {
    return this.orgs.listMembers(req.tenant!);
  }

  @Post('members')
  @RequirePermission('create', 'Member')
  addMember(@Req() req: AppRequest, @Body(new ZodPipe(AddMemberInput)) body: AddMemberInput) {
    return this.orgs.addMember(req.tenant!, body);
  }

  @Delete('members/:userId')
  @HttpCode(204)
  @RequirePermission('delete', 'Member')
  async removeMember(@Req() req: AppRequest, @Param('userId', new ParseUUIDPipe()) userId: string) {
    await this.orgs.removeMember(req.tenant!, userId);
  }

  @Get('audit-logs')
  @RequirePermission('read', 'AuditLog')
  auditLogs(@Req() req: AppRequest, @Query('before') before?: string) {
    const date = before ? new Date(before) : undefined;
    if (date && Number.isNaN(date.getTime())) throw new BadRequestException({ detail: 'before must be an ISO date' });
    return this.orgs.auditLog(req.tenant!, date);
  }
}
