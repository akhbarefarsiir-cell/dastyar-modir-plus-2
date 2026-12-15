# ROADMAP — Revised

## Phase 0 — Specification
- [ ] Freeze product scope
- [ ] Approve requirements
- [ ] Approve menu contract
- [ ] Approve workflows

## Phase 1 — Architecture Hardening
- [ ] Replace stale architecture references
- [ ] Define repository boundaries
- [ ] Define idempotency strategy
- [ ] Define Outbox strategy
- [ ] Define concurrency rules

## Phase 2 — Data Integrity
- [ ] Decimal money fields
- [ ] Association tables for publishing destinations
- [ ] Association tables for transfer destinations
- [ ] tenant-aware composite constraints
- [ ] migration tests

## Phase 3 — Core
- [ ] Identity
- [ ] Workspace
- [ ] RBAC
- [ ] Subscription gating
- [ ] Force-Subscription Gate (admin-configured required channels/groups, WF-000)
- [ ] Workspace naming step + welcome message
- [ ] Pre-Subscription Menu (guide/intro/trial/purchase/support-link/announcement-link)
- [ ] Post-Subscription Main Panel + auto-transition on trial/purchase success

## Phase 4 — Publishing MVP
- [ ] Direct content
- [ ] Preview/edit
- [ ] immediate publish
- [ ] per-destination result
- [ ] idempotency

## Phase 5 — Scheduling
- [ ] scheduled UI
- [ ] recurring UI
- [ ] atomic claim
- [ ] retry/backoff

## Phase 6 — Media
- [ ] watermark
- [ ] resize/crop
- [ ] story rendering
- [ ] asset storage policy
- [ ] per-channel signature/content template
- [ ] per-channel caption cleanup/formatting rules
- [ ] per-channel publish-queue mode (immediate/scheduled/recurring/draft)

## Phase 7 — Optional Rubika
- [ ] text
- [ ] media
- [ ] dedup
- [ ] edit propagation
- [ ] monitoring
- [ ] per-channel Rubika linkage (one channel → one Rubika destination) under "اتصال به پیام‌رسان‌های داخلی"

## Phase 8 — Security & Operations
- [ ] API 2FA step-up
- [ ] webhook deployment mode
- [ ] secret manager
- [ ] structured logging
- [ ] alerts
- [ ] backup/restore drills

## Phase 9 — Verification
- [ ] full dependency installation
- [ ] pytest
- [ ] lint
- [ ] type check
- [ ] integration suite
- [ ] E2E
- [ ] concurrency/security tests
- [ ] load test

## Phase 10 — Production
- [ ] migration
- [ ] deployment
- [ ] health checks
- [ ] monitoring
- [ ] rollback plan

## Definition of Done

No phase is marked complete merely because files exist. It is complete only when acceptance criteria and verification evidence exist.
