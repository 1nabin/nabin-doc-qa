# Security Specification — Folio Document Records

## 1. Data Invariants
1. Every `/documents/{docId}` record belongs strictly to a single verified authenticated user (`ownerId == request.auth.uid && request.auth.token.email_verified == true`).
2. Document IDs (`docId`, `messageId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` characters.
3. No unauthenticated user or non-owner can read, list, create, update, or delete any document or message.
4. `ownerId` and `createdAt` are immutable on `/documents/{docId}`. `createdAt` and `updatedAt` must equal `request.time` on creation, and `updatedAt` must equal `request.time` on update.
5. Once a document reaches terminal state `status == 'archived'`, no further updates are permitted.
6. Every `/documents/{docId}/messages/{messageId}` write verifies via `get()` (Master Gate) that the parent `/documents/{docId}` exists, is owned by `request.auth.uid`, and is not archived, and that `documentId == docId`.
7. Messages are append-only (no `update` allowed; owner may `delete` when clearing chat or deleting a record).
8. Every string and array enforces strict upper bounds to prevent Denial-of-Wallet attacks (`name <= 260`, `previewExcerpt <= 600`, `inlineTextSnippet <= 200000`, `details.size() <= 8`, `content <= 32000`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated read/list** on `/documents` (`auth == null`).
2. **Unverified email write** (`auth.token.email_verified == false`) creating `/documents/doc1`.
3. **Identity spoofing on create**: `ownerId: "victim_uid"` while authenticated as `"attacker_uid"`.
4. **Cross-user read**: `"attacker_uid"` reading `/documents/victim_doc`.
5. **Unscoped list query**: listing `/documents` without `where('ownerId', '==', uid)`.
6. **Shadow/ghost field injection**: creating `/documents/doc1` with extra key `isAdmin: true`.
7. **Owner transfer on update**: changing `ownerId` during `update` on `/documents/doc1`.
8. **Client-forged timestamp**: creating `/documents/doc1` with `createdAt: Timestamp.fromMillis(1000)` instead of `serverTimestamp()`.
9. **Terminal state bypass**: updating a document whose existing `status` is `'archived'`.
10. **Value poisoning on update**: setting `questionCount: "99999"` (string instead of int) or `name: "a".repeat(500)`.
11. **ID poisoning**: creating `/documents/bad id with spaces!` or a 200-character ID.
12. **Orphaned / cross-owner message write**: creating `/documents/victim_doc/messages/msg1` or `/documents/nonexistent/messages/msg1` as `"attacker_uid"`.
