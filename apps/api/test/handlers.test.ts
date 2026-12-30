import { describe, expect, it } from 'vitest';
import type { MailMessage } from '../src/mail/mailer.js';
import { createHandlers } from '../src/worker/handlers.js';

/** Renders every email the worker sends, as the person would receive it, without a database. */
describe('email handlers', () => {
  const sent: MailMessage[] = [];
  const handlers = createHandlers({ send: async (m) => { sent.push(m); } }, 'https://app.example');

  it('sends decisions in every language, with the deadline in the program time zone', async () => {
    for (const locale of ['en', 'fa-AF', 'ps'] as const) {
      for (const outcome of ['selected', 'waitlisted', 'rejected'] as const) {
        sent.length = 0;
        await handlers['email.decision_released']({
          to: 'a@example.test', locale, name: 'Sara', outcome, programName: 'English', organizationName: 'FOROZ',
          orgSlug: 'foroz', programId: 'p1', timezone: 'Asia/Kabul',
          expiresAt: outcome === 'selected' ? '2027-01-06T10:00:00.000Z' : null,
        });
        expect(sent).toHaveLength(1);
        expect(sent[0]!.text).toContain('Sara');
        if (outcome !== 'rejected') expect(sent[0]!.text).toContain(`https://app.example/${locale}/p/foroz/p1/apply`);
      }
    }
    sent.length = 0;
    await handlers['email.decision_released']({
      to: 'a@example.test', locale: 'en', name: 'Sara', outcome: 'selected', programName: 'English', organizationName: 'FOROZ',
      orgSlug: 'foroz', programId: 'p1', timezone: 'Asia/Kabul', expiresAt: '2027-01-06T10:00:00.000Z',
    });
    // 10:00 UTC is 14:30 in Kabul.
    expect(sent[0]!.text).toMatch(/January 6, 2027.*2:30\s?PM \(Afghanistan Time\)/);
  });

  it('welcomes new participants in every language, with their cohort when they have one', async () => {
    for (const locale of ['en', 'fa-AF', 'ps'] as const) {
      for (const cohortName of ['Morning group', null]) {
        sent.length = 0;
        await handlers['email.enrollment_welcome']({
          to: 'a@example.test', locale, name: 'Sara', programName: 'English', organizationName: 'FOROZ',
          orgSlug: 'foroz', programId: 'p1', cohortName, startsOn: cohortName ? '2027-02-01' : null,
        });
        expect(sent).toHaveLength(1);
        expect(sent[0]!.text).toContain('Sara');
        expect(sent[0]!.text).toContain(`https://app.example/${locale}/p/foroz/p1/apply`);
        if (cohortName) expect(sent[0]!.text).toContain(cohortName);
      }
    }
    sent.length = 0;
    await handlers['email.enrollment_welcome']({
      to: 'a@example.test', locale: 'en', name: 'Sara', programName: 'English', organizationName: 'FOROZ',
      orgSlug: 'foroz', programId: 'p1', cohortName: 'Morning group', startsOn: '2027-02-01',
    });
    // A calendar date stays on its day whatever the server's time zone.
    expect(sent[0]!.text).toContain('Your group is Morning group, starting on February 1, 2027.');
  });
});
