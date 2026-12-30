'use server';

import { redirect } from 'next/navigation';
import { CreateProgramInput, OrgSlug, ProgramStatus, type ProgramView } from '@foroz/contracts';
import { api, type ApiResult } from '@/lib/api';
import { localInputToInstant } from '@/lib/time';
import { isLocale, routing } from '@/i18n/routing';

export type ProgramField = 'name' | 'capacity' | 'timezone' | 'window' | 'dates';
export type ProgramError = ProgramField | 'publishNeedsWindow' | 'conflict' | 'forbidden' | 'unavailable';
export interface ProgramFormState {
  fieldErrors?: Partial<Record<ProgramField, ProgramError>>;
  error?: ProgramError;
  saved?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Which form field an API or schema error path belongs to. */
const fieldFor = (path: string): ProgramField | null => {
  if (path === 'name' || path === 'capacity' || path === 'timezone') return path;
  if (path.startsWith('applications')) return 'window';
  if (path === 'startsOn' || path === 'endsOn') return 'dates';
  return null;
};

function apiError(res: ApiResult<unknown>): ProgramFormState {
  if (res.status === 403) return { error: 'forbidden' };
  if (res.status === 409) return { error: 'conflict' };
  if (res.status === 400) {
    const body = res.data as { detail?: string; errors?: { path: string }[] } | null;
    const fieldErrors: ProgramFormState['fieldErrors'] = {};
    for (const e of body?.errors ?? []) {
      const f = fieldFor(e.path);
      if (f) fieldErrors[f] = f;
    }
    if (Object.keys(fieldErrors).length) return { fieldErrors };
    const detail = body?.detail ?? '';
    if (detail.includes('before publishing')) return { error: 'publishNeedsWindow' };
    if (detail.includes('close after')) return { fieldErrors: { window: 'window' } };
    if (detail.includes('end on or after')) return { fieldErrors: { dates: 'dates' } };
  }
  return { error: 'unavailable' };
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? '').trim();
const localeOf = (formData: FormData) => {
  const v = text(formData, 'locale');
  return isLocale(v) ? v : routing.defaultLocale;
};

/** Reads the program form. Times are typed in the program's time zone. */
function readForm(formData: FormData) {
  const timezone = text(formData, 'timezone') || 'Asia/Kabul';
  const capacity = text(formData, 'capacity');
  return {
    name: text(formData, 'name'),
    description: text(formData, 'description'),
    capacity: capacity === '' ? null : Number(capacity),
    timezone,
    applicationsOpenAt: localInputToInstant(text(formData, 'opensAt'), timezone),
    applicationsCloseAt: localInputToInstant(text(formData, 'closesAt'), timezone),
    startsOn: text(formData, 'startsOn') || null,
    endsOn: text(formData, 'endsOn') || null,
  };
}

/** Creates a program (no id in the form) or saves an existing one. */
export async function saveProgram(_prev: ProgramFormState, formData: FormData): Promise<ProgramFormState> {
  const locale = localeOf(formData);
  const org = OrgSlug.safeParse(text(formData, 'org'));
  const id = text(formData, 'id');
  if (!org.success || (id && !UUID.test(id))) return { error: 'unavailable' };

  // Check here first, so mistakes are shown without a round trip to the API.
  const parsed = CreateProgramInput.safeParse(readForm(formData));
  if (!parsed.success) {
    const fieldErrors: ProgramFormState['fieldErrors'] = {};
    for (const issue of parsed.error.issues) {
      const f = fieldFor(String(issue.path[0] ?? ''));
      if (f) fieldErrors[f] = f;
    }
    return Object.keys(fieldErrors).length ? { fieldErrors } : { error: 'unavailable' };
  }

  const base = `/o/${org.data}/programs`;
  if (!id) {
    const res = await api<ProgramView>(base, { method: 'POST', body: parsed.data });
    if (res.status !== 201 || !res.data) return apiError(res);
    redirect(`/${locale}${base}/${res.data.id}`);
  }
  const res = await api<ProgramView>(`${base}/${id}`, { method: 'PATCH', body: parsed.data });
  if (res.status !== 200) return apiError(res);
  return { saved: true };
}

/** Publish, unpublish, archive or restore. Plain form post: works without JavaScript. */
export async function changeProgramStatus(formData: FormData) {
  const locale = localeOf(formData);
  const org = OrgSlug.safeParse(text(formData, 'org'));
  const id = text(formData, 'id');
  const status = ProgramStatus.safeParse(text(formData, 'status'));
  if (!org.success || !UUID.test(id) || !status.success) redirect(`/${locale}`);

  const page = `/${locale}/o/${org.data}/programs/${id}`;
  const res = await api(`/o/${org.data}/programs/${id}`, { method: 'PATCH', body: { status: status.data } });
  if (res.status !== 200) {
    const { error, fieldErrors } = apiError(res);
    redirect(`${page}?error=${error ?? Object.values(fieldErrors ?? {})[0] ?? 'unavailable'}`);
  }
  redirect(page);
}
