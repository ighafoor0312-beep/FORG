/** Error and notice codes the session actions put in the page URL. */
export const SESSION_ERRORS = ['invalid', 'not_started', 'cancelled', 'not_in_cohort', 'forbidden', 'unavailable'] as const;
export type SessionError = (typeof SESSION_ERRORS)[number];
export const SESSION_NOTICES = ['created', 'updated', 'cancelled', 'restored', 'attendance'] as const;
export type SessionNotice = (typeof SESSION_NOTICES)[number];
