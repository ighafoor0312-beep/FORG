import { z } from 'zod';

/** Request and response shapes shared by the API and the web app. */

export const Email = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const OrgSlug = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, 'Lowercase letters, digits and hyphens');

export const TenantRole = z.enum(['org_owner', 'org_admin', 'program_manager', 'reviewer', 'instructor', 'mentor']);
export type TenantRole = z.infer<typeof TenantRole>;

/** Languages with full translations. Emails and screens use the first one the person chose. */
export const Locale = z.enum(['en', 'fa-AF', 'ps']);
export type Locale = z.infer<typeof Locale>;

export const RequestCodeInput = z.object({ email: Email, locale: Locale.default('en') });
export type RequestCodeInput = z.infer<typeof RequestCodeInput>;

export const VerifyCodeInput = z.object({ email: Email, code: z.string().regex(/^\d{6}$/) });
export type VerifyCodeInput = z.infer<typeof VerifyCodeInput>;

/** A 6-digit authenticator code, or a recovery code (xxxx-xxxx) when verifying. */
export const SecondFactorCodeInput = z.object({ code: z.string().trim().min(6).max(20) });
export type SecondFactorCodeInput = z.infer<typeof SecondFactorCodeInput>;
export interface SecondFactorStatus { required: boolean; enrolled: boolean; verified: boolean; recoveryCodesLeft: number }
export interface SecondFactorSetup { secret: string; uri: string }
export interface RecoveryCodesView { recoveryCodes: string[] }
/** Codes a tenant route answers 403 with when the session still needs the second factor. */
export const SECOND_FACTOR_CODES = ['second_factor_setup_required', 'second_factor_required'] as const;

/** Phase 1: organization-scoped roles only. Program and cohort scopes arrive with those modules. */
export const AddMemberInput = z.object({ email: Email, role: TenantRole });
export type AddMemberInput = z.infer<typeof AddMemberInput>;

export const ProvisionTenantInput = z.object({
  slug: OrgSlug,
  name: z.string().trim().min(2).max(120),
  ownerEmail: Email,
  reason: z.string().trim().min(3),
});
export type ProvisionTenantInput = z.infer<typeof ProvisionTenantInput>;

// ---------- Programs ----------

export const ProgramStatus = z.enum(['draft', 'published', 'archived']);
export type ProgramStatus = z.infer<typeof ProgramStatus>;

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
export const TimeZone = z.string().refine(isTimeZone, 'Unknown time zone');

/** A calendar date, YYYY-MM-DD. */
export const CalendarDate = z.iso.date();
/** An instant with an explicit offset, e.g. 2027-02-15T23:59:00+04:30. */
export const Instant = z.iso.datetime({ offset: true });

const programFields = {
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5000),
  capacity: z.number().int().positive().max(100_000).nullable(),
  timezone: TimeZone,
  applicationsOpenAt: Instant.nullable(),
  applicationsCloseAt: Instant.nullable(),
  startsOn: CalendarDate.nullable(),
  endsOn: CalendarDate.nullable(),
  /** Completion rules. */
  minAttendancePercent: z.number().int().min(0).max(100).nullable(),
  requireCourses: z.boolean(),
  /** Who signs its certificates (optional). */
  certificateSignerName: z.string().trim().max(120),
  certificateSignerTitle: z.string().trim().max(120),
};

const orderChecks = <T extends Partial<Record<keyof typeof programFields, unknown>>>(s: z.ZodType<T>) =>
  s
    .refine(
      (p) => !p.applicationsOpenAt || !p.applicationsCloseAt
        || Date.parse(String(p.applicationsCloseAt)) > Date.parse(String(p.applicationsOpenAt)),
      { message: 'Applications must close after they open', path: ['applicationsCloseAt'] },
    )
    .refine(
      (p) => !p.startsOn || !p.endsOn || String(p.endsOn) >= String(p.startsOn),
      { message: 'The program must end on or after its start date', path: ['endsOn'] },
    );

export const CreateProgramInput = orderChecks(z.object({
  ...programFields,
  description: programFields.description.default(''),
  capacity: programFields.capacity.default(null),
  timezone: programFields.timezone.default('Asia/Kabul'),
  applicationsOpenAt: programFields.applicationsOpenAt.default(null),
  applicationsCloseAt: programFields.applicationsCloseAt.default(null),
  startsOn: programFields.startsOn.default(null),
  endsOn: programFields.endsOn.default(null),
  minAttendancePercent: programFields.minAttendancePercent.default(null),
  requireCourses: programFields.requireCourses.default(true),
  certificateSignerName: programFields.certificateSignerName.default(''),
  certificateSignerTitle: programFields.certificateSignerTitle.default(''),
}));
export type CreateProgramInput = z.infer<typeof CreateProgramInput>;

/** Any subset of fields, and optionally a status change. */
export const UpdateProgramInput = orderChecks(
  z.object({ ...programFields, status: ProgramStatus }).partial().strict(),
);
export type UpdateProgramInput = z.infer<typeof UpdateProgramInput>;

/** Allowed status changes. Publishing also needs an application window. */
export const PROGRAM_TRANSITIONS: Record<ProgramStatus, readonly ProgramStatus[]> = {
  draft: ['published', 'archived'],
  published: ['draft', 'archived'],
  archived: ['draft'],
};

export interface ProgramView {
  id: string;
  name: string;
  description: string;
  status: ProgramStatus;
  capacity: number | null;
  timezone: string;
  applicationsOpenAt: string | null;
  applicationsCloseAt: string | null;
  startsOn: string | null;
  endsOn: string | null;
  minAttendancePercent: number | null;
  requireCourses: boolean;
  certificateSignerName: string;
  certificateSignerTitle: string;
  /** Published and inside the application window right now. */
  applicationsOpen: boolean;
  createdAt: string;
  updatedAt: string;
  /** Whether the caller may edit it. */
  canEdit: boolean;
}

/** What anyone may see about a published program. */
export type PublicProgramView = Pick<
  ProgramView,
  'id' | 'name' | 'description' | 'capacity' | 'timezone' | 'applicationsOpenAt' | 'applicationsCloseAt' | 'startsOn' | 'endsOn' | 'applicationsOpen'
>;

// ---------- Application forms ----------

/**
 * Text staff write once per language. At least one language must be filled in;
 * screens fall back to another language when the viewer's is missing.
 */
export const LocalizedText = z
  .object({ en: z.string().trim().max(1000), 'fa-AF': z.string().trim().max(1000), ps: z.string().trim().max(1000) })
  .partial()
  .transform((t) => Object.fromEntries(Object.entries(t).filter(([, v]) => v)) as Partial<Record<Locale, string>>);
export type LocalizedText = Partial<Record<Locale, string>>;
const hasText = (t: LocalizedText) => Object.values(t).some(Boolean);

/** The viewer's language if written, else English, else whichever exists. */
export function pickText(t: LocalizedText | undefined, locale: string): string {
  if (!t) return '';
  return t[locale as Locale] || t.en || Object.values(t).find(Boolean) || '';
}

export const QuestionType = z.enum(['short_text', 'long_text', 'single_choice', 'multiple_choice', 'number', 'date']);
export type QuestionType = z.infer<typeof QuestionType>;
export const CHOICE_TYPES: readonly QuestionType[] = ['single_choice', 'multiple_choice'];

/** Stable across versions, so answers and reports can follow a question as it is reworded. */
const QuestionKey = z.string().regex(/^[a-z0-9_-]{1,40}$/);

export const FormQuestion = z
  .object({
    id: QuestionKey,
    type: QuestionType,
    label: LocalizedText.refine(hasText, 'Write the question in at least one language'),
    help: LocalizedText.default({}),
    required: z.boolean().default(false),
    /** Ethnicity, gender, age, location and similar: optional unless a reason is given. */
    demographic: z.boolean().default(false),
    requiredReason: LocalizedText.default({}),
    options: z
      .array(z.object({ id: QuestionKey, label: LocalizedText.refine(hasText, 'Every option needs a label') }))
      .max(30)
      .default([]),
  })
  .superRefine((q, ctx) => {
    const choice = CHOICE_TYPES.includes(q.type);
    if (choice && q.options.length < 2) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Give at least two options' });
    if (!choice && q.options.length) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Only choice questions have options' });
    if (new Set(q.options.map((o) => o.id)).size !== q.options.length) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Option ids must be unique' });
    }
    if (q.demographic && q.required && !hasText(q.requiredReason)) {
      ctx.addIssue({ code: 'custom', path: ['requiredReason'], message: 'Explain why this demographic question is required' });
    }
  });
export type FormQuestion = z.infer<typeof FormQuestion>;

export const SaveFormInput = z
  .object({
    /** The version the editor started from; saving fails if someone saved in between. */
    baseVersion: z.number().int().min(0),
    questions: z.array(FormQuestion).max(50),
  })
  .superRefine((f, ctx) => {
    const ids = f.questions.map((q) => q.id);
    ids.forEach((id, i) => {
      if (ids.indexOf(id) !== i) ctx.addIssue({ code: 'custom', path: ['questions', i, 'id'], message: 'Question ids must be unique' });
    });
  });
export type SaveFormInput = z.infer<typeof SaveFormInput>;

export interface FormView {
  /** 0 = no form saved yet. */
  version: number;
  questions: FormQuestion[];
  savedAt: string | null;
  canEdit: boolean;
}

// ---------- Applications ----------

export const ApplicationStatus = z.enum(['draft', 'submitted', 'withdrawn']);
export type ApplicationStatus = z.infer<typeof ApplicationStatus>;

/** Answers by question id. Every answer is text or a list of option ids, as a form posts them. */
export type Answers = Record<string, string | string[]>;

export const LIMITS = { shortText: 500, longText: 5000, fullName: 120, phone: 30 } as const;

export const ApplicationInput = z.object({
  /** The form version the applicant answered; submitting fails if a newer one exists. */
  formVersion: z.number().int().min(0),
  fullName: z.string().trim().max(LIMITS.fullName),
  phone: z.string().trim().max(LIMITS.phone).regex(/^[+0-9 ()-]*$/, 'Use digits, spaces, + ( ) or -'),
  answers: z.record(z.string().max(40), z.union([z.string().max(LIMITS.longText), z.array(z.string().max(40)).max(30)])),
  /** The language the applicant is using, for emails about the application. */
  locale: Locale.default('en'),
  /**
   * The consent texts the applicant agreed to, by id, so the record names the exact
   * version they read. Needed to submit; optional for an optional purpose.
   */
  consents: z.object({
    application_processing: z.uuid().nullable().default(null),
    impact_followup: z.uuid().nullable().default(null),
  }).strict().default({ application_processing: null, impact_followup: null }),
});
export type ApplicationInput = z.infer<typeof ApplicationInput>;

export type AnswerError = 'required' | 'invalid' | 'too_long';

/**
 * Checks answers against a form's questions. Drafts (final: false) may leave anything
 * empty; a submission must answer every required question. Unknown questions and
 * empty answers are dropped, so a draft can follow its form to a newer version.
 */
export function checkAnswers(questions: FormQuestion[], raw: Answers, final: boolean) {
  const answers: Answers = {};
  const errors: Record<string, AnswerError> = {};
  for (const q of questions) {
    const value = raw[q.id];
    const empty = value === undefined || (Array.isArray(value) ? value.length === 0 : value.trim() === '');
    if (empty) {
      if (final && q.required) errors[q.id] = 'required';
      continue;
    }
    const optionIds = new Set(q.options.map((o) => o.id));
    let ok: boolean;
    let clean: string | string[] = value;
    switch (q.type) {
      case 'short_text':
      case 'long_text': {
        clean = typeof value === 'string' ? value.trim() : '';
        const max = q.type === 'short_text' ? LIMITS.shortText : LIMITS.longText;
        if (typeof value === 'string' && clean.length > max) { errors[q.id] = 'too_long'; continue; }
        ok = typeof value === 'string';
        break;
      }
      case 'single_choice':
        ok = typeof value === 'string' && optionIds.has(value);
        break;
      case 'multiple_choice': {
        const list = Array.isArray(value) ? value : [value];
        ok = list.every((v) => optionIds.has(v));
        clean = [...new Set(list)];
        break;
      }
      case 'number':
        clean = typeof value === 'string' ? value.trim() : '';
        ok = /^-?\d{1,12}(\.\d{1,4})?$/.test(clean);
        break;
      case 'date':
        clean = typeof value === 'string' ? value.trim() : '';
        ok = /^\d{4}-\d{2}-\d{2}$/.test(clean) && !Number.isNaN(Date.parse(`${clean}T00:00:00Z`));
        break;
    }
    if (ok) answers[q.id] = clean;
    else errors[q.id] = 'invalid';
  }
  return { answers, errors };
}

export interface ApplicationFieldErrors {
  fullName?: 'required' | 'invalid';
  phone?: 'invalid';
  answers?: Record<string, AnswerError>;
  consent?: 'required';
}

/** What an applicant sees of their own application. */
export interface MyApplicationView {
  organization: { slug: string; name: string };
  program: { id: string; name: string; timezone: string; applicationsCloseAt: string | null; applicationsOpen: boolean };
  email: string;
  form: { version: number; questions: FormQuestion[] };
  application: {
    status: ApplicationStatus;
    fullName: string;
    phone: string;
    answers: Answers;
    submittedAt: string | null;
    updatedAt: string;
  } | null;
  /** The form changed since the draft was last saved; answers to removed questions were dropped. */
  formChanged: boolean;
  /** Only once released by the program. */
  decision: { outcome: DecisionOutcome; releasedAt: string } | null;
  offer: { status: OfferStatus; expiresAt: string } | null;
  /** The texts to agree to now, current version of each purpose. */
  consentTexts: Record<ConsentPurpose, ConsentTextView>;
  /** What this applicant agreed to for this application. */
  consents: ConsentRecordView[];
  /** Their place in the program, once they accepted an offer. */
  enrollment: MyEnrollmentView | null;
}

/** A submitted application in the staff list. */
export interface ApplicationSummary {
  id: string;
  /** Short reference staff can say aloud, e.g. A-1B2C3D4E. */
  label: string;
  fullName: string;
  email: string;
  phone: string;
  status: ApplicationStatus;
  submittedAt: string | null;
  reviewsAssigned: number;
  reviewsDone: number;
  /** The current decision, released or not (staff only). */
  decision: { outcome: DecisionOutcome; released: boolean } | null;
  offerStatus: OfferStatus | null;
  /** Average total score across submitted reviews; null until one exists. */
  averageTotal: number | null;
}

/** A–Z and digits only, so it reads the same in every script. */
export const applicationLabel = (id: string) => `A-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

// ---------- Reviews ----------

export const ReviewCriterion = z.object({
  id: QuestionKey,
  name: z.string().trim().min(1).max(80),
  maxScore: z.number().int().min(1).max(10),
});
export type ReviewCriterion = z.infer<typeof ReviewCriterion>;

export const ReviewSettingsInput = z
  .object({ criteria: z.array(ReviewCriterion).max(12), blind: z.boolean() })
  .strict()
  .refine((s) => new Set(s.criteria.map((c) => c.id)).size === s.criteria.length, 'Criterion ids must be unique');
export type ReviewSettingsInput = z.infer<typeof ReviewSettingsInput>;

export interface ReviewSettingsView {
  criteria: ReviewCriterion[];
  /** Reviewers who don't manage the program see no names or contact details. */
  blind: boolean;
  /** Criteria can't change once someone has reviewed, so scores stay comparable. */
  locked: boolean;
  canEdit: boolean;
}

export const Recommendation = z.enum(['yes', 'maybe', 'no']);
export type Recommendation = z.infer<typeof Recommendation>;

export const ReviewInput = z.object({
  scores: z.record(z.string().max(40), z.number().int().min(0).max(10)),
  recommendation: Recommendation,
  comment: z.string().trim().max(2000).default(''),
}).strict();
export type ReviewInput = z.infer<typeof ReviewInput>;

export const AssignReviewersInput = z.object({ reviewerIds: z.array(z.uuid()).max(10) }).strict();
export type AssignReviewersInput = z.infer<typeof AssignReviewersInput>;

export interface ReviewView {
  reviewerUserId: string;
  reviewerEmail: string;
  scores: Record<string, number>;
  total: number | null;
  maxTotal: number | null;
  recommendation: Recommendation;
  comment: string;
  updatedAt: string;
}

export interface ApplicationDetailView {
  id: string;
  label: string;
  program: { id: string; name: string; timezone: string };
  status: ApplicationStatus;
  submittedAt: string | null;
  /** Null when hidden from this viewer by blind review. */
  applicant: { fullName: string; email: string; phone: string } | null;
  /** The questions of the form version the applicant answered. */
  questions: FormQuestion[];
  answers: Answers;
  criteria: ReviewCriterion[];
  me: { canManage: boolean; assigned: boolean; review: ReviewView | null };
  /** Other reviewers' reviews: for managers, and for reviewers once they have submitted their own. */
  reviews: ReviewView[];
  /** Manager only: the applicant's consents for this application. */
  consents?: ConsentRecordView[];
  /** Manager only: every decision recorded, newest first. */
  decisions?: DecisionView[];
  offer?: { status: OfferStatus; expiresAt: string; respondedAt: string | null } | null;
  /** Manager only. */
  reviewers?: { userId: string; email: string }[];
  assignable?: { userId: string; email: string }[];
}

/** An application in a reviewer's queue. */
export interface MyReviewItem {
  applicationId: string;
  label: string;
  program: { id: string; name: string };
  applicantName: string | null;
  submittedAt: string | null;
  reviewed: boolean;
}

// ---------- Decisions and offers ----------

export const DecisionOutcome = z.enum(['selected', 'waitlisted', 'rejected']);
export type DecisionOutcome = z.infer<typeof DecisionOutcome>;

export const OfferStatus = z.enum(['pending', 'accepted', 'declined', 'expired', 'withdrawn']);
export type OfferStatus = z.infer<typeof OfferStatus>;

export const DecisionInput = z.object({
  outcome: DecisionOutcome,
  /** For staff only; never shown to the applicant. */
  note: z.string().trim().max(1000).default(''),
}).strict();
export type DecisionInput = z.infer<typeof DecisionInput>;

export const ReleaseInput = z.object({
  /** How long selected applicants have to accept. */
  offerDays: z.number().int().min(1).max(60).default(7),
}).strict();
export type ReleaseInput = z.infer<typeof ReleaseInput>;

export interface DecisionView {
  outcome: DecisionOutcome;
  note: string;
  decidedByEmail: string;
  createdAt: string;
  releasedAt: string | null;
}

/** Where a program stands on places, for the manager's release screen. */
export interface SelectionSummary {
  capacity: number | null;
  /** Accepted offers plus offers still open. */
  placesTaken: number;
  accepted: number;
  pendingOffers: number;
  /** Decisions recorded but not yet released, by outcome. */
  unreleased: Record<DecisionOutcome, number>;
  waitlisted: number;
}

// ---------- Consent (architecture document, "Privacy") ----------

export const ConsentPurpose = z.enum(['application_processing', 'program_participation', 'impact_followup']);
export type ConsentPurpose = z.infer<typeof ConsentPurpose>;

/** Which purposes a person must agree to, and when. */
export const CONSENT_RULES: Record<ConsentPurpose, { required: boolean; askedAt: 'submit' | 'accept' }> = {
  application_processing: { required: true, askedAt: 'submit' },
  program_participation: { required: true, askedAt: 'accept' },
  impact_followup: { required: false, askedAt: 'submit' },
};

export interface ConsentTextView {
  id: string;
  purpose: ConsentPurpose;
  version: number;
  body: Record<Locale, string>;
  createdAt: string;
}

export interface ConsentRecordView {
  purpose: ConsentPurpose;
  version: number;
  locale: Locale;
  grantedAt: string;
  withdrawnAt: string | null;
}

export const ConsentTextInput = z.object({
  purpose: ConsentPurpose,
  body: z.object({
    en: z.string().trim().min(20).max(4000),
    'fa-AF': z.string().trim().min(20).max(4000),
    ps: z.string().trim().min(20).max(4000),
  }).strict(),
}).strict();
export type ConsentTextInput = z.infer<typeof ConsentTextInput>;

export const AcceptOfferInput = z.object({
  /** The participation text the applicant agreed to. */
  consentTextId: z.uuid(),
}).strict();
export type AcceptOfferInput = z.infer<typeof AcceptOfferInput>;

export const GrantConsentInput = z.object({ textId: z.uuid(), locale: Locale }).strict();
export type GrantConsentInput = z.infer<typeof GrantConsentInput>;

/**
 * Starting texts for an organization that has not written its own. They say plainly
 * what is collected, who sees it and how to withdraw. FOROZ should review them with
 * legal advice before the pilot.
 */
export const DEFAULT_CONSENT_TEXTS: Record<ConsentPurpose, Record<Locale, string>> = {
  application_processing: {
    en: 'I agree that this organization may use the information in my application to review it and decide on it. Only the staff and reviewers of this program can see it. Reviewers do not see my name or contact details unless the program chooses otherwise. I can withdraw this consent at any time; my application is then withdrawn and my answers are deleted.',
    'fa-AF': 'موافقت می‌کنم که این نهاد از معلومات درخواست من برای بررسی و تصمیم‌گیری دربارهٔ آن استفاده کند. تنها کارمندان و بررسی‌کنندگان این برنامه آن را می‌بینند. بررسی‌کنندگان نام و معلومات تماس مرا نمی‌بینند، مگر این‌که برنامه طور دیگری تصمیم بگیرد. هر زمان می‌توانم این موافقت را پس بگیرم؛ در آن صورت درخواست من پس گرفته شده و پاسخ‌هایم حذف می‌شوند.',
    ps: 'زه موافق یم چې دا اداره زما د غوښتنلیک معلومات د هغه د کتنې او پرېکړې لپاره وکاروي. یوازې د دې پروګرام کارکوونکي او کتونکي یې لیدلی شي. کتونکي زما نوم او د اړیکې معلومات نه ویني، مګر دا چې پروګرام بل ډول پرېکړه وکړي. هر وخت کولی شم دا موافقه بېرته واخلم؛ بیا زما غوښتنلیک بېرته اخیستل کېږي او ځوابونه مې ړنګېږي.',
  },
  program_participation: {
    en: 'I agree that this organization may keep my details, attendance and progress while I take part in the program, and share them with my instructors and mentors in the program. I can withdraw this consent at any time; I then leave the program and my place is freed.',
    'fa-AF': 'موافقت می‌کنم که این نهاد در مدت اشتراک من در برنامه، معلومات، حاضری و پیشرفت مرا نگه دارد و با استادان و رهنمایان من در برنامه شریک کند. هر زمان می‌توانم این موافقت را پس بگیرم؛ در آن صورت از برنامه بیرون می‌شوم و جای من خالی می‌شود.',
    ps: 'زه موافق یم چې دا اداره زما د ګډون پر مهال زما معلومات، حاضري او پرمختګ وساتي او په پروګرام کې زما له ښوونکو او لارښوونکو سره یې شریک کړي. هر وخت کولی شم دا موافقه بېرته واخلم؛ بیا له پروګرام څخه وځم او زما ځای خالي کېږي.',
  },
  impact_followup: {
    en: 'Optional: I agree that this organization may contact me after the program to ask how it helped me. My answers are used only to understand and report the program\'s impact, without my name. I can withdraw this consent at any time.',
    'fa-AF': 'اختیاری: موافقت می‌کنم که این نهاد پس از برنامه با من تماس بگیرد و بپرسد که برنامه چه کمکی به من کرده است. پاسخ‌هایم تنها برای فهمیدن و گزارش اثر برنامه، بدون نام من، به کار می‌روند. هر زمان می‌توانم این موافقت را پس بگیرم.',
    ps: 'اختیاري: زه موافق یم چې دا اداره له پروګرام وروسته له ما سره اړیکه ونیسي او وپوښتي چې پروګرام له ما سره څه مرسته کړې. زما ځوابونه یوازې د پروګرام د اغېز د پوهېدو او راپور لپاره، زما له نوم پرته، کارول کېږي. هر وخت کولی شم دا موافقه بېرته واخلم.',
  },
};

// ---------- Cohorts and enrollment ----------

const cohortFields = {
  name: z.string().trim().min(1).max(120),
  capacity: z.number().int().positive().max(100_000).nullable(),
  startsOn: CalendarDate.nullable(),
  endsOn: CalendarDate.nullable(),
};
const cohortDates = <T extends { startsOn?: string | null; endsOn?: string | null }>(s: z.ZodType<T>) =>
  s.refine((c) => !c.startsOn || !c.endsOn || c.endsOn >= c.startsOn, {
    message: 'The cohort must end on or after its start date', path: ['endsOn'],
  });

export const CreateCohortInput = cohortDates(z.object({
  ...cohortFields,
  capacity: cohortFields.capacity.default(null),
  startsOn: cohortFields.startsOn.default(null),
  endsOn: cohortFields.endsOn.default(null),
}).strict());
export type CreateCohortInput = z.infer<typeof CreateCohortInput>;

export const UpdateCohortInput = cohortDates(z.object(cohortFields).partial().strict());
export type UpdateCohortInput = z.infer<typeof UpdateCohortInput>;

/** The full list of a cohort's instructors and mentors; anyone left out loses the role. */
export const CohortStaffInput = z.object({
  instructorIds: z.array(z.uuid()).max(20),
  mentorIds: z.array(z.uuid()).max(20),
}).strict();
export type CohortStaffInput = z.infer<typeof CohortStaffInput>;

export const CohortRole = z.enum(['instructor', 'mentor']);
export type CohortRole = z.infer<typeof CohortRole>;

export interface CohortStaffMember { userId: string; email: string; role: CohortRole }

export interface CohortView {
  id: string;
  programId: string;
  name: string;
  capacity: number | null;
  startsOn: string | null;
  endsOn: string | null;
  staff: CohortStaffMember[];
}

export interface CohortListView {
  items: CohortView[];
  /** Whether the caller may add cohorts, change them and choose their staff. */
  canManage: boolean;
}

export const EnrollmentStatus = z.enum(['active', 'completed', 'withdrawn', 'did_not_complete']);
export type EnrollmentStatus = z.infer<typeof EnrollmentStatus>;

/** Move a participant to another cohort of the same program, or out of every cohort (null). */
export const MoveEnrollmentInput = z.object({ cohortId: z.uuid().nullable() }).strict();
export type MoveEnrollmentInput = z.infer<typeof MoveEnrollmentInput>;

export interface EnrollmentSummary {
  id: string;
  fullName: string;
  email: string;
  cohortId: string | null;
  status: EnrollmentStatus;
  enrolledAt: string;
}

/** A program's participants as the caller may see them: all, or only their own cohorts. */
export interface RosterView {
  /** Active participants per cohort id; the key "none" counts those not placed in a cohort. */
  activeByCohort: Record<string, number>;
  items: EnrollmentSummary[];
  /** Whether the caller may move participants between cohorts. */
  canManage: boolean;
}

export interface MyEnrollmentView {
  status: EnrollmentStatus;
  enrolledAt: string;
  cohort: { name: string; startsOn: string | null; endsOn: string | null } | null;
  /** The program's courses with the participant's own progress on each. */
  courses: MyCourseProgress[];
}

// ---------- Class sessions and attendance ----------

export const ClassSessionStatus = z.enum(['scheduled', 'cancelled']);
export type ClassSessionStatus = z.infer<typeof ClassSessionStatus>;

const sessionFields = {
  title: z.string().trim().min(1).max(200),
  startsAt: Instant,
  durationMinutes: z.number().int().min(5).max(720),
  location: z.string().trim().max(500),
  notes: z.string().trim().max(2000),
};

export const CreateSessionInput = z.object({
  ...sessionFields,
  location: sessionFields.location.default(''),
  notes: sessionFields.notes.default(''),
}).strict();
export type CreateSessionInput = z.infer<typeof CreateSessionInput>;

/** Any subset of fields; cancelling (or restoring) is a status change. */
export const UpdateSessionInput = z.object({ ...sessionFields, status: ClassSessionStatus }).partial().strict();
export type UpdateSessionInput = z.infer<typeof UpdateSessionInput>;

export const AttendanceStatus = z.enum(['present', 'late', 'absent', 'excused']);
export type AttendanceStatus = z.infer<typeof AttendanceStatus>;

export const AttendanceInput = z.object({
  records: z.array(z.object({ enrollmentId: z.uuid(), status: AttendanceStatus }).strict()).min(1).max(500),
}).strict();
export type AttendanceInput = z.infer<typeof AttendanceInput>;

export interface ClassSessionView {
  id: string;
  cohortId: string;
  title: string;
  startsAt: string;
  durationMinutes: number;
  location: string;
  notes: string;
  status: ClassSessionStatus;
  /** Attendance recorded so far, by status. */
  attendance: Record<AttendanceStatus, number>;
}

export interface CohortSessionsView {
  cohort: { id: string; programId: string; name: string };
  program: { id: string; name: string; timezone: string };
  items: ClassSessionView[];
  /** Whether the caller may add sessions and take attendance in this cohort. */
  canRecord: boolean;
}

/** One session with the participants whose attendance can be taken. */
export interface SessionDetailView extends CohortSessionsView {
  session: ClassSessionView;
  roster: { enrollmentId: string; fullName: string; inCohort: boolean; status: AttendanceStatus | null }[];
}

// ---------- Courses and progress (architecture document, ADR-0013) ----------

const HttpUrl = z.string().trim().max(500).refine((u) => u === '' || /^https?:\/\/[^\s]+$/i.test(u), 'Use a full link starting with https://');

const courseFields = {
  title: LocalizedText.refine(hasText, 'Write the title in at least one language'),
  description: LocalizedText,
  url: HttpUrl,
  required: z.boolean(),
  dueOn: CalendarDate.nullable(),
};

export const CreateCourseInput = z.object({
  ...courseFields,
  description: courseFields.description.default({}),
  url: courseFields.url.default(''),
  required: courseFields.required.default(true),
  dueOn: courseFields.dueOn.default(null),
}).strict();
export type CreateCourseInput = z.infer<typeof CreateCourseInput>;

/** Any subset of fields; archived hides the course from participants without losing progress. */
export const UpdateCourseInput = z.object({ ...courseFields, archived: z.boolean() }).partial().strict();
export type UpdateCourseInput = z.infer<typeof UpdateCourseInput>;

export interface CourseView {
  id: string;
  programId: string;
  title: LocalizedText;
  description: LocalizedText;
  url: string;
  required: boolean;
  dueOn: string | null;
  archived: boolean;
}

export interface CourseListView { items: CourseView[]; canManage: boolean }

export const ProgressStatus = z.enum(['not_started', 'in_progress', 'completed']);
export type ProgressStatus = z.infer<typeof ProgressStatus>;
export type ProgressVerification = 'pending' | 'verified' | 'rejected';

/** Progress entered by staff (counts at once) or submitted by the participant (counts once verified). */
export const ProgressInput = z.object({
  courseId: z.uuid(),
  status: ProgressStatus,
  percent: z.number().int().min(0).max(100).nullable().default(null),
  note: z.string().trim().max(1000).default(''),
  evidenceUrl: HttpUrl.default(''),
}).strict();
export type ProgressInput = z.infer<typeof ProgressInput>;

export const ReviewProgressInput = z.object({
  decision: z.enum(['verified', 'rejected']),
  /** Shown to the participant; needed when rejecting. */
  note: z.string().trim().max(1000).default(''),
}).strict().refine((r) => r.decision === 'verified' || r.note.length > 0, { message: 'Say why, so the participant can fix it', path: ['note'] });
export type ReviewProgressInput = z.infer<typeof ReviewProgressInput>;

export interface ProgressRecordView {
  id: string;
  courseId: string;
  status: ProgressStatus;
  percent: number | null;
  note: string;
  evidenceUrl: string;
  source: 'staff' | 'participant';
  verification: ProgressVerification;
  reviewNote: string;
  createdAt: string;
  reviewedAt: string | null;
}

/** Where one participant stands on one course. */
export interface CourseProgress {
  courseId: string;
  /** Newest verified record: what counts. */
  current: { status: ProgressStatus; percent: number | null; at: string } | null;
  /** Newest submission still waiting for staff, if any. */
  pending: ProgressRecordView | null;
}

export interface MyCourseProgress extends CourseProgress {
  title: LocalizedText;
  description: LocalizedText;
  url: string;
  required: boolean;
  dueOn: string | null;
  /** The participant's newest own submission, so they see whether it was accepted. */
  lastSubmission: ProgressRecordView | null;
}

/** A cohort's participants against the program's courses. */
export interface CohortProgressView {
  cohort: { id: string; programId: string; name: string };
  program: { id: string; name: string; timezone: string };
  courses: CourseView[];
  rows: { enrollmentId: string; fullName: string; progress: CourseProgress[] }[];
  pendingCount: number;
  canRecord: boolean;
}

/** One participant's full progress history, for staff. */
export interface ParticipantProgressView {
  enrollment: { id: string; fullName: string; cohortId: string | null; status: EnrollmentStatus };
  program: { id: string; name: string; timezone: string };
  courses: CourseView[];
  progress: CourseProgress[];
  history: ProgressRecordView[];
  canRecord: boolean;
}

// ---------- Participant portal ----------

export interface MySessionView {
  id: string;
  title: string;
  startsAt: string;
  durationMinutes: number;
  location: string;
  notes: string;
  status: ClassSessionStatus;
  /** The participant's own attendance, once taken. */
  attendance: AttendanceStatus | null;
}

/** What a participant sees of one program they take part in. */
export interface MyParticipationView {
  status: EnrollmentStatus;
  cohort: { name: string; startsOn: string | null; endsOn: string | null } | null;
  /** Upcoming sessions of their cohort, soonest first, cancelled ones included so changes show. */
  upcoming: MySessionView[];
  /** Sessions already held, newest first. */
  recent: MySessionView[];
  attendance: { attended: number; taken: number };
  courses: { requiredDone: number; requiredTotal: number; waiting: number };
}

/** One program a person applied to or takes part in, in any organization. */
export interface MyProgramItem {
  organization: { slug: string; name: string };
  program: { id: string; name: string; timezone: string };
  application: { status: 'draft' | 'submitted' | 'withdrawn' };
  /** An offer waiting for an answer, with when it lapses. */
  offerExpiresAt: string | null;
  participation: MyParticipationView | null;
  /** Their certificate, once the program is completed. */
  certificate: MyCertificateView | null;
}

export interface MyProgramsView { items: MyProgramItem[] }

// ---------- Completion and certificates (architecture document, Phase 4) ----------

export const CompleteInput = z.object({
  outcome: z.enum(['completed', 'did_not_complete']),
  /** Why: needed when completing someone who does not meet the program's rules. */
  note: z.string().trim().max(1000).default(''),
}).strict();
export type CompleteInput = z.infer<typeof CompleteInput>;

export const RevokeCertificateInput = z.object({ reason: z.string().trim().min(3).max(1000) }).strict();
export type RevokeCertificateInput = z.infer<typeof RevokeCertificateInput>;

export const CertificatePrivacyInput = z.object({ showName: z.boolean() }).strict();
export type CertificatePrivacyInput = z.infer<typeof CertificatePrivacyInput>;

export interface CertificateSummary {
  id: string;
  code: string;
  issuedAt: string;
  revokedAt: string | null;
  revokeReason: string;
}

export interface CompletionRow {
  enrollmentId: string;
  fullName: string;
  cohortName: string | null;
  status: EnrollmentStatus;
  attendance: { attended: number; absent: number; excused: number; percent: number | null };
  courses: { done: number; required: number };
  /** Null where the program sets no such rule. */
  meets: { attendance: boolean | null; courses: boolean | null; all: boolean };
  certificate: CertificateSummary | null;
}

export interface CompletionView {
  program: { id: string; name: string; timezone: string; minAttendancePercent: number | null; requireCourses: boolean; certificateSignerName: string; certificateSignerTitle: string };
  rows: CompletionRow[];
  /** May approve completion and issue or revoke certificates. */
  canDecide: boolean;
}

/** The participant's own certificate. */
export interface MyCertificateView {
  code: string;
  holderName: string;
  programName: string;
  organizationName: string;
  completedOn: string;
  issuedAt: string;
  revoked: boolean;
  showName: boolean;
  signerName: string;
  signerTitle: string;
}

/** What the public verification page shows for a code. */
export interface CertificateCheckView {
  organizationName: string;
  programName: string;
  completedOn: string;
  issuedAt: string;
  /** Only if the holder chose to show it. */
  holderName: string | null;
  revoked: boolean;
}

// ---------- Program report ----------

/** How many people reached each step of a program, from first draft to certificate. */
export interface ProgramReportView {
  program: { id: string; name: string };
  funnel: {
    started: number; submitted: number; selected: number; offered: number; accepted: number;
    enrolled: number; completed: number; certified: number;
  };
  applications: { draft: number; submitted: number; withdrawn: number };
  decisions: { selected: number; waitlisted: number; rejected: number; undecided: number };
  offers: { pending: number; accepted: number; declined: number; expired: number; withdrawn: number };
  enrollments: { active: number; completed: number; did_not_complete: number; withdrawn: number };
  certificates: { valid: number; revoked: number };
  cohorts: { id: string | null; name: string | null; active: number; completed: number; did_not_complete: number }[];
}
