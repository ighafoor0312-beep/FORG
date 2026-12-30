'use server';

import { revalidatePath } from 'next/cache';
import { OrgSlug } from '@foroz/contracts';
import { api } from '@/lib/api';

export interface ReleaseState {
  ok?: boolean;
  error?: 'over_capacity' | 'nothing' | 'forbidden' | 'unavailable';
  placesLeft?: number;
  selected?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function releaseDecisions(_prev: ReleaseState, formData: FormData): Promise<ReleaseState> {
  const org = OrgSlug.safeParse(formData.get('org'));
  const programId = String(formData.get('programId') ?? '');
  const locale = String(formData.get('locale') ?? 'en');
  if (!org.success || !UUID.test(programId)) return { error: 'unavailable' };
  const offerDays = Math.min(60, Math.max(1, Number(formData.get('offerDays') ?? 7) || 7));
  const res = await api<{ code?: string; placesLeft?: number; selected?: number }>(
    `/o/${org.data}/programs/${programId}/offers`, { method: 'POST', body: { offerDays } },
  );
  if (res.status === 200) {
    revalidatePath(`/${locale}/o/${org.data}/programs/${programId}/applications`);
    return { ok: true };
  }
  if (res.status === 409 && res.data?.code === 'over_capacity') {
    return { error: 'over_capacity', placesLeft: res.data.placesLeft, selected: res.data.selected };
  }
  if (res.status === 409) return { error: 'nothing' };
  if (res.status === 403) return { error: 'forbidden' };
  return { error: 'unavailable' };
}
