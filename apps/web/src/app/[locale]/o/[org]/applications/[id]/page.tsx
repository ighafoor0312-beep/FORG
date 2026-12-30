import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { pickText, type ApplicationDetailView, type FormQuestion, type ReviewView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatInstant } from '@/lib/time';
import { AssignForm, DecisionForm, ReviewForm, type Labels } from './forms';

export default async function ApplicationPage({ params }: PageProps<'/[locale]/o/[org]/applications/[id]'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Review');

  const res = await api<ApplicationDetailView>(`/o/${encodeURIComponent(org)}/applications/${encodeURIComponent(id)}`);
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(`/o/${org}/applications/${id}`)}`);
  if (res.status !== 200 || !res.data) notFound();
  const a = res.data;

  const labels: Labels = {
    save: t('save'), saving: t('saving'), saved: t('saved'),
    recommendation: t('recommendation'),
    recommendations: { yes: t('recommendations.yes'), maybe: t('recommendations.maybe'), no: t('recommendations.no') },
    comment: t('comment'), commentHint: t('commentHint'), outOf: t('outOf', { max: '{max}' }),
    scoreErrors: { required: t('scoreErrors.required'), too_high: t('scoreErrors.too_high'), unknown: t('scoreErrors.unknown') },
    errors: {
      scores: t('errors.scores'), forbidden: t('errors.forbidden'), conflict: t('errors.conflict'),
      invalid: t('errors.invalid'), unavailable: t('errors.unavailable'),
    },
  };
  const answer = (q: FormQuestion) => {
    const v = a.answers[q.id];
    if (v === undefined || (Array.isArray(v) && !v.length)) return t('notAnswered');
    const list = Array.isArray(v) ? v : [v];
    return q.options.length
      ? new Intl.ListFormat(locale, { type: 'unit' }).format(list.map((i) => pickText(q.options.find((o) => o.id === i)?.label, locale) || i))
      : String(v);
  };
  const scoreLine = (r: ReviewView) => (r.total != null ? t('total', { total: r.total, max: r.maxTotal ?? 0 }) : '');

  return (
    <section className="space-y-6">
      <Link href={a.me.canManage ? `/${locale}/o/${org}/programs/${a.program.id}/applications` : `/${locale}/o/${org}/reviews`}
        className="text-sm text-blue-700 underline">
        {a.me.canManage ? t('backToApplications') : t('backToQueue')}
      </Link>
      <header>
        <p className="text-sm text-slate-600"><bdi>{a.program.name}</bdi></p>
        <h1 className="text-2xl font-bold">
          {a.applicant ? <bdi>{a.applicant.fullName}</bdi> : t('application', { label: a.label })}
        </h1>
        <p className="text-sm text-slate-600">
          {a.label}{a.submittedAt && ` · ${t('submittedOn', { when: formatInstant(a.submittedAt, a.program.timezone, locale) })}`}
          {a.status === 'withdrawn' && ` · ${t('withdrawn')}`}
        </p>
        {a.applicant ? (
          <p className="mt-1 text-sm"><bdi dir="ltr">{a.applicant.email}</bdi>{a.applicant.phone && <> · <bdi dir="ltr">{a.applicant.phone}</bdi></>}</p>
        ) : (
          <p className="mt-2 rounded-md bg-slate-100 p-3 text-sm text-slate-700">{t('blindNote')}</p>
        )}
      </header>

      <section aria-labelledby="answers" className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 id="answers" className="mb-4 text-lg font-semibold">{t('answers')}</h2>
        {a.questions.length === 0 ? <p className="text-slate-600">{t('noQuestions')}</p> : (
          <dl className="space-y-4">
            {a.questions.map((q) => (
              <div key={q.id}>
                <dt className="text-sm text-slate-600"><bdi>{pickText(q.label, locale)}</bdi></dt>
                <dd className="whitespace-pre-line"><bdi>{answer(q)}</bdi></dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {a.me.assigned && a.status === 'submitted' && (
        <section aria-labelledby="your-review" className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 id="your-review" className="mb-1 text-lg font-semibold">{t('yourReview')}</h2>
          <p className="mb-4 text-sm text-slate-600">
            {a.me.review ? t('yourReviewSaved') : a.me.canManage ? t('yourReviewIntroManager') : t('yourReviewIntro')}
          </p>
          <ReviewForm org={org} applicationId={a.id} locale={locale} criteria={a.criteria} current={a.me.review} labels={labels} />
        </section>
      )}

      {(a.me.canManage || a.me.review) && (
        <section aria-labelledby="other-reviews" className="rounded-lg border border-slate-200 bg-white p-5">
          {/* Your own review is in the form above, so this lists everyone else's. */}
          <h2 id="other-reviews" className="mb-4 text-lg font-semibold">{a.me.assigned ? t('otherReviews') : t('allReviews')}</h2>
          {a.reviews.length === 0 ? <p className="text-slate-600">{a.me.assigned ? t('noOtherReviews') : t('noReviews')}</p> : (
            <ul className="space-y-4">
              {a.reviews.map((r) => (
                <li key={r.reviewerUserId} className="border-t border-slate-100 pt-3 first:border-0 first:pt-0">
                  <p className="font-medium">
                    <bdi dir="ltr">{r.reviewerEmail}</bdi> · {t(`recommendations.${r.recommendation}`)}
                    {scoreLine(r) && <> · {scoreLine(r)}</>}
                  </p>
                  {a.criteria.length > 0 && (
                    <p className="text-sm text-slate-600">
                      {a.criteria.map((c) => `${c.name}: ${r.scores[c.id] ?? '–'}/${c.maxScore}`).join(' · ')}
                    </p>
                  )}
                  {r.comment && <p dir="auto" className="mt-1 whitespace-pre-line">{r.comment}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {a.me.canManage && a.consents && (
        <section aria-labelledby="consents" className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 id="consents" className="mb-3 text-lg font-semibold">{t('consents')}</h2>
          {a.consents.length === 0 ? <p className="text-slate-600">{t('noConsents')}</p> : (
            <ul className="space-y-1 text-sm">
              {a.consents.map((c) => (
                <li key={`${c.purpose}-${c.grantedAt}`}>
                  <span className="font-medium">{t(`purposes.${c.purpose}`)}</span>
                  {' · '}{t('consentVersion', { version: c.version })}
                  {' · '}{formatInstant(c.grantedAt, a.program.timezone, locale)}
                  {c.withdrawnAt && <> {' · '}<span className="text-red-700">{t('consentWithdrawnOn', { when: formatInstant(c.withdrawnAt, a.program.timezone, locale) })}</span></>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {a.me.canManage && a.decisions && (
        <section aria-labelledby="decision" className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 id="decision" className="mb-1 text-lg font-semibold">{t('decision')}</h2>
          <p className="mb-4 text-sm text-slate-600">{t('decisionIntro')}</p>
          {a.status === 'submitted' && (
            <DecisionForm org={org} applicationId={a.id} locale={locale} current={a.decisions[0]?.outcome ?? null} labels={labels}
              outcomes={{ selected: t('outcomes.selected'), waitlisted: t('outcomes.waitlisted'), rejected: t('outcomes.rejected') }}
              legend={t('decision')} noteLabel={t('decisionNote')} noteHint={t('decisionNoteHint')} conflict={t('decisionAccepted')} />
          )}
          {a.offer && (
            <p className="mt-4 text-sm">
              {t(`offerStatus.${a.offer.status}`, { when: formatInstant(a.offer.expiresAt, a.program.timezone, locale) })}
            </p>
          )}
          {a.decisions.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-blue-700">{t('decisionHistory', { count: a.decisions.length })}</summary>
              <ol className="mt-2 space-y-2 text-sm">
                {a.decisions.map((d) => (
                  <li key={d.createdAt}>
                    <span className="font-medium">{t(`outcomes.${d.outcome}`)}</span>
                    {' · '}<bdi dir="ltr">{d.decidedByEmail}</bdi>
                    {' · '}{formatInstant(d.createdAt, a.program.timezone, locale)}
                    {' · '}{d.releasedAt ? t('released') : t('notReleased')}
                    {d.note && <p dir="auto" className="text-slate-600">{d.note}</p>}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      )}

      {a.me.canManage && a.assignable && (
        <section aria-labelledby="reviewers" className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 id="reviewers" className="mb-1 text-lg font-semibold">{t('reviewers')}</h2>
          <p className="mb-3 text-sm text-slate-600">{t('reviewersIntro')}</p>
          <AssignForm org={org} applicationId={a.id} locale={locale} members={a.assignable}
            assigned={(a.reviewers ?? []).map((r) => r.userId)} labels={labels} />
        </section>
      )}
    </section>
  );
}
