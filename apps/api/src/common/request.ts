import type { Request } from 'express';

export interface AuthContext {
  userId: string;
  email: string;
  sessionId: string;
  /** When this session passed two-factor sign-in, if it has. */
  secondFactorAt: Date | null;
}

export interface RoleGrant {
  role: string;
  scopeType: 'organization' | 'program' | 'cohort';
  scopeId: string | null;
}

export interface TenantContext {
  organizationId: string;
  slug: string;
  userId: string;
  roles: RoleGrant[];
}

export type AppRequest = Request & { auth?: AuthContext; tenant?: TenantContext };
