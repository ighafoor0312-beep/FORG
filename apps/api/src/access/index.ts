// Public API of the access module. Other modules import only from here (ADR-0001).
export {
  abilityFor, cohortRef, programRef, staffedCohorts,
  type Action, type AppAbility, type CohortRef, type ProgramRef, type Subject, type SubjectName,
} from './ability.js';
export { grantRole, scopedRoleHolders, setScopedRole, type Grant, type ScopedHolder } from './grants.js';
export { PermissionGuard, RequirePermission } from './permission.guard.js';
