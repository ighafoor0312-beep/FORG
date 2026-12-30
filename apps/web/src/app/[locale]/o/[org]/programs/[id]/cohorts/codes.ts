/** Error and notice codes the cohort actions put in the page URL. */
export const COHORT_ERRORS = ['invalid', 'duplicate_name', 'cohort_full', 'wrong_program', 'not_staff', 'not_active', 'forbidden', 'unavailable'] as const;
export type CohortError = (typeof COHORT_ERRORS)[number];
export const COHORT_NOTICES = ['created', 'updated', 'staff', 'moved'] as const;
export type CohortNotice = (typeof COHORT_NOTICES)[number];
