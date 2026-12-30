'use client';

import { useActionState } from 'react';
import { releaseDecisions, type ReleaseState } from './actions';

export interface ReleaseLabels {
  title: string;
  willSend: string;
  offerDays: string;
  confirm: string;
  release: string;
  releasing: string;
  done: string;
  errors: { over_capacity: string; nothing: string; forbidden: string; unavailable: string };
}

/** Sending decisions emails every applicant affected and cannot be undone, so it asks first. */
export function ReleaseForm({ org, programId, locale, labels }: { org: string; programId: string; locale: string; labels: ReleaseLabels }) {
  const [state, action, pending] = useActionState<ReleaseState, FormData>(releaseDecisions, {});
  const error = state.error === 'over_capacity'
    ? labels.errors.over_capacity.replace('{selected}', String(state.selected)).replace('{left}', String(state.placesLeft))
    : state.error ? labels.errors[state.error] : null;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="programId" value={programId} />
      <input type="hidden" name="locale" value={locale} />
      <p className="font-medium">{labels.willSend}</p>
      <label className="flex items-center gap-2 text-sm">
        {labels.offerDays}
        <select name="offerDays" defaultValue="7" className="rounded-md border border-slate-300 px-2 py-1">
          {[3, 5, 7, 10, 14, 21, 30].map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" required className="mt-1" />
        {labels.confirm}
      </label>
      <button type="submit" disabled={pending}
        className="rounded-md bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
        {pending ? labels.releasing : labels.release}
      </button>
      <p role="status" className="text-sm">
        {error ? <span className="text-red-700">{error}</span> : state.ok ? <span className="text-green-800">{labels.done}</span> : null}
      </p>
    </form>
  );
}
