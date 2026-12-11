# WORKFLOWS — Source of Truth for Runtime Behavior

## WF-000 Onboarding / Force-Subscription Gate

Runs first, before WF-001, on every `/start` where the user has not yet passed the Gate
in this cycle. See REQ-ONB-001..010 and MENU_STRUCTURE.md.

```text
/start
 ↓
Load admin-configured required channels/groups (Force Subscription list)
 ↓
Render Gate: one Join button + one "بررسی عضویت" button per required channel/group
 ↓
User taps "بررسی عضویت"
 ↓
For each required channel/group:
   bot (must be admin there) calls getChatMember for the user
 ├─ bot not admin in a target → log/report config error to operator (do not fail silently)
 ├─ user missing from ≥1 target → reply "هنوز عضو نشده‌اید" → Gate stays open
 └─ user present in all targets → Gate passed
                                        ↓
                              Workspace Naming (FSM, free text)
                                        ↓
                              Persist workspace/workflow name
                                        ↓
                              Send welcome message
                                        ↓
                              Render Pre-Subscription Menu
                                        ↓
                    ┌───────────────────┴───────────────────┐
              Trial activated                        Purchase completed
                    └───────────────────┬───────────────────┘
                                        ↓
                        Render Post-Subscription Main Panel directly
                        (no back-button step required)
```

Failure paths:
- required-channel list empty/misconfigured → Gate is a no-op, proceed to WF-001
- bot lacks admin in a required channel → membership check for that channel cannot be trusted;
  treat as a blocking configuration error surfaced to platform/workspace admin, not the end user
- user never completes the Gate → user remains stuck at the Gate on every subsequent `/start`

## WF-001 Start / Workspace Resolution

```text
Telegram Update
  ↓
Identify User
  ↓
Check User status
  ↓
WF-000 Force-Subscription Gate (if not yet passed this cycle)
  ↓
Resolve active WorkspaceMember
  ↓
Create TenantContext
  ↓
Check feature/subscription gates
  ↓
No active/trial subscription → Pre-Subscription Menu
Active subscription/trial    → Post-Subscription Main Panel
```

Failure paths:
- unknown user → create/initialize identity
- suspended user → deny
- no active workspace → workspace selection/creation
- inactive subscription → only allowed public/subscription actions (Pre-Subscription Menu)

## WF-002 Direct Publishing

```text
User
 ↓
Select Publish
 ↓
Receive Content
 ↓
Validate media/text
 ↓
Persist Content(DRAFT)
 ↓
Create PublishingJob
 ↓
Preview
 ├─ Edit → persist new draft → Preview
 ├─ Cancel → DEAD/CANCELLED
 ├─ Schedule → persistent schedule
 └─ Publish → enqueue
                    ↓
                Worker Claim
                    ↓
                Load fresh DB state
                    ↓
                Validate destinations
                    ↓
                Resolve default destination channel(s) (REQ-CHCFG-005)
                    ↓
                Per destination channel, apply ITS OWN config independently:
                  - signature/content template
                  - watermark/logo (position, replace, remove)
                  - text cleanup/formatting rules
                  - Rubika relay (if linked, REQ-CHCFG-003)
                  - queue mode: immediate / scheduled / recurring / draft (REQ-CHCFG-004)
                    ↓
                Process media
                    ↓
                Send to Telegram
                    ↓
             Record per-destination result
                    ↓
             Audit + Metrics
```

## WF-003 Scheduled Publishing

```text
Persistent PublishingJob
 ↓
Scheduler/Dispatcher
 ↓
Atomic claim
 ↓
Queue
 ↓
Worker
 ↓
Idempotency check
 ↓
Publish
 ↓
Success → next occurrence or completed
Failure → retry/backoff or DEAD
```

**Important:** enqueueing and DB state must not create a window where Redis contains a job that the DB transaction has not committed. The target architecture is a transactional Outbox + dispatcher.

## WF-004 Telegram → Rubika

```text
Telegram channel_post
 ↓
Identify source
 ↓
Resolve active routes
 ↓
Capture payload/file reference immediately
 ↓
Dedup check
 ↓
Create TransferJob
 ↓
Outbox/Queue
 ↓
Worker
 ↓
Download/transform if required
 ↓
Send to each destination
 ↓
Persist MessageMap
 ↓
Audit / retry
```

## WF-005 Retry

```text
Failure
 ↓
Classify
 ├─ Permanent → DEAD
 ├─ Rate limit → delayed retry
 ├─ Network → exponential backoff
 └─ Unknown → retry + alert
 ↓
Attempts < max?
 ├─ Yes → RETRYING
 └─ No → DEAD + alert
```

## WF-006 Platform Admin

Platform Admin operations are not workspace operations.

```text
Telegram /admin
 ↓
Resolve PlatformContext
 ↓
2FA step-up when required
 ↓
Permission check
 ↓
Mutation / cross-tenant read
 ↓
Audit
```

## WF-007 Workspace Purge

Purge is destructive.

```text
Expiry detected
 ↓
Grace period
 ↓
Re-check subscription/request
 ↓
Safety confirmation / policy
 ↓
Mark workspace PURGING
 ↓
Stop new work
 ↓
Cancel/expire outstanding jobs
 ↓
Delete tenant data
 ↓
Delete associated stored assets
 ↓
Audit completion
```

The current implementation must not be considered fully production-safe until queued Redis jobs, stored media and purge concurrency are handled explicitly.
