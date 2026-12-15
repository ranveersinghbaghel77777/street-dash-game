# Street Dash Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unspecified paths under `/databases/{database}/documents` are denied.
2. **PII Isolation**: Player emails and private save data live strictly inside `/users/{userId}` and `/feedback/{feedbackId}`. Non-owner players can NEVER `get` or `list` another player's `/users/{userId}` or `/feedback/{feedbackId}` document.
3. **Public Leaderboard Zero-PII**: `/leaderboard/{userId}` stores only `displayName`, `bestScore`, `bestDistance`, `highestLevel`, `selectedSkinId`, and server timestamps—zero email or account metadata.
4. **Verified Identity & Anti-Spoofing**: All writes require `request.auth != null && request.auth.token.email_verified == true`. Document UID/email fields must strictly match `request.auth.uid` and `request.auth.token.email`.
5. **Owner Admin RBAC**: Only the verified game owner (`ranveersinghbaghel77777@gmail.com` with `email_verified == true`) or a pre-existing `/admins/{uid}` document can list all player feedback, triage feedback status/notes, or moderate leaderboard entries. `/admins/{uid}` is write-locked (`allow write: if false`).
6. **Strict Schema & Bounds (Anti-Cheat / Denial-of-Wallet)**:
   - Every document enforces `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly(...)` on update.
   - Every string has `.size()` bounds; every array has `.size()` bounds and element allowlist/type checks.
   - Numeric game bounds: `bestScore` in `[0, 50000000]`, `totalCoins` in `[0, 5000000]`, `hoverboardCount` in `[0, 999]`, `rewardAdClaimsToday` in `[0, 5]`.
   - Temporal integrity: `createdAt == request.time` on create (immutable thereafter); `updatedAt == request.time` on create and update.
   - Referential integrity: `/feedback/{feedbackId}` creation requires `exists(/databases/$(database)/documents/users/$(request.auth.uid))` and `status == 'new'`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Anonymous caller reads `/users/alice` or writes `/leaderboard/alice`.
2. **Shadow Field Injection (Users)**: Authenticated user adds `{ isAdmin: true, role: 'owner' }` to `/users/{uid}`.
3. **Cross-User PII Read**: Authenticated user `bob` tries `get(/users/alice)` or `list(/users)`.
4. **Email Spoofing Admin Bypass**: Caller with `email: 'ranveersinghbaghel77777@gmail.com'` and `email_verified: false` tries `list(/feedback)`.
5. **Self-Promotion to Admin**: Authenticated user tries `create(/admins/{uid})`.
6. **Feedback Cross-User Read/List**: User `bob` tries `get(/feedback/alice_note)` or unscoped `list(/feedback)`.
7. **Feedback Status Forgery on Create**: User creates `/feedback/f1` with `status: 'resolved'` or non-empty `ownerNote`.
8. **Feedback Status Escalation on Update**: Non-admin author tries updating `status` or `ownerNote` on `/feedback/f1`.
9. **Coin/Score Overflow Cheat**: User writes `totalCoins: 999999999` or `rewardAdClaimsToday: 99` to `/users/{uid}`.
10. **Invalid Skin Injection**: User injects `ownedSkins: ['iron_man', 'hacked_god_mode']` or `selectedSkinId: 'hacked'`.
11. **Path ID Poisoning**: User writes to `/feedback/../../etc/passwd` or a 300-character document ID.
12. **Client Timestamp Tampering**: User sets `createdAt` or `updatedAt` to a past/future client timestamp instead of `request.time`.
