'use client';

import { useActionState } from 'react';
import type { DecisionOutcome, Recommendation, ReviewCriterion, ReviewView } from '@foroz/contracts';
import { assignReviewers, recordDecision, submitReview, type ActionState } from './actions';

export interface Labels {
  save: string;
  saving: string;
  saved: string;
  recommendation: string;
  recommendations: Record<Recommendation, string>;
  comment: string;
  commentHint: string;
  outOf: string;
  scoreErrors: Record<string, string>;
  errors: Record<NonNullable<ActionState['error']>, string>;
}

const button = 'rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-60';

function Status({ state, labels }: { state: ActionState; labels: Labels }) {
  return (
    <p role="status" className="text-sm">
      {state.error ? <span className="text-red-700">{labels.errors[state.error]}</span>
        : state.ok ? <span className="text-green-800">{labels.saved}</span> : null}
    </p>
  );
}

const Hidden = ({ org, applicationId, locale }: { org: string; applicationId: string; locale: string }) => (
  <>
    <input type="hidden" name="org" value={org} />
    <input type="hidden" name="applicationId" value={applicationId} />
    <input type="hidden" name="locale" value={locale} />
  </>
);

export function AssignForm({ org, applicationId, locale, members, assigned, labels }: {
  org: string; applicationId: string; locale: string;
  members: { userId: string; email: string }[]; assigned: string[]; labels: Labels;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(assignReviewers, {});
  return (
    <form action={action} className="space-y-3">
      <Hidden org={org} applicationId={applicationId} locale={locale} />
      <ul className="space-y-1">
        {members.map((m) => (
          <li key={m.userId}>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="reviewer" value={m.userId} defaultChecked={assigned.includes(m.userId)} />
              <bdi dir="ltr">{m.email}</bdi>
            </label>
          </li>
        ))}
      </ul>
      <button type="submit" disabled={pending} className={button}>{pending ? labels.saving : labels.save}</button>
      <Status state={state} labels={labels} />
    </form>
  );
}

export function ReviewForm({ org, applicationId, locale, criteria, current, labels }: {
  org: string; applicationId: string; locale: string; criteria: ReviewCriterion[]; current: ReviewView | null; labels: Labels;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(submitReview, {});
  return (
    <form action={action} className="space-y-5">
      <Hidden org={org} applicationId={applicationId} locale={locale} />
      {criteria.map((c) => {
        const error = state.scores?.[c.id];
        return (
          <fieldset key={c.id} aria-invalid={error ? true : undefined}>
            <legend className="mb-1 font-medium">
              {c.name} <span className="text-sm font-normal text-slate-500">({labels.outOf.replace('{max}', String(c.maxScore))})</span>
            </legend>
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: c.maxScore + 1 }, (_, n) => (
                <label key={n} className="cursor-pointer">
                  <input type="radio" name={`score:${c.id}`} value={n} defaultChecked={current?.scores[c.id] === n} className="peer sr-only" />
                  <span className="block min-w-10 rounded-md border border-slate-300 px-3 py-2 text-center peer-checked:border-blue-700 peer-checked:bg-blue-700 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500">
                    {n}
                  </span>
                </label>
              ))}
            </div>
            {error && <p className="mt-1 text-sm text-red-700">{labels.scoreErrors[error] ?? labels.errors.scores}</p>}
          </fieldset>
        );
      })}
      <fieldset>
        <legend className="mb-1 font-medium">{labels.recommendation}</legend>
        <div className="flex flex-wrap gap-4">
          {(['yes', 'maybe', 'no'] as const).map((r) => (
            <label key={r} className="flex items-center gap-2">
              <input type="radio" name="recommendation" value={r} required defaultChecked={current?.recommendation === r} />
              {labels.recommendations[r]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="space-y-1">
        <label htmlFor="comment" className="block font-medium">{labels.comment}</label>
        <p id="comment-hint" className="text-sm text-slate-600">{labels.commentHint}</p>
        <textarea id="comment" name="comment" rows={4} maxLength={2000} defaultValue={current?.comment ?? ''} dir="auto"
          aria-describedby="comment-hint" className="block w-full rounded-md border border-slate-300 px-3 py-2" />
      </div>
      <button type="submit" disabled={pending} className={button}>{pending ? labels.saving : labels.save}</button>
      <Status state={state} labels={labels} />
    </form>
  );
}

export function DecisionForm({ org, applicationId, locale, current, labels, outcomes, noteLabel, noteHint, conflict, legend }: {
  legend: string; org: string; applicationId: string; locale: string; current: DecisionOutcome | null; labels: Labels;
  outcomes: Record<DecisionOutcome, string>; noteLabel: string; noteHint: string; conflict: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(recordDecision, {});
  return (
    <form action={action} className="space-y-4">
      <Hidden org={org} applicationId={applicationId} locale={locale} />
      <fieldset>
        <legend className="sr-only">{legend}</legend>
        <div className="flex flex-wrap gap-4">
          {(['selected', 'waitlisted', 'rejected'] as const).map((o) => (
            <label key={o} className="flex items-center gap-2">
              <input type="radio" name="outcome" value={o} required defaultChecked={current === o} />
              {outcomes[o]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="space-y-1">
        <label htmlFor="note" className="block font-medium">{noteLabel}</label>
        <p id="note-hint" className="text-sm text-slate-600">{noteHint}</p>
        <textarea id="note" name="note" rows={2} maxLength={1000} dir="auto" aria-describedby="note-hint"
          className="block w-full rounded-md border border-slate-300 px-3 py-2" />
      </div>
      <button type="submit" disabled={pending} className={button}>{pending ? labels.saving : labels.save}</button>
      <p role="status" className="text-sm">
        {state.error === 'conflict' ? <span className="text-red-700">{conflict}</span>
          : state.error ? <span className="text-red-700">{labels.errors[state.error]}</span>
          : state.ok ? <span className="text-green-800">{labels.saved}</span> : null}
      </p>
    </form>
  );
}
