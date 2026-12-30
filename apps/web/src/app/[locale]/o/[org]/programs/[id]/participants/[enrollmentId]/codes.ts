export const PROGRESS_ERRORS = ['invalid', 'note_needed', 'not_active', 'unknown_course', 'already_reviewed', 'forbidden', 'unavailable'] as const;
export type ProgressError = (typeof PROGRESS_ERRORS)[number];
export const PROGRESS_NOTICES = ['recorded', 'verified', 'rejected'] as const;
export type ProgressNotice = (typeof PROGRESS_NOTICES)[number];
