import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { CertificatePrivacyInput, CompleteInput, RevokeCertificateInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { CompletionService } from './completion.service.js';

/** Staff routes. Who may decide is checked per program in the service. */
@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class CompletionController {
  constructor(private readonly completion: CompletionService) {}

  @Get('programs/:programId/completion')
  @RequirePermission('read', 'Program')
  overview(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.completion.overview(req.tenant!, programId);
  }

  @Post('enrollments/:id/complete')
  @HttpCode(200)
  @RequirePermission('read', 'Program')
  complete(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(CompleteInput)) body: CompleteInput) {
    return this.completion.complete(req.tenant!, id, body).then((certificate) => ({ certificate }));
  }

  @Post('enrollments/:id/certificate')
  @RequirePermission('read', 'Program')
  reissue(@Req() req: AppRequest, @Param('id') id: string) {
    return this.completion.reissue(req.tenant!, id);
  }

  @Post('certificates/:id/revoke')
  @HttpCode(200)
  @RequirePermission('read', 'Program')
  revoke(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(RevokeCertificateInput)) body: RevokeCertificateInput) {
    return this.completion.revoke(req.tenant!, id, body);
  }
}

/** The holder's own choice about their name on the public verification page. */
@Controller('public/o/:org/programs/:programId/certificate')
@UseGuards(SessionGuard)
export class MyCertificateController {
  constructor(private readonly completion: CompletionService) {}

  @Put()
  privacy(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string,
    @Body(new ZodPipe(CertificatePrivacyInput)) body: CertificatePrivacyInput) {
    return this.completion.setPrivacy(org, req.auth!, programId, body.showName);
  }
}

/** Anyone holding a code can check a certificate. Rate limited per address (see app.module). */
@Controller('public/certificates')
export class CertificateCheckController {
  constructor(private readonly completion: CompletionService) {}

  @Get(':code')
  check(@Param('code') code: string) {
    return this.completion.check(code);
  }
}
