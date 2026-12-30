'use server';

import { redirect } from 'next/navigation';
import { CohortStaffInput, CreateCohortInput, MoveEnrollmentInput, OrgSlug, UpdateCohortInput } from '@foroz/contracts';
import { api, type ApiResult } from '@/lib/api';
import { isLocale, routing } from '@/i18n/routing';
import { COHORT_ERRORS, type CohortError } from './codes';


const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

/** The page to come back to, from fields every form on it carries. */
function context(f: FormData) {
  const locale = isLocale(text(f, 'locale')) ? text(f, 'locale') : routing.defaultLocale;
  const org = OrgSlug.safeParse(text(f, 'org'));
  const programId = text(f, 'programId');
  if (!org.success || !UUID.test(programId)) redirect(`/${locale}`);
  return { org: org.data, programId, page: `/${locale}/o/${org.data}/programs/${programId}/cohorts` };
}

function errorOf(res: ApiResult<unknown>): CohortError {
  const code = (res.data as { code?: string } | null)?.code;
  if (res.status === 400) return 'invalid';
  if (res.status === 403) return 'forbidden';
  if (res.status === 409 && COHORT_ERRORS.includes(code as CohortError)) return code as CohortError;
  if (res.status === 409) return 'invalid';
  return 'unavailable';
}

/** "", or a number of places. */
function capacityOf(v: string): number | null | undefined {
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function cohortFields(f: FormData) {
  return {
    name: text(f, 'name'),
    capacity: capacityOf(text(f, 'capacity')),
    startsOn: text(f, 'startsOn') || null,
    endsOn: text(f, 'endsOn') || null,
  };
}

export async function createCohort(formData: FormData) {
  const { org, programId, page } = context(formData);
  const body = CreateCohortInput.safeParse(cohortFields(formData));
  if (!body.success) redirect(`${page}?error=invalid`);
  const res = await api(`/o/${org}/programs/${programId}/cohorts`, { method: 'POST', body: body.data });
  redirect(res.status === 201 ? `${page}?ok=created` : `${page}?error=${errorOf(res)}`);
}

export async function updateCohort(formData: FormData) {
  const { org, page } = context(formData);
  const id = text(formData, 'cohortId');
  const body = UpdateCohortInput.safeParse(cohortFields(formData));
  if (!UUID.test(id) || !body.success) redirect(`${page}?error=invalid`);
  const res = await api(`/o/${org}/cohorts/${id}`, { method: 'PATCH', body: body.data });
  redirect(res.status === 200 ? `${page}?ok=updated&at=${id}#cohort-${id}` : `${page}?error=${errorOf(res)}&at=${id}#cohort-${id}`);
}

export async function setCohortStaff(formData: FormData) {
  const { org, page } = context(formData);
  const id = text(formData, 'cohortId');
  const body = CohortStaffInput.safeParse({
    instructorIds: formData.getAll('instructor').map(String),
    mentorIds: formData.getAll('mentor').map(String),
  });
  if (!UUID.test(id) || !body.success) redirect(`${page}?error=invalid`);
  const res = await api(`/o/${org}/cohorts/${id}/staff`, { method: 'PUT', body: body.data });
  redirect(res.status === 200 ? `${page}?ok=staff&at=${id}#cohort-${id}` : `${page}?error=${errorOf(res)}&at=${id}#cohort-${id}`);
}

export async function moveParticipant(formData: FormData) {
  const { org, page } = context(formData);
  const id = text(formData, 'enrollmentId');
  const target = text(formData, 'cohortId');
  const body = MoveEnrollmentInput.safeParse({ cohortId: target === 'none' ? null : target });
  if (!UUID.test(id) || !body.success) redirect(`${page}?error=invalid`);
  const res = await api(`/o/${org}/enrollments/${id}`, { method: 'PATCH', body: body.data });
  redirect(res.status === 200 ? `${page}?ok=moved&at=participants#participants` : `${page}?error=${errorOf(res)}&at=participants#participants`);
}
