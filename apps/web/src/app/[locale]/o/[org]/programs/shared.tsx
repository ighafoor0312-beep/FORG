import 'server-only';
import { getTranslations } from 'next-intl/server';
import type { ProgramStatus, ProgramView } from '@foroz/contracts';
import { COMMON_TIME_ZONES, formatInstant, instantToLocalInput, zoneName } from '@/lib/time';
import type { ProgramError } from './actions';
import type { ProgramFormLabels, ProgramFormValues } from './program-form';

export const ERROR_KEYS: ProgramError[] = [
  'name', 'capacity', 'timezone', 'window', 'dates', 'publishNeedsWindow', 'conflict', 'forbidden', 'unavailable',
];

export async function formLabels(mode: 'create' | 'edit'): Promise<ProgramFormLabels> {
  const t = await getTranslations('Programs');
  return {
    name: t('form.name'),
    description: t('form.description'),
    descriptionHint: t('form.descriptionHint'),
    capacity: t('form.capacity'),
    capacityHint: t('form.capacityHint'),
    timezone: t('form.timezone'),
    timezoneHint: t('form.timezoneHint'),
    opensAt: t('form.opensAt'),
    closesAt: t('form.closesAt'),
    startsOn: t('form.startsOn'),
    endsOn: t('form.endsOn'),
    submit: mode === 'create' ? t('form.create') : t('form.save'),
    saving: t('form.saving'),
    saved: t('form.saved'),
    errors: Object.fromEntries(ERROR_KEYS.map((k) => [k, t(`errors.${k}`)])) as Record<ProgramError, string>,
  };
}

export function formValues(p?: ProgramView): ProgramFormValues {
  const tz = p?.timezone ?? 'Asia/Kabul';
  return {
    name: p?.name ?? '',
    description: p?.description ?? '',
    capacity: p?.capacity != null ? String(p.capacity) : '',
    timezone: tz,
    opensAt: instantToLocalInput(p?.applicationsOpenAt ?? null, tz),
    closesAt: instantToLocalInput(p?.applicationsCloseAt ?? null, tz),
    startsOn: p?.startsOn ?? '',
    endsOn: p?.endsOn ?? '',
  };
}

/** The offered zones (plus the program's own if it is unusual), labelled in the viewer's language. */
export function timeZoneOptions(locale: string, current?: string) {
  const zones: string[] = [...COMMON_TIME_ZONES];
  if (current && !zones.includes(current)) zones.unshift(current);
  const names = Object.fromEntries(zones.map((tz) => [tz, `${zoneName(tz, locale)} (${tz})`]));
  return { zones, names };
}

export function windowText(p: ProgramView, locale: string, notSet: string) {
  if (!p.applicationsOpenAt || !p.applicationsCloseAt) return notSet;
  return `${formatInstant(p.applicationsOpenAt, p.timezone, locale)} – ${formatInstant(p.applicationsCloseAt, p.timezone, locale)}`;
}

const badge: Record<ProgramStatus, string> = {
  draft: 'bg-slate-100 text-slate-800',
  published: 'bg-green-100 text-green-900',
  archived: 'bg-amber-100 text-amber-900',
};

export function StatusBadge({ status, label }: { status: ProgramStatus; label: string }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${badge[status]}`}>{label}</span>;
}
