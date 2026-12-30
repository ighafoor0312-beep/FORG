'use server';

import { revalidatePath } from 'next/cache';
import { ConsentPurpose, OrgSlug } from '@foroz/contracts';
import { api } from '@/lib/api';

export interface PublishState {
  ok?: boolean;
  unchanged?: boolean;
  version?: number;
  error?: 'invalid' | 'forbidden' | 'unavailable';
  /** What was typed, so the form shows it again after React resets it. */
  values?: Record<string, string>;
}

export async function publishConsentText(_prev: PublishState, formData: FormData): Promise<PublishState> {
  const org = OrgSlug.safeParse(formData.get('org'));
  const purpose = ConsentPurpose.safeParse(formData.get('purpose'));
  const locale = String(formData.get('locale') ?? 'en');
  const values = { en: String(formData.get('en') ?? ''), 'fa-AF': String(formData.get('fa-AF') ?? ''), ps: String(formData.get('ps') ?? '') };
  if (!org.success || !purpose.success) return { error: 'unavailable', values };
  const res = await api<{ changed: boolean; text: { version: number } }>(`/o/${org.data}/consent-texts`, {
    method: 'POST', body: { purpose: purpose.data, body: values },
  });
  if (res.status === 200 && res.data) {
    revalidatePath(`/${locale}/o/${org.data}/consents`);
    return { ok: true, unchanged: !res.data.changed, version: res.data.text.version, values };
  }
  return { error: res.status === 400 ? 'invalid' : res.status === 403 ? 'forbidden' : 'unavailable', values };
}
