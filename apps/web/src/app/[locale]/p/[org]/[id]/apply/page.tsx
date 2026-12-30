import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { pickText, type AnswerError, type ConsentPurpose, type FormQuestion, type MyApplicationView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatDate, formatInstant, zoneName } from '@/lib/time';
import { ApplyForm, type ApplyLabels } from './apply-form';
import { changeConsent, respondToOffer } from './actions';
import { MyCourses } from './my-courses';

const ANSWER_ERRORS: AnswerError[] = ['required', 'invalid', 'too_long'];

export default async function ApplyPage({ params, searchParams }: PageProps<'/[locale]/p/[org]/[id]/apply'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Apply');

  const res = await api<MyApplicationView>(
    `/public/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}/application`,
  );
  // Not signed in: confirm the email first, then come straight back here.
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(`/p/${org}/${id}/apply`)}`);
  if (res.status !== 200 || !res.data) notFound();
  const { organization, program, email, form, application, formChanged, decision, offer, consentTexts, consents, enrollment } = res.data;
  const textIn = (p: ConsentPurpose) => consentTexts[p].body[locale] ?? consentTexts[p].body.en;
  const query = await searchParams;
  const changed = formChanged || query.changed === '1';
  const closeAt = program.applicationsCloseAt
    ? `${formatInstant(program.applicationsCloseAt, program.timezone, locale)} (${zoneName(program.timezone, locale)})`
    : null;

  const header = (
    <header className="space-y-2">
      <a href={`/${locale}/p/${org}/${id}`} className="text-sm text-blue-700 underline">{t('backToProgram')}</a>
      <p className="text-sm text-slate-600"><bdi>{organization.name}</bdi></p>
      <h1 className="text-2xl font-bold"><bdi>{program.name}</bdi></h1>
      <p className="text-sm text-slate-600">
        {t.rich('applyingAs', { email, b: (c) => <bdi dir="ltr" className="font-medium text-slate-900">{c}</bdi> })}
      </p>
    </header>
  );

  if (application && application.status !== 'draft') {
    return (
      <section className="space-y-6">
        {header}
        {(query.offer === 'failed' || query.offer === 'consent') && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {query.offer === 'consent' ? t('participationRequired') : t('offerFailed')}
          </p>
        )}
        {query.consent === 'changed' && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">{t('consentChanged')}</p>}
        {application.status === 'withdrawn' ? (
          <div role="status" className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-semibold">{t('withdrawnTitle')}</h2>
            <p className="mt-1">{t('withdrawnBody')}</p>
          </div>
        ) : decision ? (
          <Outcome outcome={decision.outcome} offer={offer} enrollment={enrollment} timezone={program.timezone} locale={locale}
            hidden={{ org, programId: id, locale }}
            participation={{ id: consentTexts.program_participation.id, text: textIn('program_participation') }} />
        ) : (
          <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-5 text-green-900">
            <h2 className="text-lg font-semibold">{t('receivedTitle')}</h2>
            <p className="mt-1">
              {t('receivedBody', { when: formatInstant(application.submittedAt!, program.timezone, locale) })}
            </p>
          </div>
        )}
        {enrollment?.status === 'active' && (
          <MyCourses courses={enrollment.courses} locale={locale} hidden={{ org, programId: id, locale }}
            notice={typeof query.progress === 'string' ? query.progress : undefined}
            noticeCourse={typeof query.course === 'string' ? query.course : undefined} />
        )}
        {application.status !== 'withdrawn' && (
          <Summary questions={form.questions} application={application} locale={locale}
            labels={{ title: t('yourAnswers'), fullName: t('fullName'), phone: t('phone'), none: t('notAnswered') }} />
        )}
        <Privacy consents={consents} texts={consentTexts} locale={locale} timezone={program.timezone}
          notice={typeof query.privacy === 'string' ? query.privacy : undefined}
          hidden={{ org, programId: id, locale }} offerAccepted={offer?.status === 'accepted'} />
      </section>
    );
  }

  if (!program.applicationsOpen) {
    return (
      <section className="space-y-6">
        {header}
        <p className="rounded-lg border border-slate-200 bg-white p-5">{t('closed')}</p>
      </section>
    );
  }

  const labels: ApplyLabels = {
    fullName: t('fullName'),
    fullNameHint: t('fullNameHint'),
    phone: t('phone'),
    phoneHint: t('phoneHint'),
    optional: t('optional'),
    whyRequired: t('whyRequired'),
    saveDraft: t('saveDraft'),
    submit: t('submit'),
    submitHint: t('submitHint'),
    working: t('working'),
    saved: t('saved'),
    answerErrors: Object.fromEntries(ANSWER_ERRORS.map((k) => [k, t(`answerErrors.${k}`)])) as ApplyLabels['answerErrors'],
    nameRequired: t('nameRequired'),
    phoneInvalid: t('phoneInvalid'),
    errors: {
      fix: t('errors.fix'),
      closed: t('errors.closed'),
      already_submitted: t('errors.already_submitted'),
      form_changed: t('errors.form_changed'),
      unavailable: t('errors.unavailable'),
    },
    consentTitle: t('consentTitle'),
    consentIntro: t('consentIntro'),
    agreeProcessing: t('agreeProcessing'),
    agreeFollowup: t('agreeFollowup'),
    consentRequired: t('consentRequired'),
  };

  return (
    <section className="space-y-6">
      {header}
      {closeAt && <p className="font-medium">{t('deadline', { when: closeAt })}</p>}
      {changed && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">{t('formChanged')}</p>}
      <p className="text-slate-700">{application ? t('continueIntro') : t('intro')}</p>
      {query.consent === 'changed' && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">{t('consentChanged')}</p>}
      <ApplyForm org={org} programId={id} locale={locale} formVersion={form.version} questions={form.questions}
        consent={{
          processing: { id: consentTexts.application_processing.id, text: textIn('application_processing') },
          followup: { id: consentTexts.impact_followup.id, text: textIn('impact_followup') },
        }}
        initial={{ fullName: application?.fullName ?? '', phone: application?.phone ?? '', answers: application?.answers ?? {} }}
        labels={labels} />
    </section>
  );
}

function Summary({ questions, application, locale, labels }: {
  questions: FormQuestion[];
  application: NonNullable<MyApplicationView['application']>;
  locale: string;
  labels: { title: string; fullName: string; phone: string; none: string };
}) {
  const show = (q: FormQuestion) => {
    const v = application.answers[q.id];
    if (v === undefined || (Array.isArray(v) && !v.length)) return labels.none;
    const ids = Array.isArray(v) ? v : [v];
    if (q.options.length) {
      return new Intl.ListFormat(locale, { type: 'unit' })
        .format(ids.map((i) => pickText(q.options.find((o) => o.id === i)?.label, locale) || i));
    }
    return String(v);
  };
  return (
    <section aria-labelledby="answers-title" className="rounded-lg border border-slate-200 bg-white p-5">
      <h2 id="answers-title" className="mb-4 text-lg font-semibold">{labels.title}</h2>
      <dl className="space-y-4">
        <div><dt className="text-sm text-slate-600">{labels.fullName}</dt><dd><bdi>{application.fullName}</bdi></dd></div>
        {application.phone && <div><dt className="text-sm text-slate-600">{labels.phone}</dt><dd><bdi dir="ltr">{application.phone}</bdi></dd></div>}
        {questions.map((q) => (
          <div key={q.id}>
            <dt className="text-sm text-slate-600"><bdi>{pickText(q.label, locale)}</bdi></dt>
            {/* bdi, not dir=auto: an English answer keeps the page's alignment. */}
            <dd className="whitespace-pre-line"><bdi>{show(q)}</bdi></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** What the program decided, and the offer to answer if there is one. */
async function Outcome({ outcome, offer, enrollment, timezone, locale, hidden, participation }: {
  participation: { id: string; text: string };
  enrollment: MyApplicationView['enrollment'];
  outcome: NonNullable<MyApplicationView['decision']>['outcome'];
  offer: MyApplicationView['offer'];
  timezone: string;
  locale: string;
  hidden: { org: string; programId: string; locale: string };
}) {
  const t = await getTranslations('Apply');
  const box = 'rounded-lg border p-5 space-y-3';
  if (outcome === 'selected' && offer) {
    const deadline = `${formatInstant(offer.expiresAt, timezone, locale)} (${zoneName(timezone, locale)})`;
    if (offer.status === 'pending') {
      return (
        <section role="status" className={`${box} border-green-300 bg-green-50 text-green-950`}>
          <h2 className="text-xl font-semibold">{t('offerTitle')}</h2>
          <p>{t('offerBody', { when: deadline })}</p>
          <form action={respondToOffer} className="space-y-3">
            <input type="hidden" name="org" value={hidden.org} />
            <input type="hidden" name="programId" value={hidden.programId} />
            <input type="hidden" name="locale" value={hidden.locale} />
            <input type="hidden" name="answer" value="accept" />
            <input type="hidden" name="consentTextId" value={participation.id} />
            <p id="participation-text" className="whitespace-pre-line rounded-md bg-white/70 p-3 text-sm">{participation.text}</p>
            <label className="flex items-start gap-2 font-medium">
              <input type="checkbox" name="consent" required aria-describedby="participation-text" className="mt-1 h-4 w-4" />
              {t('agreeParticipation')}
            </label>
            <button type="submit" className="rounded-md bg-green-700 px-5 py-3 font-semibold text-white hover:bg-green-800">
              {t('acceptOffer')}
            </button>
          </form>
          <form action={respondToOffer}>
            <input type="hidden" name="org" value={hidden.org} />
            <input type="hidden" name="programId" value={hidden.programId} />
            <input type="hidden" name="locale" value={hidden.locale} />
            <input type="hidden" name="answer" value="decline" />
            <button type="submit" className="rounded-md border border-slate-400 bg-white px-5 py-3 font-medium text-slate-800 hover:bg-slate-100">
              {t('declineOffer')}
            </button>
          </form>
          <p className="text-sm">{t('declineNote')}</p>
        </section>
      );
    }
    const key = { accepted: 'offerAccepted', declined: 'offerDeclined', expired: 'offerExpired', withdrawn: 'offerWithdrawn' }[offer.status];
    const cohort = offer.status === 'accepted' && enrollment?.status === 'active' ? enrollment.cohort : undefined;
    return (
      <section role="status" className={`${box} border-slate-200 bg-white`}>
        <h2 className="text-lg font-semibold">{t(`${key}Title`)}</h2>
        <p>{t(`${key}Body`)}</p>
        {cohort !== undefined && (
          <div className="rounded-md bg-slate-50 p-3">
            {cohort ? (
              <>
                <p className="font-medium">{t.rich('enrolledCohort', { name: cohort.name, b: (c) => <bdi>{c}</bdi> })}</p>
                {(cohort.startsOn || cohort.endsOn) && (
                  <p className="text-sm text-slate-700">{t('enrolledDates', {
                    start: cohort.startsOn ? formatDate(cohort.startsOn, locale) : '…',
                    end: cohort.endsOn ? formatDate(cohort.endsOn, locale) : '…',
                  })}</p>
                )}
              </>
            ) : (
              <p>{t('enrolledNoCohort')}</p>
            )}
          </div>
        )}
      </section>
    );
  }
  // "Selected" always comes with an offer once released; anything else would be a gap, so stay neutral.
  const key = outcome === 'waitlisted' ? 'waitlisted' : outcome === 'rejected' ? 'rejected' : 'inReview';
  return (
    <section role="status" className={`${box} border-slate-200 bg-white`}>
      <h2 className="text-lg font-semibold">{t(`${key}Title`)}</h2>
      <p>{t(`${key}Body`)}</p>
    </section>
  );
}

/**
 * What the applicant agreed to, and the way out. Withdrawing deletes data, so each
 * withdrawal says what it deletes and needs its own confirmation.
 */
async function Privacy({ consents, texts, locale, timezone, notice, hidden, offerAccepted }: {
  consents: MyApplicationView['consents'];
  texts: MyApplicationView['consentTexts'];
  locale: string;
  timezone: string;
  notice?: string;
  hidden: { org: string; programId: string; locale: string };
  offerAccepted: boolean;
}) {
  const t = await getTranslations('Apply');
  const purposes: ConsentPurpose[] = ['application_processing', 'program_participation', 'impact_followup'];
  const Hidden = ({ purpose }: { purpose: ConsentPurpose }) => (
    <>
      <input type="hidden" name="org" value={hidden.org} />
      <input type="hidden" name="programId" value={hidden.programId} />
      <input type="hidden" name="locale" value={hidden.locale} />
      <input type="hidden" name="purpose" value={purpose} />
    </>
  );
  return (
    <section id="privacy" aria-labelledby="privacy-title" className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
      <h2 id="privacy-title" className="text-lg font-semibold">{t('privacyTitle')}</h2>
      <p className="text-sm text-slate-600">{t('privacyIntro')}</p>
      {notice && (
        <p role={notice === 'saved' ? 'status' : 'alert'} className={notice === 'saved' ? 'text-sm text-green-800' : 'text-sm text-red-700'}>
          {t(`privacyNotice.${notice === 'saved' || notice === 'confirm' ? notice : 'failed'}`)}
        </p>
      )}
      <ul className="divide-y divide-slate-200">
        {purposes.map((purpose) => {
          const record = consents.find((c) => c.purpose === purpose);
          const active = record && !record.withdrawnAt;
          // Participation is only asked for when accepting a place.
          if (!record && purpose === 'program_participation') return null;
          return (
            <li key={purpose} className="space-y-2 py-4">
              <h3 className="font-medium">{t(`purposes.${purpose}`)}</h3>
              <p className="text-sm text-slate-600">
                {!record ? t('consentNotGiven')
                  : active ? t('consentGiven', { when: formatInstant(record.grantedAt, timezone, locale), version: record.version })
                  : t('consentWithdrawn', { when: formatInstant(record.withdrawnAt!, timezone, locale) })}
              </p>
              {active && (purpose !== 'program_participation' || offerAccepted) && (
                <form action={changeConsent} className="space-y-2">
                  <Hidden purpose={purpose} />
                  <input type="hidden" name="action" value="withdraw" />
                  <p className="text-sm text-amber-900">{t(`withdrawEffect.${purpose}`)}</p>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="confirm" required className="mt-1 h-4 w-4" />
                    {t('withdrawConfirm')}
                  </label>
                  <button type="submit" className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50">
                    {t('withdrawButton')}
                  </button>
                </form>
              )}
              {!active && purpose === 'impact_followup' && consents.some((c) => c.purpose === 'application_processing' && !c.withdrawnAt) && (
                <form action={changeConsent} className="space-y-2">
                  <Hidden purpose={purpose} />
                  <input type="hidden" name="action" value="grant" />
                  <input type="hidden" name="textId" value={texts.impact_followup.id} />
                  <p className="whitespace-pre-line rounded-md bg-slate-50 p-3 text-sm">{texts.impact_followup.body[locale as keyof typeof texts.impact_followup.body] ?? texts.impact_followup.body.en}</p>
                  <button type="submit" className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-100">
                    {t('optInButton')}
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
