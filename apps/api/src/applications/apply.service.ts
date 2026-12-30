import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { applications, offers, reviewAssignments, reviews, withTenant, type DbHandle, type Tx } from '@foroz/db';
import {
  checkAnswers,
  type Answers,
  type ApplicationFieldErrors,
  type ApplicationInput,
  type ConsentPurpose,
  type ConsentRecordView,
  type ConsentTextView,
  type FormQuestion,
  type Locale,
  type MyApplicationView,
} from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { AuthContext, TenantContext } from '../common/request.js';
import { AuditService } from '../audit/index.js';
import { enqueue } from '../outbox/index.js';
import { acceptingApplications, findProgram, type ProgramSummary } from '../programs/index.js';
import { findActiveOrg } from '../tenancy/index.js';
import { ConsentsService } from '../consents/index.js';
import { EnrollmentService } from '../enrollment/index.js';
import { CompletionService } from '../completion/index.js';
import { FormsService } from './forms.service.js';
import { DecisionsService } from './decisions.service.js';
import { FieldCipher } from '../common/field-cipher.js';

const notFound = () => new NotFoundException({ detail: 'Not found.' });
const closed = () => new ConflictException({ code: 'closed', detail: 'This program is not accepting applications.' });
const alreadySubmitted = () => new ConflictException({ code: 'already_submitted', detail: 'This application was already submitted.' });

type Org = { id: string; slug: string; name: string };
type Row = typeof applications.$inferSelect;
type Form = Awaited<ReturnType<typeof FormsService.latest>>;

interface Scope {
  tx: Tx;
  org: Org;
  program: ProgramSummary;
  form: Form;
  questions: FormQuestion[];
  row: Row | null;
  /** The newest decision the applicant has been told, and their newest offer. */
  decision: Awaited<ReturnType<typeof DecisionsService.latestDecision>>;
  offer: Awaited<ReturnType<typeof DecisionsService.latestOffer>>;
  consentTexts: Record<ConsentPurpose, ConsentTextView>;
  consents: ConsentRecordView[];
  enrollment: MyApplicationView['enrollment'];
}

/**
 * An applicant's own application to one program. The applicant is any signed-in
 * user: applying never gives access to anything but their own application.
 */
@Injectable()
export class ApplyService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly audit: AuditService,
    private readonly cipher: FieldCipher,
  ) {}

  private async inScope<T>(slug: string, auth: AuthContext, programId: string, fn: (s: Scope) => Promise<T>): Promise<T> {
    const org = await findActiveOrg(this.handle.db, slug);
    if (!org) throw notFound();
    return withTenant(this.handle.db, { organizationId: org.id, userId: auth.userId }, async (tx) => {
      const program = await findProgram(tx, org.id, programId);
      if (!program) throw notFound();
      const [row] = await tx
        .select()
        .from(applications)
        .where(and(
          eq(applications.organizationId, org.id),
          eq(applications.programId, programId),
          eq(applications.applicantUserId, auth.userId),
        ))
        .for('update');
      // Unpublished programs stay hidden, except from people who already applied.
      if (program.status !== 'published' && (!row || row.status === 'draft')) throw notFound();
      const form = await FormsService.latest(tx, org.id, programId);
      let decision: Scope['decision'] = null;
      let offer: Scope['offer'] = null;
      if (row && row.status !== 'draft') {
        await DecisionsService.expireOffers(tx, org.id);
        decision = await DecisionsService.latestDecision(tx, row.id, true);
        offer = await DecisionsService.latestOffer(tx, row.id);
      }
      const consentTexts = await ConsentsService.current(tx, org.id);
      const consents = row ? await ConsentsService.forApplication(tx, row.id) : [];
      const enrollment = row ? await EnrollmentService.forApplication(tx, org.id, row.id) : null;
      return fn({
        tx, org, program, form, questions: (form?.questions as FormQuestion[] | undefined) ?? [], row: row ?? null, decision, offer,
        consentTexts, consents, enrollment,
      });
    });
  }

  private view(s: Scope, auth: AuthContext, row: Row | null, formChanged = false): MyApplicationView {
    return {
      organization: { slug: s.org.slug, name: s.org.name },
      program: {
        id: s.program.id,
        name: s.program.name,
        timezone: s.program.timezone,
        applicationsCloseAt: s.program.applicationsCloseAt?.toISOString() ?? null,
        applicationsOpen: acceptingApplications(s.program),
      },
      email: auth.email,
      form: { version: s.form?.version ?? 0, questions: s.questions },
      application: row && {
        status: row.status,
        fullName: row.fullName,
        phone: this.cipher.openText(row.organizationId, row.phone),
        answers: this.cipher.openJson<Answers>(row.organizationId, row.answers),
        submittedAt: row.submittedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      },
      formChanged,
      decision: s.decision?.releasedAt ? { outcome: s.decision.outcome, releasedAt: s.decision.releasedAt.toISOString() } : null,
      offer: s.offer ? { status: s.offer.status, expiresAt: s.offer.expiresAt.toISOString() } : null,
      consentTexts: s.consentTexts,
      consents: s.consents,
      enrollment: s.enrollment,
    };
  }

  /**
   * Accepts or declines the applicant's open offer. Accepting enrolls them and places
   * them in a cohort in the same transaction; the welcome email goes out after commit.
   * A declined place goes back to the program.
   */
  async respond(slug: string, auth: AuthContext, programId: string, answer: 'accepted' | 'declined', consent?: { textId: string; locale: Locale }) {
    return this.inScope(slug, auth, programId, async (s) => {
      if (!s.offer || s.offer.status !== 'pending') {
        throw new ConflictException({
          code: s.offer?.status === 'expired' ? 'expired' : 'no_offer',
          detail: s.offer?.status === 'expired' ? 'This offer has expired.' : 'There is no open offer to answer.',
        });
      }
      // Taking part needs consent to the participation text; declining needs nothing.
      if (answer === 'accepted') {
        if (!consent) throw new BadRequestException({ detail: 'Consent to take part is needed.', fields: { consent: 'required' } });
        await ConsentsService.grant(s.tx, {
          organizationId: s.org.id, userId: auth.userId, applicationId: s.row!.id,
          purpose: 'program_participation', textId: consent.textId, locale: consent.locale,
        });
      }
      const [offer] = await s.tx.update(offers)
        .set({ status: answer, respondedAt: new Date(), updatedAt: new Date() })
        .where(eq(offers.id, s.offer.id))
        .returning();
      const tenant = this.tenant(s, auth);
      await this.audit.record(s.tx, tenant, {
        action: `offer.${answer}`, targetType: 'application', targetId: s.row!.id, after: { offerId: s.offer.id },
      });
      if (answer === 'accepted') {
        const enrolled = await EnrollmentService.enroll(s.tx, {
          organizationId: s.org.id, programId, applicationId: s.row!.id, userId: auth.userId, fullName: s.row!.fullName, locale: consent!.locale,
        });
        await this.audit.record(s.tx, tenant, {
          action: enrolled.rejoined ? 'enrollment.rejoined' : 'enrollment.created', targetType: 'enrollment', targetId: enrolled.id,
          after: { programId, cohortId: enrolled.cohort?.id ?? null },
        });
        await enqueue(s.tx, 'email.enrollment_welcome', {
          to: auth.email, locale: consent!.locale, name: s.row!.fullName,
          programName: s.program.name, organizationName: s.org.name, orgSlug: s.org.slug, programId,
          cohortName: enrolled.cohort?.name ?? null, startsOn: enrolled.cohort?.startsOn ?? null,
        });
      }
      return this.view({
        ...s, offer: offer ?? s.offer,
        consents: await ConsentsService.forApplication(s.tx, s.row!.id),
        enrollment: await EnrollmentService.forApplication(s.tx, s.org.id, s.row!.id),
      }, auth, s.row);
    });
  }

  /** Opting in later to an optional purpose. Required purposes are agreed to when submitting or accepting. */
  async grantConsent(slug: string, auth: AuthContext, programId: string, purpose: ConsentPurpose, textId: string, locale: Locale) {
    return this.inScope(slug, auth, programId, async (s) => {
      if (purpose !== 'impact_followup') throw new BadRequestException({ detail: 'This consent is given when you submit or accept.' });
      if (!s.row || s.row.status !== 'submitted') throw new ConflictException({ code: 'not_submitted', detail: 'Submit your application first.' });
      const { created } = await ConsentsService.grant(s.tx, {
        organizationId: s.org.id, userId: auth.userId, applicationId: s.row.id, purpose, textId, locale,
      });
      if (created) {
        await this.audit.record(s.tx, this.tenant(s, auth), {
          action: 'consent.granted', targetType: 'application', targetId: s.row.id, after: { purpose },
        });
      }
      return this.view({ ...s, consents: await ConsentsService.forApplication(s.tx, s.row.id) }, auth, s.row);
    });
  }

  /**
   * Withdrawing consent starts deletion of the data that purpose covers (architecture
   * document, "Privacy"). For application processing that is the application itself:
   * it is withdrawn, its answers and contact details are erased and its reviews deleted,
   * in the same transaction. What stays is the bare record that an application existed,
   * which keeps counts and the audit trail honest without saying anything about the person.
   */
  async withdrawConsent(slug: string, auth: AuthContext, programId: string, purpose: ConsentPurpose) {
    return this.inScope(slug, auth, programId, async (s) => {
      const row = s.row;
      if (!row || row.status === 'draft' || !(await ConsentsService.isActive(s.tx, row.id, purpose))) {
        throw new ConflictException({ code: 'not_active', detail: 'You have not given this consent.' });
      }
      const now = new Date();
      let updated = row;
      let offer = s.offer;
      if (purpose === 'application_processing') {
        // Everything else rests on the application, so every purpose ends with it.
        await ConsentsService.withdraw(s.tx, row.id, ['application_processing', 'program_participation', 'impact_followup']);
        [updated = row] = await s.tx.update(applications)
          .set({ status: 'withdrawn', withdrawnAt: now, fullName: '', phone: '', answers: {}, updatedAt: now })
          .where(eq(applications.id, row.id))
          .returning();
        const freed = await s.tx.update(offers).set({ status: 'withdrawn', updatedAt: now })
          .where(and(eq(offers.applicationId, row.id), inArray(offers.status, ['pending', 'accepted'])))
          .returning();
        offer = freed[0] ?? offer;
        await s.tx.delete(reviews).where(eq(reviews.applicationId, row.id));
        await s.tx.delete(reviewAssignments).where(eq(reviewAssignments.applicationId, row.id));
        await EnrollmentService.withdraw(s.tx, row.id, 'application_withdrawn', auth.userId, { erase: true });
        await CompletionService.eraseHolderForApplication(s.tx, row.id);
      } else if (purpose === 'program_participation') {
        // Leaving the program frees the place.
        await ConsentsService.withdraw(s.tx, row.id, ['program_participation']);
        await EnrollmentService.withdraw(s.tx, row.id, 'consent_withdrawn', auth.userId);
        const left = await s.tx.update(offers).set({ status: 'declined', respondedAt: now, updatedAt: now })
          .where(and(eq(offers.applicationId, row.id), eq(offers.status, 'accepted')))
          .returning();
        offer = left[0] ?? offer;
      } else {
        await ConsentsService.withdraw(s.tx, row.id, [purpose]);
      }
      await this.audit.record(s.tx, this.tenant(s, auth), {
        action: 'consent.withdrawn', targetType: 'application', targetId: row.id, after: { purpose },
      });
      return this.view({
        ...s, offer,
        consents: await ConsentsService.forApplication(s.tx, row.id),
        enrollment: await EnrollmentService.forApplication(s.tx, s.org.id, row.id),
      }, auth, updated);
    });
  }

  private tenant(s: Scope, auth: AuthContext): TenantContext {
    return { organizationId: s.org.id, slug: s.org.slug, userId: auth.userId, roles: [] };
  }

  async get(slug: string, auth: AuthContext, programId: string): Promise<MyApplicationView> {
    return this.inScope(slug, auth, programId, async (s) => {
      let row = s.row;
      let formChanged = false;
      // A draft follows its form to the newest version; answers to removed questions go.
      if (row?.status === 'draft' && row.formId !== (s.form?.id ?? null)) {
        const { answers } = checkAnswers(s.questions, this.cipher.openJson<Answers>(s.org.id, row.answers), false);
        const [updated] = await s.tx
          .update(applications)
          .set({ formId: s.form?.id ?? null, answers, updatedAt: new Date() })
          .where(eq(applications.id, row.id))
          .returning();
        row = updated ?? row;
        formChanged = true;
      }
      return this.view(s, auth, row ?? null, formChanged);
    });
  }

  /** Saves whatever is valid so far. Invalid answers are left out and reported. */
  async saveDraft(slug: string, auth: AuthContext, programId: string, input: ApplicationInput) {
    return this.inScope(slug, auth, programId, async (s) => {
      if (!acceptingApplications(s.program)) throw closed();
      if (s.row && s.row.status !== 'draft') throw alreadySubmitted();
      const { answers, errors } = checkAnswers(s.questions, input.answers, false);
      const row = await this.write(s, auth, programId, input, answers, 'draft');
      const fields: ApplicationFieldErrors = Object.keys(errors).length ? { answers: errors } : {};
      return { ...this.view(s, auth, row, input.formVersion !== (s.form?.version ?? 0)), fields };
    });
  }

  async submit(slug: string, auth: AuthContext, programId: string, input: ApplicationInput) {
    return this.inScope(slug, auth, programId, async (s) => {
      if (!acceptingApplications(s.program)) throw closed();
      if (s.row && s.row.status !== 'draft') throw alreadySubmitted();
      if (input.formVersion !== (s.form?.version ?? 0)) {
        throw new ConflictException({ code: 'form_changed', detail: 'The form changed. Review your answers and submit again.' });
      }
      const { answers, errors } = checkAnswers(s.questions, input.answers, true);
      const fields: ApplicationFieldErrors = {};
      if (input.fullName.length < 2) fields.fullName = 'required';
      if (Object.keys(errors).length) fields.answers = errors;
      if (!input.consents.application_processing) fields.consent = 'required';
      if (Object.keys(fields).length) throw new BadRequestException({ detail: 'Some answers need attention.', fields });

      const row = await this.write(s, auth, programId, input, answers, 'submitted');
      const tenant = this.tenant(s, auth);
      for (const purpose of ['application_processing', 'impact_followup'] as const) {
        const textId = input.consents[purpose];
        if (textId) {
          await ConsentsService.grant(s.tx, {
            organizationId: s.org.id, userId: auth.userId, applicationId: row.id, purpose, textId, locale: input.locale,
          });
        }
      }
      await this.audit.record(s.tx, tenant, {
        action: 'application.submitted',
        targetType: 'application',
        targetId: row.id,
        after: {
          programId, formVersion: s.form?.version ?? 0,
          consents: (['application_processing', 'impact_followup'] as const).filter((p) => input.consents[p]),
        },
      });
      await enqueue(s.tx, 'email.application_received', {
        to: auth.email,
        locale: input.locale,
        name: input.fullName,
        programName: s.program.name,
        organizationName: s.org.name,
      });
      return this.view({ ...s, consents: await ConsentsService.forApplication(s.tx, row.id) }, auth, row);
    });
  }

  private async write(s: Scope, auth: AuthContext, programId: string, input: ApplicationInput, answers: Answers, status: 'draft' | 'submitted') {
    const values = {
      formId: s.form?.id ?? null,
      fullName: input.fullName,
      phone: this.cipher.sealText(s.org.id, input.phone),
      answers: this.cipher.sealJson(s.org.id, answers),
      locale: input.locale,
      status,
      submittedAt: status === 'submitted' ? new Date() : null,
      updatedAt: new Date(),
    };
    const [row] = s.row
      ? await s.tx.update(applications).set(values).where(eq(applications.id, s.row.id)).returning()
      : await s.tx
          .insert(applications)
          .values({ ...values, organizationId: s.org.id, programId, applicantUserId: auth.userId })
          .returning();
    if (!row) throw new Error('application write failed');
    return row;
  }
}
