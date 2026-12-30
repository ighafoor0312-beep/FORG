'use server';

import { OrgSlug, SaveFormInput, type FormView } from '@foroz/contracts';
import { api } from '@/lib/api';

export type SaveFormResult =
  | { ok: true; version: number; savedAt: string | null }
  | { ok: false; error: 'invalid' | 'conflict' | 'forbidden' | 'unavailable'; paths?: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Saves the editor's questions as a new form version. */
export async function saveForm(org: string, programId: string, input: unknown): Promise<SaveFormResult> {
  const slug = OrgSlug.safeParse(org);
  if (!slug.success || !UUID.test(programId)) return { ok: false, error: 'unavailable' };
  const parsed = SaveFormInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid', paths: parsed.error.issues.map((i) => i.path.join('.')) };

  const res = await api<FormView & { errors?: { path: string }[] }>(`/o/${slug.data}/programs/${programId}/form`, {
    method: 'PUT', body: parsed.data,
  });
  if (res.status === 200 && res.data) return { ok: true, version: res.data.version, savedAt: res.data.savedAt };
  if (res.status === 400) return { ok: false, error: 'invalid', paths: res.data?.errors?.map((e) => e.path) ?? [] };
  if (res.status === 409) return { ok: false, error: 'conflict' };
  if (res.status === 403) return { ok: false, error: 'forbidden' };
  return { ok: false, error: 'unavailable' };
}
