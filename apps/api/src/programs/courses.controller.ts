import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { CreateCourseInput, UpdateCourseInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { CoursesService } from './courses.service.js';

@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  @Get('programs/:programId/courses')
  @RequirePermission('read', 'Program')
  list(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.courses.list(req.tenant!, programId);
  }

  @Post('programs/:programId/courses')
  @RequirePermission('read', 'Program')
  create(@Req() req: AppRequest, @Param('programId') programId: string, @Body(new ZodPipe(CreateCourseInput)) body: CreateCourseInput) {
    return this.courses.create(req.tenant!, programId, body);
  }

  @Patch('courses/:id')
  @RequirePermission('read', 'Program')
  update(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(UpdateCourseInput)) body: UpdateCourseInput) {
    return this.courses.update(req.tenant!, id, body);
  }
}
