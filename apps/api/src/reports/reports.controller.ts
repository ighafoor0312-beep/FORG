import { Controller, Get, Header, Param, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { ReportsService } from './reports.service.js';

/** Program reports, for the program's managers (checked in the service). */
@Controller('o/:org/programs/:programId')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('report')
  @RequirePermission('read', 'Program')
  report(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.reports.report(req.tenant!, programId);
  }

  @Get('participants.csv')
  @Header('cache-control', 'no-store')
  @RequirePermission('read', 'Program')
  async csv(@Req() req: AppRequest, @Param('programId') programId: string, @Res() res: Response) {
    const { filename, body } = await this.reports.participantsCsv(req.tenant!, programId);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${filename}"`);
    res.send(body);
  }
}
