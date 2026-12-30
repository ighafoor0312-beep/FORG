import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import {
  AcceptOfferInput, ApplicationInput, AssignReviewersInput, ConsentPurpose, DecisionInput, GrantConsentInput, Locale,
  ReleaseInput, ReviewInput, ReviewSettingsInput,
} from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';
import { PermissionGuard, RequirePermission } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { ApplyService } from './apply.service.js';
import { StaffApplicationsService } from './staff-applications.service.js';
import { ReviewsService } from './reviews.service.js';
import { DecisionsService } from './decisions.service.js';

/** The signed-in person's own application. Any signed-in user may apply; no membership needed. */
@Controller('public/o/:org/programs/:programId/application')
@UseGuards(SessionGuard)
export class MyApplicationController {
  constructor(private readonly apply: ApplyService) {}

  @Get()
  get(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string) {
    return this.apply.get(org, req.auth!, programId);
  }

  @Put()
  save(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string,
    @Body(new ZodPipe(ApplicationInput)) body: ApplicationInput) {
    return this.apply.saveDraft(org, req.auth!, programId, body);
  }

  @Post('submit')
  @HttpCode(200)
  submit(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string,
    @Body(new ZodPipe(ApplicationInput)) body: ApplicationInput) {
    return this.apply.submit(org, req.auth!, programId, body);
  }

  @Post('offer/accept')
  @HttpCode(200)
  accept(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string,
    @Body(new ZodPipe(AcceptOfferInput.extend({ locale: Locale.default('en') }))) body: AcceptOfferInput & { locale: Locale }) {
    return this.apply.respond(org, req.auth!, programId, 'accepted', { textId: body.consentTextId, locale: body.locale });
  }

  @Post('consents/:purpose')
  @HttpCode(200)
  grantConsent(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string,
    @Param('purpose', new ZodPipe(ConsentPurpose)) purpose: ConsentPurpose,
    @Body(new ZodPipe(GrantConsentInput)) body: GrantConsentInput) {
    return this.apply.grantConsent(org, req.auth!, programId, purpose, body.textId, body.locale);
  }

  @Post('consents/:purpose/withdraw')
  @HttpCode(200)
  withdrawConsent(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string,
    @Param('purpose', new ZodPipe(ConsentPurpose)) purpose: ConsentPurpose) {
    return this.apply.withdrawConsent(org, req.auth!, programId, purpose);
  }

  @Post('offer/decline')
  @HttpCode(200)
  decline(@Req() req: AppRequest, @Param('org') org: string, @Param('programId') programId: string) {
    return this.apply.respond(org, req.auth!, programId, 'declined');
  }
}

@Controller('o/:org/programs/:programId/applications')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class StaffApplicationsController {
  constructor(private readonly staff: StaffApplicationsService) {}

  /** "Own programs" is checked per program in the service. */
  @Get()
  @RequirePermission('read', 'Program')
  list(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.staff.list(req.tenant!, programId);
  }
}

/** Review settings of a program: the rubric and blind review. */
@Controller('o/:org/programs/:programId/review-settings')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ReviewSettingsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @RequirePermission('read', 'Program')
  get(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.reviews.getSettings(req.tenant!, programId);
  }

  /** "Own programs" is checked per program in the service. */
  @Put()
  @RequirePermission('read', 'Program')
  save(@Req() req: AppRequest, @Param('programId') programId: string, @Body(new ZodPipe(ReviewSettingsInput)) body: ReviewSettingsInput) {
    return this.reviews.saveSettings(req.tenant!, programId, body);
  }
}

/**
 * One application, for its program's managers and its assigned reviewers. Who may do
 * what is decided per application in the service (relationship rules).
 */
@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('applications/:id')
  @RequirePermission('read', 'Program')
  detail(@Req() req: AppRequest, @Param('id') id: string) {
    return this.reviews.detail(req.tenant!, id);
  }

  @Post('applications/:id/assign-reviewers')
  @HttpCode(200)
  @RequirePermission('read', 'Program')
  assign(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(AssignReviewersInput)) body: AssignReviewersInput) {
    return this.reviews.assign(req.tenant!, id, body);
  }

  @Post('applications/:id/reviews')
  @HttpCode(200)
  @RequirePermission('read', 'Program')
  review(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(ReviewInput)) body: ReviewInput) {
    return this.reviews.review(req.tenant!, id, body);
  }

  @Get('my-reviews')
  @RequirePermission('read', 'Program')
  mine(@Req() req: AppRequest) {
    return this.reviews.mine(req.tenant!);
  }
}

/** Recording decisions and releasing them (architecture document, "Selection"). */
@Controller('o/:org')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class DecisionsController {
  constructor(private readonly decisions: DecisionsService) {}

  @Post('applications/:id/decision')
  @HttpCode(200)
  @RequirePermission('read', 'Program')
  decide(@Req() req: AppRequest, @Param('id') id: string, @Body(new ZodPipe(DecisionInput)) body: DecisionInput) {
    return this.decisions.decide(req.tenant!, id, body);
  }

  @Get('programs/:programId/selection')
  @RequirePermission('read', 'Program')
  summary(@Req() req: AppRequest, @Param('programId') programId: string) {
    return this.decisions.summary(req.tenant!, programId);
  }

  /** Sends every unreleased decision in one go. */
  @Post('programs/:programId/offers')
  @HttpCode(200)
  @RequirePermission('read', 'Program')
  release(@Req() req: AppRequest, @Param('programId') programId: string, @Body(new ZodPipe(ReleaseInput)) body: ReleaseInput) {
    return this.decisions.release(req.tenant!, programId, body);
  }
}
