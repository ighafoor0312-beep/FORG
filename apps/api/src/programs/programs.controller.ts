import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { CreateProgramInput, UpdateProgramInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { ProgramsService } from './programs.service.js';

/** Staff routes. "Own programs" checks for updates happen in the service, per program. */
@Controller('o/:org/programs')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  @Get()
  @RequirePermission('read', 'Program')
  list(@Req() req: AppRequest) {
    return this.programs.list(req.tenant!);
  }

  @Post()
  @RequirePermission('create', 'Program')
  create(@Req() req: AppRequest, @Body(new ZodPipe(CreateProgramInput)) body: CreateProgramInput) {
    return this.programs.create(req.tenant!, body);
  }

  @Get(':id')
  @RequirePermission('read', 'Program')
  get(@Req() req: AppRequest, @Param('id') id: string) {
    return this.programs.get(req.tenant!, id);
  }

  @Patch(':id')
  @RequirePermission('read', 'Program')
  update(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(UpdateProgramInput)) body: UpdateProgramInput) {
    return this.programs.update(req.tenant!, id, body);
  }
}
