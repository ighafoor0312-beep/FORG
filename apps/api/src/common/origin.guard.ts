import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { CONFIG, type AppConfig } from '../config.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence alongside SameSite=Lax cookies: a state-changing request that
 * carries an Origin header must come from an allowed origin.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: Set<string>;
  constructor(@Inject(CONFIG) config: AppConfig) {
    this.allowed = new Set(config.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean));
  }
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (SAFE.has(req.method)) return true;
    const origin = req.headers.origin;
    if (origin && !this.allowed.has(origin)) throw new ForbiddenException({ detail: 'Origin not allowed' });
    return true;
  }
}
