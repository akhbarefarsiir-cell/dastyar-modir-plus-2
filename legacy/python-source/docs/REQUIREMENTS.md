# REQUIREMENTS

## Requirement IDs

### Identity & Access
- REQ-AUTH-001: A Telegram user must have a platform identity.
- REQ-AUTH-002: Workspace access must be granted through `WorkspaceMember`.
- REQ-AUTH-003: Platform and Workspace permissions must remain separate.
- REQ-AUTH-004: A caller-supplied workspace ID must never be sufficient to authorize access.

### Workspace
- REQ-WS-001: A user can create/manage permitted workspaces.
- REQ-WS-002: Workspace resources are tenant-scoped.
- REQ-WS-003: Cross-workspace access is denied by default.

### Onboarding & Force Subscription (see WF-000, MENU_STRUCTURE.md)
- REQ-ONB-001: `/start` must first render the Force-Subscription Gate before any menu, listing every admin-configured required channel/group as its own join button.
- REQ-ONB-002: Each required channel/group button must have a "Check Membership" (بررسی عضویت) button rendered beneath it once the user can plausibly have joined.
- REQ-ONB-003: "Check Membership" must verify, via the Telegram Bot API, that the user is currently a member of **every** required channel/group, using the bot's own admin membership in each target to perform the check.
- REQ-ONB-004: If the bot is not an admin in a configured required channel/group, that channel's check must surface as a configuration error to the admin/operator, never as a silent pass for the end user.
- REQ-ONB-005: If the user is not a member of at least one required channel/group, verification must fail with a clear "not a member yet" error, and the Gate must remain in place (no partial pass-through).
- REQ-ONB-006: Only once membership is confirmed across all required channels/groups may the user proceed past the Gate.
- REQ-ONB-007: Immediately after the Gate, the user must be prompted exactly once for a workspace/workflow display name (free-text FSM step); submitting it must trigger a welcome message and advance to the Pre-Subscription Menu.
- REQ-ONB-008: The Pre-Subscription Menu must expose: bot setup guide, bot introduction/capabilities, 3-day free trial, paid subscription purchase, support link, and announcement-channel link — with the row layout defined in MENU_STRUCTURE.md.
- REQ-ONB-009: The Support and Announcement-Channel buttons must open their target URL directly (`https://t.me/<SUPPORT_USERNAME>`, `https://t.me/<ANNOUNCEMENT_CHANNEL_USERNAME>` from `.env`; when empty, a "not set up yet" note instead) with no intermediate FSM step or confirmation.
- REQ-ONB-010: Completing trial activation, or completing a subscription purchase, must transition the user directly into the Post-Subscription main panel — no manual "back" action may be required to reach it.

### Content
- REQ-CONT-001: Support text, photo, video, file and voice in the direct publishing path.
- REQ-CONT-002: Content may be previewed and edited before publishing.
- REQ-CONT-003: Formatting rules and templates are workspace-scoped.
- REQ-CONT-004: Media processing must not block the Telegram update handler.

### Channel Configuration (per-channel, under "مدیریت کانال‌ها")
- REQ-CHCFG-001: Each workspace channel carries independent configuration for: signature/content template, watermark/logo, text cleanup & formatting rules, internal-messenger connections, and publish-queue mode.
- REQ-CHCFG-002: Watermark/logo configuration supports add, reposition, remove and replace, scoped to a single channel.
- REQ-CHCFG-003: "اتصال به پیام‌رسان‌های داخلی" (internal-messenger connections) is an extensible sub-menu; the first supported provider is Rubika — a channel may be linked to one Rubika destination channel with its own transfer settings.
- REQ-CHCFG-004: Publish-queue mode ("صف انتشار") is configurable per channel with four modes: immediate, scheduled (time-set), recurring/periodic, and draft.
- REQ-CHCFG-005: The workspace must let the user choose one or more channels as the "default" destination(s) that forwarded/manually sent content is delivered to (see REQ-PUB-006).

### Publishing
- REQ-PUB-001: Immediate publishing uses the common publishing engine.
- REQ-PUB-002: Scheduled and recurring publishing use persistent jobs.
- REQ-PUB-003: Every destination must be validated as belonging to the same workspace.
- REQ-PUB-004: Publishing must be idempotent where duplicate delivery is possible.
- REQ-PUB-005: Partial fan-out failures must be observable and retryable.
- REQ-PUB-006: When content is forwarded to the bot or sent manually, it must be delivered to the workspace's currently selected default channel(s), applying each destination channel's own configuration from REQ-CHCFG-001 independently (its own signature, watermark, caption cleanup, Rubika relay and queue mode) — never a single global rule set shared across channels.

### Subscription
- REQ-SUB-001: Feature gating must be centralized.
- REQ-SUB-002: Subscription activation/cancellation must be auditable.
- REQ-SUB-003: Money must use decimal-safe representation.

### Optional Telegram→Rubika
- REQ-RBK-001: Sources, routes and destinations are workspace-scoped.
- REQ-RBK-002: Duplicate prevention must be per route/destination/source message.
- REQ-RBK-003: Media transfer must be asynchronous.
- REQ-RBK-004: Credentials must be referenced/secrets-managed, not logged.

### Operations
- REQ-OPS-001: Worker failures must be observable.
- REQ-OPS-002: Retry must have bounded attempts and backoff.
- REQ-OPS-003: Production must fail closed when required infrastructure is unavailable.
- REQ-OPS-004: Database migrations are mandatory for schema changes.

## Acceptance Criteria

Each requirement must have:
- happy-path test
- failure-path test
- authorization test where relevant
- tenant-isolation test where relevant
- observability assertion where relevant
