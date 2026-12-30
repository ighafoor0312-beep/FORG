'use server';

import { redirect } from 'next/navigation';
import { AttendanceInput, AttendanceStatus, CreateSessionInput, OrgSlug, UpdateSessionInput } from '@foroz/contracts';
import { api, type ApiResult } from '@/lib/api';
import { localInputToInstant } from '@/lib/time';
import { isLocale, routing } from '@/i18n/routing';
import { SESSION_ERRORS, type SessionError } from './codes';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

/** Fields every form on these pages carries, and the cohort page they belong to. */
function context(f: FormData) {
  const locale = isLocale(text(f, 'locale')) ? text(f, 'locale') : routing.defaultLocale;
  const org = OrgSlug.safeParse(text(f, 'org'));
  const programId = text(f, 'programId');
  const cohortId = text(f, 'cohortId');
  if (!org.success || !UUID.test(programId) || !UUID.test(cohortId)) redirect(`/${locale}`);
  return { org: org.data, cohortPage: `/${locale}/o/${org.data}/programs/${programId}/cohorts/${cohortId}` };
}

function errorOf(res: ApiResult<unknown>): SessionError {
  const code = (res.data as { code?: string } | null)?.code;
  if (res.status === 400) return 'invalid';
  if (res.status === 403) return 'forbidden';
  if (res.status === 409 && SESSION_ERRORS.includes(code as SessionError)) return code as SessionError;
  return 'unavailable';
}

/** The session fields from a form; the start time is typed in the program's time zone. */
function fields(f: FormData) {
  const timezone = text(f, 'timezone') || 'UTC';
  return {
    title: text(f, 'title'),
    startsAt: localInputToInstant(text(f, 'startsAt'), timezone) ?? '',
    durationMinutes: Number(text(f, 'durationMinutes')),
    location: text(f, 'location'),
    notes: text(f, 'notes'),
  };
}

export async function createSession(formData: FormData) {
  const { org, cohortPage } = context(formData);
  const body = CreateSessionInput.safeParse(fields(formData));
  if (!body.success) redirect(`${cohortPage}?error=invalid`);
  const cohortId = text(formData, 'cohortId');
  const res = await api<{ id: string }>(`/o/${org}/cohorts/${cohortId}/class-sessions`, { method: 'POST', body: body.data });
  if (res.status === 201 && res.data) redirect(`${cohortPage}/sessions/${res.data.id}?ok=created`);
  redirect(`${cohortPage}?error=${errorOf(res)}`);
}

export async function updateSession(formData: FormData) {
  const { org, cohortPage } = context(formData);
  const id = text(formData, 'sessionId');
  const page = `${cohortPage}/sessions/${id}`;
  const body = UpdateSessionInput.safeParse(fields(formData));
  if (!UUID.test(id) || !body.success) redirect(`${page}?error=invalid`);
  const res = await api(`/o/${org}/class-sessions/${id}`, { method: 'PATCH', body: body.data });
  redirect(res.status === 200 ? `${page}?ok=updated` : `${page}?error=${errorOf(res)}`);
}

export async function setSessionStatus(formData: FormData) {
  const { org, cohortPage } = context(formData);
  const id = text(formData, 'sessionId');
  const status = text(formData, 'status');
  const page = `${cohortPage}/sessions/${id}`;
  if (!UUID.test(id) || (status !== 'cancelled' && status !== 'scheduled')) redirect(`${page}?error=invalid`);
  const res = await api(`/o/${org}/class-sessions/${id}`, { method: 'PATCH', body: { status } });
  redirect(res.status === 200 ? `${page}?ok=${status === 'cancelled' ? 'cancelled' : 'restored'}` : `${page}?error=${errorOf(res)}`);
}

/** One radio group per participant, named "status:<enrollment id>". Unmarked people are left out. */
export async function saveAttendance(formData: FormData) {
  const { org, cohortPage } = context(formData);
  const id = text(formData, 'sessionId');
  const page = `${cohortPage}/sessions/${id}`;
  const records = [...formData.entries()]
    .filter(([k]) => k.startsWith('status:'))
    .map(([k, v]) => ({ enrollmentId: k.slice('status:'.length), status: AttendanceStatus.safeParse(String(v)).data }))
    .filter((r): r is { enrollmentId: string; status: AttendanceStatus } => Boolean(r.status));
  const body = AttendanceInput.safeParse({ records });
  if (!UUID.test(id) || !body.success) redirect(`${page}?error=invalid#attendance`);
  const res = await api(`/o/${org}/class-sessions/${id}/attendance`, { method: 'PUT', body: body.data });
  redirect(res.status === 200 ? `${page}?ok=attendance#attendance` : `${page}?error=${errorOf(res)}#attendance`);
}
