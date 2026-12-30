'use server';

import { revalidatePath } from 'next/cache';
import { OrgSlug, Recommendation } from '@foroz/contracts';
import { api } from '@/lib/api';
import { toLatinDigits } from '@/lib/digits';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ActionState {
  ok?: boolean;
  error?: 'scores' | 'forbidden' | 'conflict' | 'invalid' | 'unavailable';
  scores?: Record<string, string>;
}

function target(formData: FormData) {
  const org = OrgSlug.safeParse(formData.get('org'));
  const id = String(formData.get('applicationId') ?? '');
  const locale = String(formData.get('locale') ?? 'en');
  return org.success && UUID.test(id) ? { org: org.data, id, locale } : null;
}

const fail = (status: number): ActionState => ({
  error: status === 403 || status === 404 ? 'forbidden' : status === 409 ? 'conflict' : status === 400 ? 'invalid' : 'unavailable',
});

/** Replaces the application's reviewers with the boxes ticked. */
export async function assignReviewers(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tg = target(formData);
  if (!tg) return { error: 'unavailable' };
  const reviewerIds = formData.getAll('reviewer').map(String).filter((v) => UUID.test(v));
  const res = await api(`/o/${tg.org}/applications/${tg.id}/assign-reviewers`, { method: 'POST', body: { reviewerIds } });
  if (res.status !== 200) return fail(res.status);
  revalidatePath(`/${tg.locale}/o/${tg.org}/applications/${tg.id}`);
  return { ok: true };
}

/** Scores are posted as score:<criterion id>. */
export async function submitReview(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tg = target(formData);
  if (!tg) return { error: 'unavailable' };
  const scores: Record<string, number> = {};
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith('score:') || value === '') continue;
    scores[key.slice(6)] = Number(toLatinDigits(String(value)));
  }
  const recommendation = Recommendation.safeParse(formData.get('recommendation'));
  if (!recommendation.success) return { error: 'invalid' };
  const res = await api<{ scores?: Record<string, string> }>(`/o/${tg.org}/applications/${tg.id}/reviews`, {
    method: 'POST',
    body: { scores, recommendation: recommendation.data, comment: String(formData.get('comment') ?? '') },
  });
  if (res.status === 400 && res.data?.scores) return { error: 'scores', scores: res.data.scores };
  if (res.status !== 200) return fail(res.status);
  revalidatePath(`/${tg.locale}/o/${tg.org}/applications/${tg.id}`);
  return { ok: true };
}

export async function recordDecision(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tg = target(formData);
  if (!tg) return { error: 'unavailable' };
  const res = await api(`/o/${tg.org}/applications/${tg.id}/decision`, {
    method: 'POST',
    body: { outcome: String(formData.get('outcome') ?? ''), note: String(formData.get('note') ?? '') },
  });
  if (res.status !== 200) return fail(res.status);
  revalidatePath(`/${tg.locale}/o/${tg.org}/applications/${tg.id}`);
  return { ok: true };
}
