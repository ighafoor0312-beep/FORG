// Public API of the outbox module. Other modules import only from here (ADR-0001).
export { enqueue, SENSITIVE_TYPES, type OutboxEventMap, type OutboxEventType } from './outbox.js';
