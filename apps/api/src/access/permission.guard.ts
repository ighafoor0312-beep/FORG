import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AppRequest } from '../common/request.js';
import { abilityFor, type Action, type Subject } from './ability.js';

const KEY = 'foroz:permission';
export const RequirePermission = (action: Action, subject: Subject) => SetMetadata(KEY, { action, subject });

/** Runs after TenantGuard. Inside their own tenant a user may learn a resource exists, so 403 is fine here. */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const need = this.reflector.get<{ action: Action; subject: Subject } | undefined>(KEY, ctx.getHandler());
    if (!need) return true;
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    if (!req.tenant || !abilityFor(req.tenant).can(need.action, need.subject)) {
      throw new ForbiddenException({ detail: 'You do not have permission to do this.' });
    }
    return true;
  }
}
