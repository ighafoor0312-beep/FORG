import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ConsentTextInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { ConsentsService } from './consents.service.js';

/** The organization's consent texts. Every member may read them; owners and admins publish. */
@Controller('o/:org/consent-texts')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ConsentTextsController {
  constructor(private readonly consents: ConsentsService) {}

  @Get()
  @RequirePermission('read', 'Organization')
  list(@Req() req: AppRequest) {
    return this.consents.texts(req.tenant!);
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('update', 'Organization')
  publish(@Req() req: AppRequest, @Body(new ZodPipe(ConsentTextInput)) body: ConsentTextInput) {
    return this.consents.publish(req.tenant!, body);
  }
}
