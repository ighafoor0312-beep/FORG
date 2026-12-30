import { type CanActivate, type ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import type { AppRequest } from '../common/request.js';
import { CONFIG, type AppConfig } from '../config.js';
import { AuthService } from './auth.service.js';

export const SESSION_COOKIE = 'foroz_session';

/** Cookie options shared by sign-in and renewal, so the two never drift apart. */
export const sessionCookieOptions = (config: AppConfig, expires: Date) => ({
  httpOnly: true,
  secure: config.COOKIE_SECURE,
  sameSite: 'lax' as const,
  path: '/',
  expires,
});

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService, @Inject(CONFIG) private readonly config: AppConfig) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || !token) throw new UnauthorizedException({ detail: 'Sign in required.' });
    const session = await this.auth.resolveSession(token);
    if (!session) throw new UnauthorizedException({ detail: 'Sign in required.' });
    // The session was extended: renew the cookie too, or the browser drops it at the old expiry.
    if (session.extendedUntil) {
      ctx.switchToHttp().getResponse<Response>().cookie(SESSION_COOKIE, token, sessionCookieOptions(this.config, session.extendedUntil));
    }
    req.auth = { sessionId: session.sessionId, userId: session.userId, email: session.email, secondFactorAt: session.secondFactorAt };
    return true;
  }
}
