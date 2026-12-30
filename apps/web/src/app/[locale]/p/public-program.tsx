import 'server-only';
import { getTranslations } from 'next-intl/server';
import type { PublicProgramView } from '@foroz/contracts';
import { formatDate, formatInstant, zoneName } from '@/lib/time';

/**
 * Participant-facing. Server-rendered with no client JavaScript, to stay inside the
 * performance budget on slow connections.
 */
export async function windowState(p: PublicProgramView, locale: string) {
  const t = await getTranslations('PublicProgram');
  const now = Date.now();
  const opens = p.applicationsOpenAt ? Date.parse(p.applicationsOpenAt) : null;
  const when = (iso: string) => formatInstant(iso, p.timezone, locale);
  if (p.applicationsOpen) return { label: t('open'), tone: 'open' as const, line: t('closes', { when: when(p.applicationsCloseAt!) }) };
  if (opens && now < opens) return { label: t('upcoming'), tone: 'upcoming' as const, line: t('opens', { when: when(p.applicationsOpenAt!) }) };
  return { label: t('closed'), tone: 'closed' as const, line: p.applicationsCloseAt ? t('closedOn', { when: when(p.applicationsCloseAt) }) : '' };
}

const tones = { open: 'bg-green-100 text-green-900', upcoming: 'bg-blue-100 text-blue-900', closed: 'bg-slate-200 text-slate-800' };

export function StateBadge({ tone, label }: { tone: keyof typeof tones; label: string }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-sm font-medium ${tones[tone]}`}>{label}</span>;
}

export async function programDates(p: PublicProgramView, locale: string) {
  const t = await getTranslations('PublicProgram');
  if (p.startsOn && p.endsOn) return t('datesRange', { start: formatDate(p.startsOn, locale), end: formatDate(p.endsOn, locale) });
  if (p.startsOn) return t('startsOn', { start: formatDate(p.startsOn, locale) });
  return null;
}

export const zoneNote = async (p: PublicProgramView, locale: string) =>
  (await getTranslations('PublicProgram'))('timezoneNote', { zone: zoneName(p.timezone, locale) });
