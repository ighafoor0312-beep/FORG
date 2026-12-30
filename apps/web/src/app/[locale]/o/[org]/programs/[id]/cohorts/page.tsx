import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { CohortListView, CohortView, ProgramView, RosterView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/time';
import { createCohort, moveParticipant, setCohortStaff, updateCohort } from './actions';
import { COHORT_ERRORS, COHORT_NOTICES, type CohortError, type CohortNotice } from './codes';

interface Member { userId: string; email: string; status: string }

const input = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2';
const button = 'rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800';
const secondary = 'rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100';

/**
 * A program's cohorts and participants. Managers add and change cohorts, choose
 * their instructors and mentors, and move participants; instructors and mentors see
 * only their own cohorts. Every form works without JavaScript.
 */
export default async function CohortsPage({ params, searchParams }: PageProps<'/[locale]/o/[org]/programs/[id]/cohorts'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Cohorts');
  const query = await searchParams;
  const error = COHORT_ERRORS.find((k) => k === query.error) as CohortError | undefined;
  const notice = COHORT_NOTICES.find((k) => k === query.ok) as CohortNotice | undefined;
  /** Where the message belongs: next to the form that was used (a cohort id or "participants"), else at the top. */
  const at = typeof query.at === 'string' ? query.at : 'top';

  const o = encodeURIComponent(org);
  const base = `/o/${o}/programs/${encodeURIComponent(id)}`;
  const [program, cohorts, roster] = await Promise.all([
    api<ProgramView>(base), api<CohortListView>(`${base}/cohorts`), api<RosterView>(`${base}/enrollments`),
  ]);
  if ([program.status, cohorts.status, roster.status].includes(401)) redirect(`/${locale}/sign-in`);
  if (program.status !== 200 || !program.data || cohorts.status !== 200 || !cohorts.data) notFound();
  const p = program.data;
  // Staff with no cohorts in this program get 404 for the roster: show the page without it.
  const people = roster.status === 200 ? roster.data : null;
  const manage = cohorts.data.canManage && p.status !== 'archived';
  const members = manage
    ? ((await api<{ items: Member[] }>(`/o/${o}/members`)).data?.items ?? []).filter((m) => m.status === 'active')
    : [];

  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="programId" value={p.id} />
    </>
  );
  const active = (cohortId: string) => people?.activeByCohort[cohortId] ?? 0;
  const dates = (c: CohortView) =>
    c.startsOn || c.endsOn
      ? t('dates', { start: c.startsOn ? formatDate(c.startsOn, locale) : '…', end: c.endsOn ? formatDate(c.endsOn, locale) : '…' })
      : t('noDates');
  const cohortName = (cohortId: string | null) =>
    cohortId ? cohorts.data!.items.find((c) => c.id === cohortId)?.name ?? '' : t('noCohort');

  const flash = (where: string) => at !== where ? null : (
    <>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error}`)}</p>}
      {notice && <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">{t(`notices.${notice}`)}</p>}
    </>
  );

  const fields = (c?: CohortView) => (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-medium sm:col-span-2">{t('name')}
        <input name="name" required maxLength={120} defaultValue={c?.name} dir="auto" className={input} />
      </label>
      <label className="block text-sm font-medium">{t('capacity')}
        <input name="capacity" type="number" min={1} inputMode="numeric" defaultValue={c?.capacity ?? ''} className={input} />
        <span className="mt-1 block text-xs font-normal text-slate-600">{t('capacityHint')}</span>
      </label>
      <span className="hidden sm:block" />
      <label className="block text-sm font-medium">{t('startsOn')}
        <input name="startsOn" type="date" defaultValue={c?.startsOn ?? ''} className={input} />
      </label>
      <label className="block text-sm font-medium">{t('endsOn')}
        <input name="endsOn" type="date" defaultValue={c?.endsOn ?? ''} className={input} />
      </label>
    </div>
  );

  return (
    <section className="space-y-6">
      <Link href={`/${locale}${base}`} className="text-sm text-blue-700 underline"><bdi>{p.name}</bdi></Link>
      <div>
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <p className="mt-1 text-slate-600">{t('intro')}</p>
      </div>

      {flash('top')}

      {cohorts.data.items.length === 0 && <p className="text-slate-600">{manage ? t('emptyCanManage') : t('empty')}</p>}

      <ul className="grid gap-4 md:grid-cols-2">
        {cohorts.data.items.map((c) => {
          const staffOf = (role: 'instructor' | 'mentor') => c.staff.filter((s) => s.role === role);
          return (
            <li key={c.id} id={`cohort-${c.id}`} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
              {flash(c.id)}
              <div>
                <h2 className="text-lg font-semibold"><bdi>{c.name}</bdi></h2>
                <p className="text-sm text-slate-600">{dates(c)}</p>
                <p className="text-sm">
                  {c.capacity != null ? t('placesUsed', { count: active(c.id), capacity: c.capacity }) : t('participants', { count: active(c.id) })}
                </p>
              </div>
              <dl className="space-y-1 text-sm">
                {(['instructor', 'mentor'] as const).map((role) => (
                  <div key={role} className="flex flex-wrap gap-x-2">
                    <dt className="text-slate-600">{t(`roles.${role}`)}:</dt>
                    <dd>{staffOf(role).length ? staffOf(role).map((s) => s.email).join(', ') : t('nobody')}</dd>
                  </div>
                ))}
              </dl>
              <Link href={`/${locale}/o/${org}/programs/${p.id}/cohorts/${c.id}`} className="block text-sm font-medium text-blue-700 underline">
                {t('sessionsLink')}
              </Link>
              <Link href={`/${locale}/o/${org}/programs/${p.id}/cohorts/${c.id}/progress`} className="block text-sm font-medium text-blue-700 underline">
                {t('progressLink')}
              </Link>
              {manage && (
                <>
                  <details className="rounded-md border border-slate-200 p-3">
                    <summary className="cursor-pointer text-sm font-medium text-blue-800">{t('edit')}</summary>
                    <form action={updateCohort} className="mt-3 space-y-3">
                      {hidden}
                      <input type="hidden" name="cohortId" value={c.id} />
                      {fields(c)}
                      <button className={button}>{t('save')}</button>
                    </form>
                  </details>
                  <details className="rounded-md border border-slate-200 p-3">
                    <summary className="cursor-pointer text-sm font-medium text-blue-800">{t('chooseStaff')}</summary>
                    <form action={setCohortStaff} className="mt-3 space-y-3">
                      {hidden}
                      <input type="hidden" name="cohortId" value={c.id} />
                      {(['instructor', 'mentor'] as const).map((role) => (
                        <fieldset key={role}>
                          <legend className="text-sm font-medium">{t(`roles.${role}`)}</legend>
                          <div className="mt-1 max-h-48 space-y-1 overflow-y-auto">
                            {members.map((m) => (
                              <label key={m.userId} className="flex items-center gap-2 text-sm">
                                <input type="checkbox" name={role} value={m.userId}
                                  defaultChecked={staffOf(role).some((s) => s.userId === m.userId)} />
                                <span>{m.email}</span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ))}
                      <p className="text-xs text-slate-600">{t('staffHint')}</p>
                      <button className={button}>{t('saveStaff')}</button>
                    </form>
                  </details>
                </>
              )}
            </li>
          );
        })}
      </ul>

      {manage && (
        <form action={createCohort} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold">{t('add')}</h2>
          {hidden}
          {fields()}
          <button className={button}>{t('create')}</button>
        </form>
      )}

      {people && (
        <div id="participants" className="space-y-3">
          <h2 className="text-lg font-semibold">{t('participantsTitle')}</h2>
          {flash('participants')}
          {people.canManage && (people.activeByCohort.none ?? 0) > 0 && (
            <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {t('unplaced', { count: people.activeByCohort.none ?? 0 })}
            </p>
          )}
          {people.items.length === 0 ? (
            <p className="text-slate-600">{t('noParticipants')}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-start text-slate-600">
                  <tr>
                    <th className="px-4 py-2 text-start font-medium">{t('columns.name')}</th>
                    <th className="px-4 py-2 text-start font-medium">{t('columns.email')}</th>
                    <th className="px-4 py-2 text-start font-medium">{t('columns.cohort')}</th>
                    <th className="px-4 py-2 text-start font-medium">{t('columns.status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {people.items.map((e) => (
                    <tr key={e.id}>
                      <td className="px-4 py-2">
                        <Link href={`/${locale}/o/${org}/programs/${p.id}/participants/${e.id}`} className="text-blue-800 underline"><bdi>{e.fullName || t('erased')}</bdi></Link>
                      </td>
                      <td className="px-4 py-2"><bdi>{e.email}</bdi></td>
                      <td className="px-4 py-2">
                        {manage && e.status === 'active' ? (
                          <form action={moveParticipant} className="flex flex-wrap items-center gap-2">
                            {hidden}
                            <input type="hidden" name="enrollmentId" value={e.id} />
                            <label className="sr-only" htmlFor={`move-${e.id}`}>{t('moveTo', { name: e.fullName })}</label>
                            <select id={`move-${e.id}`} name="cohortId" defaultValue={e.cohortId ?? 'none'}
                              className="rounded-md border border-slate-300 px-2 py-1">
                              {cohorts.data!.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                              <option value="none">{t('noCohort')}</option>
                            </select>
                            <button className={secondary}>{t('move')}</button>
                          </form>
                        ) : (
                          <bdi>{cohortName(e.cohortId)}</bdi>
                        )}
                      </td>
                      <td className="px-4 py-2">{t(`statuses.${e.status}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
