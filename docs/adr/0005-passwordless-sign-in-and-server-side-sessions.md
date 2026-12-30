# ADR-0005: Passwordless sign-in and server-side sessions

**Status:** Proposed

## Decision

Email one-time codes (Google sign-in to follow); opaque session token in an HttpOnly, SameSite=Lax cookie; only hashes stored; 12-hour idle expiry; two-factor for admins (to do).

## Alternative rejected

Passwords and JWTs in the browser: more to secure, hard to revoke.

## Consequences

No password storage. Sessions can be revoked instantly. Email delivery becomes critical.
