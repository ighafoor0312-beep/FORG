import { Body, Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { RequestCodeInput, VerifyCodeInput } from '@foroz/contracts';
import { ZodPipe } from '../common/zod.pipe.js';
import type { AppRequest } from '../common/request.js';
import { CONFIG, type AppConfig } from '../config.js';
import { AuthService } from './auth.service.js';
import { SESSION_COOKIE, SessionGuard } from './session.guard.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, @Inject(CONFIG) private readonly config: AppConfig) {}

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
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: this.config.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/',
      maxAge: this.config.SESSION_IDLE_HOURS * 3600 * 1000,
    });
    return { userId };
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async logout(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    await this.auth.revokeSession(req.auth!.sessionId);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }
}
