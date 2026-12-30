'use server';

import { OrgSlug, ReviewSettingsInput } from '@foroz/contracts';
import { api } from '@/lib/api';

export type SettingsResult = { ok: true } | { ok: false; error: 'invalid' | 'locked' | 'forbidden' | 'unavailable' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveReviewSettings(org: string, programId: string, input: unknown): Promise<SettingsResult> {
  const slug = OrgSlug.safeParse(org);
  const parsed = ReviewSettingsInput.safeParse(input);
  if (!slug.success || !UUID.test(programId)) return { ok: false, error: 'unavailable' };
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const res = await api(`/o/${slug.data}/programs/${programId}/review-settings`, { method: 'PUT', body: parsed.data });
  if (res.status === 200) return { ok: true };
  if (res.status === 409) return { ok: false, error: 'locked' };
  if (res.status === 403) return { ok: false, error: 'forbidden' };
  if (res.status === 400) return { ok: false, error: 'invalid' };
  return { ok: false, error: 'unavailable' };
}
