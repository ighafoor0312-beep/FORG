import { Controller, Get, Param } from '@nestjs/common';
import { ProgramsService } from './programs.service.js';

/** No session. Only published programs, and only the fields in PublicProgramView. */
@Controller('public/o/:org/programs')
export class PublicProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  @Get()
  list(@Param('org') org: string) {
    return this.programs.listPublic(org);
  }

  @Get(':id')
  get(@Param('org') org: string, @Param('id') id: string) {
    return this.programs.getPublic(org, id);
  }
}
