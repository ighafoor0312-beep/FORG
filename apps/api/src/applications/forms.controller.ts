import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { SaveFormInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { FormsService } from './forms.service.js';

@Controller('o/:org/programs/:programId/form')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class FormsController {
  constructor(private readonly forms: FormsService) {}

  @Get()
  @RequirePermission('read', 'Program')
  get(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.forms.get(req.tenant!, programId);
  }

  /** "Own programs" is checked per program in the service. */
  @Put()
  @RequirePermission('read', 'Program')
  save(@Req() req: AppRequest, @Param('programId') programId: string, @Body(new ZodPipe(SaveFormInput)) body: SaveFormInput) {
    return this.forms.save(req.tenant!, programId, body);
  }
}
