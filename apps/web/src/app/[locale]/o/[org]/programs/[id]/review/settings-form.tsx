'use client';

import { useState, useTransition } from 'react';
import type { ReviewCriterion, ReviewSettingsView } from '@foroz/contracts';
import { saveReviewSettings, type SettingsResult } from './actions';

export interface SettingsLabels {
  criteria: string;
  criteriaIntro: string;
  lockedNote: string;
  name: string;
  maxScore: string;
  remove: string;
  add: string;
  none: string;
  blind: string;
  blindHint: string;
  save: string;
  saving: string;
  saved: string;
  errors: Record<Extract<SettingsResult, { ok: false }>['error'], string>;
}

const field = 'rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-700 focus:outline-none disabled:bg-slate-100';
const newId = () => `c${Math.random().toString(36).slice(2, 9)}`;

export function SettingsForm({ org, programId, initial, labels }: {
  org: string; programId: string; initial: ReviewSettingsView; labels: SettingsLabels;
}) {
  const [criteria, setCriteria] = useState<ReviewCriterion[]>(initial.criteria);
  const [blind, setBlind] = useState(initial.blind);
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, start] = useTransition();
  const locked = initial.locked;
  const update = (i: number, patch: Partial<ReviewCriterion>) => setCriteria((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setResult(await saveReviewSettings(org, programId, { criteria, blind })));
      }}
    >
      <fieldset className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
        <legend className="sr-only">{labels.criteria}</legend>
        <h2 className="text-lg font-semibold">{labels.criteria}</h2>
        <p className="text-sm text-slate-600">{locked ? labels.lockedNote : labels.criteriaIntro}</p>
        {criteria.length === 0 && <p className="text-sm text-slate-600">{labels.none}</p>}
        {criteria.map((c, i) => (
          <div key={c.id} className="flex flex-wrap items-end gap-3">
            <div className="grow">
              <label htmlFor={`name-${c.id}`} className="mb-0.5 block text-xs text-slate-600">{labels.name}</label>
              <input id={`name-${c.id}`} value={c.name} maxLength={80} disabled={locked} required dir="auto"
                onChange={(e) => update(i, { name: e.target.value })} className={`${field} w-full`} />
            </div>
            <div>
              <label htmlFor={`max-${c.id}`} className="mb-0.5 block text-xs text-slate-600">{labels.maxScore}</label>
              <select id={`max-${c.id}`} value={c.maxScore} disabled={locked}
                onChange={(e) => update(i, { maxScore: Number(e.target.value) })} className={field}>
                {Array.from({ length: 10 }, (_, n) => n + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            {!locked && (
              <button type="button" onClick={() => setCriteria((cs) => cs.filter((_, j) => j !== i))}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-red-700 hover:bg-slate-100">
                {labels.remove}
              </button>
            )}
          </div>
        ))}
        {!locked && criteria.length < 12 && (
          <button type="button" onClick={() => setCriteria((cs) => [...cs, { id: newId(), name: '', maxScore: 5 }])}
            className="rounded-md border border-blue-700 px-3 py-1.5 text-sm font-medium text-blue-800 hover:bg-blue-50">
            {labels.add}
          </button>
        )}
      </fieldset>

      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} className="mt-1" aria-describedby="blind-hint" />
          <span>
            <span className="block font-medium">{labels.blind}</span>
            <span id="blind-hint" className="block text-sm text-slate-600">{labels.blindHint}</span>
          </span>
        </label>
      </div>

      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className="rounded-md bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
          {pending ? labels.saving : labels.save}
        </button>
        <p role="status" className="text-sm">
          {result && (result.ok ? <span className="text-green-800">{labels.saved}</span> : <span className="text-red-700">{labels.errors[result.error]}</span>)}
        </p>
      </div>
    </form>
  );
}
