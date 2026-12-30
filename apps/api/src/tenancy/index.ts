// Public API of the tenancy module. Other modules import only from here (ADR-0001).
export { TenancyModule } from './tenancy.module.js';
export { TenantGuard } from './tenant.guard.js';
export { findActiveOrg } from './org-lookup.js';
