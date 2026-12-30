import {
  formatCalendarDate, formatInstantLong, renderApplicationReceived, renderCertificateIssued, renderCertificateRevoked, renderDecisionReleased, renderEnrollmentWelcome, renderReviewAssigned, renderSessionChanged, renderSessionReminder, renderSignInCode, type Mailer,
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
      const deadline = expiresAt ? formatInstantLong(new Date(expiresAt), timezone, locale) : null;
      await mailer.send({ to, ...renderDecisionReleased(locale, { ...r, link, deadline }), tag: `decision-${r.outcome}` });
    },
    'email.enrollment_welcome': async ({ to, locale, orgSlug, programId, startsOn, ...w }) => {
      const link = `${webBaseUrl}/${locale}/p/${orgSlug}/${programId}/apply`;
      const starts = startsOn ? formatCalendarDate(startsOn, locale) : null;
      await mailer.send({ to, ...renderEnrollmentWelcome(locale, { ...w, link, starts }), tag: 'enrollment-welcome' });
    },
    'email.session_reminder': async ({ to, locale, startsAt, durationMinutes, timezone, ...s }) => {
      // A reminder for a session that has already begun helps nobody.
      if (new Date(startsAt).getTime() <= Date.now()) throw new GiveUp('Session started before the reminder went out');
      await mailer.send({
        to, tag: 'session-reminder',
        ...renderSessionReminder(locale, {
          ...s, when: formatInstantLong(new Date(startsAt), timezone, locale), minutes: new Intl.NumberFormat(locale).format(durationMinutes), link: `${webBaseUrl}/${locale}/me`,
        }),
      });
    },
    'email.session_changed': async ({ to, locale, startsAt, previousStartsAt, durationMinutes, timezone, ...s }) => {
      await mailer.send({
        to, tag: `session-${s.change}`,
        ...renderSessionChanged(locale, {
          ...s, when: formatInstantLong(new Date(startsAt), timezone, locale), minutes: new Intl.NumberFormat(locale).format(durationMinutes), link: `${webBaseUrl}/${locale}/me`,
          previous: previousStartsAt ? formatInstantLong(new Date(previousStartsAt), timezone, locale) : null,
        }),
      });
    },
    'email.certificate_issued': async ({ to, locale, code, ...c }) => {
      await mailer.send({
        to, tag: 'certificate-issued',
        ...renderCertificateIssued(locale, {
          ...c, code, link: `${webBaseUrl}/${locale}/me/certificates/${code}`, verifyLink: `${webBaseUrl}/${locale}/verify/${code}`,
        }),
      });
    },
    'email.certificate_revoked': async ({ to, locale, ...c }) => {
      await mailer.send({ to, tag: 'certificate-revoked', ...renderCertificateRevoked(locale, { ...c, link: `${webBaseUrl}/${locale}/me` }) });
    },
    'email.review_assigned': async ({ to, locale, programName, label, orgSlug, applicationId }) => {
      const link = `${webBaseUrl}/${locale}/o/${orgSlug}/applications/${applicationId}`;
      await mailer.send({ to, ...renderReviewAssigned(locale, { programName, label, link }), tag: 'review-assigned' });
    },
  };
}
