import { AbilityBuilder, createMongoAbility, subject, type ForcedSubject, type MongoAbility } from '@casl/ability';
import type { TenantContext } from '../common/request.js';

/** record: take attendance, schedule sessions and enter progress in a cohort. */
export type Action = 'manage' | 'read' | 'create' | 'update' | 'delete' | 'record';
export type SubjectName = 'Organization' | 'Member' | 'OwnerRole' | 'AuditLog' | 'Program' | 'Cohort' | 'all';
/** A program record, for rules that depend on which program it is. */
export type ProgramRef = ForcedSubject<'Program'> & { id: string };
/** A cohort, with the program it belongs to. */
export type CohortRef = ForcedSubject<'Cohort'> & { id: string; programId: string };
export type Subject = SubjectName | ProgramRef | CohortRef;
export type AppAbility = MongoAbility<[Action, Subject]>;

export const programRef = (id: string): ProgramRef => subject('Program', { id });
export const cohortRef = (id: string, programId: string): CohortRef => subject('Cohort', { id, programId });

/** Cohorts the caller teaches or mentors. */
export const staffedCohorts = (tenant: TenantContext) => tenant.roles
  .filter((r) => r.scopeType === 'cohort' && (r.role === 'instructor' || r.role === 'mentor') && r.scopeId)
  .map((r) => r.scopeId as string);

/**
 * Single source of truth for what a role may do inside a tenant (architecture
 * document, "Authorization"). A role is granted on a scope: the organization, one
 * program or one cohort.
 */
export function abilityFor(tenant: TenantContext): AppAbility {
  const { can, build } = new AbilityBuilder<AppAbility>(createMongoAbility);
  const orgRoles = new Set(tenant.roles.filter((r) => r.scopeType === 'organization').map((r) => r.role));
  const managedPrograms = tenant.roles
    .filter((r) => r.scopeType === 'program' && r.role === 'program_manager' && r.scopeId)
    .map((r) => r.scopeId as string);

  // Every active staff member can see the organization, its staff directory and its programs.
  can('read', 'Organization');
  can('read', 'Member');
  can('read', 'Program');

  // An organization-wide Program Manager may start programs; they then manage the
  // programs they hold a program-scoped Program Manager role on ("own programs").
  if (orgRoles.has('program_manager')) can('create', 'Program');
  if (managedPrograms.length) {
    can('update', 'Program', { id: { $in: managedPrograms } });
    // Managing a program includes its cohorts, their staff and its participants.
    can(['read', 'create', 'update', 'record'], 'Cohort', { programId: { $in: managedPrograms } });
  }
  // Instructors and mentors see the cohorts they are assigned to, and the participants in them.
  const cohorts = staffedCohorts(tenant);
  if (cohorts.length) can(['read', 'record'], 'Cohort', { id: { $in: cohorts } });

  if (orgRoles.has('org_admin')) {
    can('update', 'Organization');
    can(['create', 'update', 'delete'], 'Member');
    can('read', 'AuditLog');
    can(['create', 'update'], 'Program');
    can(['read', 'create', 'update', 'record'], 'Cohort');
  }
  if (orgRoles.has('org_owner')) {
    can('manage', 'all');
  }
  return build();
}
