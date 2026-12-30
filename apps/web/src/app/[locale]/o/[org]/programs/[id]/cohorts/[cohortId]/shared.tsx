import type { ClassSessionView } from '@foroz/contracts';
import { instantToLocalInput } from '@/lib/time';

export const inputClass = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2';
export const buttonClass = 'rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800';

export interface SessionFieldLabels {
  title: string; startsAt: string; startsAtHint: string; duration: string; location: string; locationHint: string; notes: string;
}

/** Hidden fields every session form carries. */
export function Hidden({ locale, org, programId, cohortId, timezone, sessionId }: {
  locale: string; org: string; programId: string; cohortId: string; timezone: string; sessionId?: string;
}) {
  return (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="programId" value={programId} />
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="timezone" value={timezone} />
      {sessionId && <input type="hidden" name="sessionId" value={sessionId} />}
    </>
  );
}

/** Title, start (in the program's time zone), length, place and notes. */
export function SessionFields({ labels, timezone, session }: { labels: SessionFieldLabels; timezone: string; session?: ClassSessionView }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-medium sm:col-span-2">{labels.title}
        <input name="title" required maxLength={200} defaultValue={session?.title} dir="auto" className={inputClass} />
      </label>
      <label className="block text-sm font-medium">{labels.startsAt}
        <input name="startsAt" type="datetime-local" required defaultValue={session ? instantToLocalInput(session.startsAt, timezone) : ''}
          className={inputClass} />
        <span className="mt-1 block text-xs font-normal text-slate-600">{labels.startsAtHint}</span>
      </label>
      <label className="block text-sm font-medium">{labels.duration}
        <input name="durationMinutes" type="number" required min={5} max={720} step={5} inputMode="numeric"
          defaultValue={session?.durationMinutes ?? 60} className={inputClass} />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">{labels.location}
        <input name="location" maxLength={500} defaultValue={session?.location} dir="auto" className={inputClass} />
        <span className="mt-1 block text-xs font-normal text-slate-600">{labels.locationHint}</span>
      </label>
      <label className="block text-sm font-medium sm:col-span-2">{labels.notes}
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={session?.notes} dir="auto" className={inputClass} />
      </label>
    </div>
  );
}

/** "12 present · 1 late · 2 absent", leaving out zeros. */
export function attendanceSummary(a: ClassSessionView['attendance'], label: (s: keyof ClassSessionView['attendance'], n: number) => string) {
  return (Object.keys(a) as (keyof typeof a)[]).filter((k) => a[k] > 0).map((k) => label(k, a[k])).join(' · ');
}
