# Firestore Security Specification — Dastyar Modir Plus

## Data Invariants
1. Every private profile in `/users/{userId}` is readable only by its owner (`request.auth.uid == userId`) or a verified platform admin.
2. Users cannot self-assign `role: "admin"`, upgrade their own `plan`, or un-suspend their own `status`.
3. Every workspace in `/workspaces/{workspaceId}` is owned strictly by `ownerId == request.auth.uid`.
4. Subcollections `/workspaces/{workspaceId}/channels/{channelId}` and `/workspaces/{workspaceId}/posts/{postId}` enforce a Master Gate reading the parent workspace document with `get()`.
5. Document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars) on single-document operations.
6. All `createdAt` fields equal `request.time` on creation and are immutable on update; `updatedAt` equals `request.time`.
7. Posts marked `status: "DELETED"` and subscription requests marked `APPROVED` or `REJECTED` are terminal states locked against non-admin updates.
8. Global configuration (`/platform/config`, `/platformScreens/{screenId}`, `/forceSubChannels/{channelId}`, `/plans/{planId}`) is writable exclusively by verified platform admins.
9. Every string enforces `.size()` limits; arrays enforce `.size() <= MAX` plus first-element type validation (`topicGroups <= 10`, `routingKeywords <= 20`, `topicForumBindings <= 80`).
10. List queries evaluate `resource.data.ownerId == request.auth.uid` (or `isAdmin()`), never trusting client filtering alone.

## Dirty Dozen Adversarial Payloads (All Expected: PERMISSION_DENIED)
1. **Self-admin signup**: `POST /users/{uid}` with `{ role: "admin", plan: "free_trial", status: "ACTIVE", ... }`.
2. **Plan escalation update**: `PATCH /users/{uid}` changing `plan` from `"free_trial"` to `"enterprise"` as a regular user.
3. **Shadow ghost field**: `POST /workspaces/ws1` adding undeclared field `isVerified: true`.
4. **Cross-tenant PII read**: `GET /users/{otherUid}` as a non-admin signed-in user.
5. **Unverified admin email spoof**: `PATCH /platform/config` with `email: "akhbarefarsi.ir@gmail.com"` and `email_verified: false`.
6. **IDOR workspace read**: `GET /workspaces/{otherWsId}` as a non-owner user.
7. **Orphaned channel creation**: `POST /workspaces/nonexistent/channels/ch1` referencing a missing parent workspace.
8. **Cross-tenant channel hijack**: `POST /workspaces/{otherWsId}/channels/ch1` with forged `ownerId`.
9. **Terminal post mutation**: `PATCH /workspaces/{wsId}/posts/{deletedPostId}` updating `formattedText` after `status == "DELETED"`.
10. **Terminal request hijack**: `PATCH /subscriptionRequests/{reqId}` setting `status: "APPROVED"` as the requester.
11. **Oversized ID poisoning**: `POST /workspaces/<200-char-id>` exceeding `isValidId` length limit.
12. **Forged client timestamp**: `POST /workspaces/ws2` passing a backdated `createdAt` instead of `request.time`.
