import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UnauthorizedException, BadRequestException, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { RequestCodeInput, SecondFactorCodeInput, VerifyCodeInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { CONFIG, type AppConfig } from '../config.js';
import { AuthService } from './auth.service.js';
import { SecondFactorService } from './second-factor.service.js';
import { SESSION_COOKIE, SessionGuard, sessionCookieOptions } from './session.guard.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly secondFactor: SecondFactorService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('code')
  @HttpCode(202)
  async requestCode(@Body(new ZodPipe(RequestCodeInput)) body: RequestCodeInput) {
    await this.auth.requestCode(body.email, body.locale);
    return { status: 'sent_if_allowed' };
  }

  @Post('verify')
  @HttpCode(200)
  async verify(@Body(new ZodPipe(VerifyCodeInput)) body: VerifyCodeInput, @Res({ passthrough: true }) res: Response) {
    const { token, userId } = await this.auth.verifyCode(body.email, body.code);
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(this.config, new Date(Date.now() + this.config.SESSION_IDLE_HOURS * 3600 * 1000)));
    return { userId };
  }

  @Get('second-factor')
  @UseGuards(SessionGuard)
  secondFactorStatus(@Req() req: AppRequest) {
    return this.secondFactor.status(req.auth!);
  }

  @Post('second-factor/setup')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  setupSecondFactor(@Req() req: AppRequest) {
    return this.secondFactor.setup(req.auth!);
  }

  @Post('second-factor/confirm')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  confirmSecondFactor(@Req() req: AppRequest, @Body(new ZodPipe(SecondFactorCodeInput)) body: SecondFactorCodeInput) {
    return this.secondFactor.confirm(req.auth!, body.code);
  }

  @Post('second-factor/verify')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async verifySecondFactor(
    @Req() req: AppRequest,
    @Body(new ZodPipe(SecondFactorCodeInput)) body: SecondFactorCodeInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.secondFactor.verify(req.auth!, body.code);
    if (result.ok) return;
    if (result.ended) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      throw new UnauthorizedException({ code: 'session_ended', detail: 'Too many wrong codes. Sign in again.' });
    }
    throw new BadRequestException({ code: 'invalid_code', detail: 'That code is not right.', triesLeft: result.triesLeft });
  }

  @Post('second-factor/recovery-codes')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  regenerateRecoveryCodes(@Req() req: AppRequest) {
    return this.secondFactor.regenerate(req.auth!);
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async logout(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    await this.auth.revokeSession(req.auth!.sessionId);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }
}
