export const COURSE_ERRORS = ['invalid', 'forbidden', 'unavailable'] as const;
export type CourseError = (typeof COURSE_ERRORS)[number];
export const COURSE_NOTICES = ['created', 'updated', 'archived', 'restored'] as const;
export type CourseNotice = (typeof COURSE_NOTICES)[number];
