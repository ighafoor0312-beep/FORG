// Public API of the mail module. Other modules import only from here (ADR-0001).
export { ConsoleMailer, PermanentMailError, type MailMessage, type Mailer } from './mailer.js';
export { PostmarkMailer } from './postmark.js';
export {
  renderApplicationReceived, renderCertificateIssued, renderCertificateRevoked, renderDecisionReleased, renderEnrollmentWelcome, renderReviewAssigned, renderSessionChanged,
  renderSessionReminder, renderSignInCode, type SessionChange,
} from './templates.js';
export { formatCalendarDate, formatInstantLong } from './dates.js';
