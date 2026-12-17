# SignVault Security Specification

## 1. Data Invariants
1. **Identity Integrity**: No user may create an envelope, user profile, or audit event with another user's `ownerId`, `uid`, or `actorUid`.
2. **Verified Email Gate**: Every authenticated read/write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Master Gate Isolation**: Subcollections (`recipients`, `fields`, `pdfChunks`, `auditEvents`) derive read/write authorization strictly from the parent `/envelopes/{envelopeId}` document via `get()`.
4. **Terminal State Locking**: Once an envelope reaches `completed` or `voided`, no further modifications to the envelope, its recipients, fields, or PDF chunks are permitted.
5. **Append-Only Audit & Verification**: Audit events (`/auditEvents`) and sealed PDF verification proofs (`/verificationLedger`) can never be updated or deleted once created.
6. **No Blanket List Enumeration**: `/users`, `/signingLinks`, and `/verificationLedger` forbid `list` queries; `/envelopes` enforces `ownerId == request.auth.uid || request.auth.token.email in resource.data.recipientEmails` on `list`.
7. **Strict Timestamp & Size Enforcement**: All timestamps (`createdAt`, `updatedAt`, `sealedAt`) must equal `request.time`. All IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), and all strings/arrays enforce explicit `.size()` ceilings.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on Envelope Create**: `{ ...validEnvelope, isAdmin: true }` -> `PERMISSION_DENIED` (blocked by `keys().hasOnly`).
2. **Owner Spoofing**: `{ ...validEnvelope, ownerId: "victim-uid" }` -> `PERMISSION_DENIED` (blocked by `incoming().ownerId == request.auth.uid`).
3. **Unverified Email Bypass**: Authenticated caller with `email_verified: false` creating or reading an envelope -> `PERMISSION_DENIED`.
4. **Oversized ID Poisoning**: Creating `/envelopes/{200-char-id}` or `/envelopes/..%2Fevil` -> `PERMISSION_DENIED` (blocked by `isValidId`).
5. **Client-Forged Timestamp**: `{ ...validEnvelope, createdAt: "2020-01-01T00:00:00Z" }` -> `PERMISSION_DENIED` (blocked by `createdAt == request.time`).
6. **Update-Gap / Mutation of Completed Envelope**: Updating `title` or `finalSealedSha256` after `status == 'completed'` -> `PERMISSION_DENIED` (terminal state lock).
7. **Recipient Privilege Escalation**: Recipient attempting to alter `title`, `ownerId`, or `recipientEmails` during signing -> `PERMISSION_DENIED` (blocked by `affectedKeys().hasOnly`).
8. **Value Type Poisoning**: Updating `field.xPct` with a 1MB string or `envelope.pageCount` with `-5` -> `PERMISSION_DENIED` (blocked by `isValidField` / `isValidEnvelope`).
9. **Audit Trail Tampering**: Attempting `update` or `delete` on `/envelopes/{id}/auditEvents/{eventId}` -> `PERMISSION_DENIED`.
10. **PII Cross-User Scrape**: Non-owner attempting `get` or `list` on `/users/{otherUid}` -> `PERMISSION_DENIED`.
11. **Signing Link Enumeration**: Attempting `list` on `/signingLinks` to harvest secret tokens -> `PERMISSION_DENIED`.
12. **Verification Ledger Rewrite**: Attempting `update` or `delete` on `/verificationLedger/{sha256}` -> `PERMISSION_DENIED`.
