import {
  renderApplicationReceived, renderDecisionReleased, renderEnrollmentWelcome, renderReviewAssigned, renderSignInCode, type Mailer,
} from '../mail/index.js';
import { GiveUp, type Handlers } from './outbox-worker.js';

export function createHandlers(mailer: Mailer, webBaseUrl = 'http://localhost:3000'): Handlers {
  return {
    'email.sign_in_code': async ({ to, code, locale, expiresAt }) => {
      // A late code is useless and confusing; the person can ask for a new one.
      if (new Date(expiresAt).getTime() <= Date.now()) throw new GiveUp('Sign-in code expired before delivery');
      await mailer.send({ to, ...renderSignInCode(locale, code), tag: 'sign-in-code' });
    },
    'email.application_received': async ({ to, locale, ...details }) => {
      await mailer.send({ to, ...renderApplicationReceived(locale, details), tag: 'application-received' });
    },
    'email.decision_released': async ({ to, locale, orgSlug, programId, expiresAt, timezone, ...r }) => {
      const link = `${webBaseUrl}/${locale}/p/${orgSlug}/${programId}/apply`;
      // The deadline in the applicant's language and the program's time zone, named.
      // (dateStyle cannot be combined with timeZoneName, so the zone's name is looked up on its own.)
      let deadline: string | null = null;
      if (expiresAt) {
        const when = new Date(expiresAt);
        const zone = new Intl.DateTimeFormat(locale, { timeZone: timezone, timeZoneName: 'long' })
          .formatToParts(when).find((p) => p.type === 'timeZoneName')?.value ?? timezone;
        deadline = `${new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short', timeZone: timezone }).format(when)} (${zone})`;
      }
      await mailer.send({ to, ...renderDecisionReleased(locale, { ...r, link, deadline }), tag: `decision-${r.outcome}` });
    },
    'email.enrollment_welcome': async ({ to, locale, orgSlug, programId, startsOn, ...w }) => {
      const link = `${webBaseUrl}/${locale}/p/${orgSlug}/${programId}/apply`;
      // A calendar date: format it at noon UTC so no time zone moves it to another day.
      const starts = startsOn
        ? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${startsOn}T12:00:00Z`))
        : null;
      await mailer.send({ to, ...renderEnrollmentWelcome(locale, { ...w, link, starts }), tag: 'enrollment-welcome' });
    },
    'email.review_assigned': async ({ to, locale, programName, label, orgSlug, applicationId }) => {
      const link = `${webBaseUrl}/${locale}/o/${orgSlug}/applications/${applicationId}`;
      await mailer.send({ to, ...renderReviewAssigned(locale, { programName, label, link }), tag: 'review-assigned' });
    },
  };
}
