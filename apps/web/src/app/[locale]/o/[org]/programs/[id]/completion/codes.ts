export const COMPLETION_ERRORS = ['invalid', 'rules_not_met', 'reason_needed', 'not_active', 'already_revoked', 'has_certificate', 'forbidden', 'unavailable'] as const;
export type CompletionError = (typeof COMPLETION_ERRORS)[number];
export const COMPLETION_NOTICES = ['rules', 'completed', 'did_not_complete', 'revoked', 'reissued'] as const;
export type CompletionNotice = (typeof COMPLETION_NOTICES)[number];
