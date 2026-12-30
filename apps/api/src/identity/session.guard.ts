import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { AppRequest } from '../common/request.js';
import { AuthService } from './auth.service.js';

export const SESSION_COOKIE = 'foroz_session';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || !token) throw new UnauthorizedException({ detail: 'Sign in required.' });
    const session = await this.auth.resolveSession(token);
    if (!session) throw new UnauthorizedException({ detail: 'Sign in required.' });
    req.auth = session;
    return true;
  }
}
