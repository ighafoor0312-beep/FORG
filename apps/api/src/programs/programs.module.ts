import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AuditService } from '../audit/index.js';
import { PermissionGuard } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { ProgramsController } from './programs.controller.js';
import { PublicProgramsController } from './public-programs.controller.js';
import { ProgramsService } from './programs.service.js';
import { CohortsController } from './cohorts.controller.js';
import { CohortsService } from './cohorts.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [ProgramsController, PublicProgramsController, CohortsController],
  providers: [ProgramsService, CohortsService, TenantGuard, PermissionGuard, AuditService],
})
export class ProgramsModule {}
