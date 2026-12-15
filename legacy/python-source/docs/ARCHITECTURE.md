# ARCHITECTURE — Redesigned Source of Truth

## 1. Runtime Boundaries

```text
Telegram
   │
   ▼
Bot / aiogram
   │
   ├── TenantContext
   ├── RBAC
   ├── FSM/session
   │
   ▼
Application Services
   │
   ├── Content
   ├── Publishing
   ├── Scheduling
   ├── Subscription
   ├── Template
   ├── Channel
   └── Optional Modules
   │
   ├───────────────┐
   ▼               ▼
PostgreSQL       Outbox
   │               │
   │               ▼
   │             Redis/arq
   │               │
   │               ▼
   │             Workers
   │               │
   ▼               ▼
Audit/Errors     External APIs
```

## 2. Code Mapping

Actual package root is `dastyar/`, not `platform/`.

- `dastyar/bot`: Telegram UI
- `dastyar/api`: HTTP boundary
- `dastyar/services`: domain/application services
- `dastyar/models`: persistence model
- `dastyar/core`: security/tenant/RBAC primitives
- `dastyar/content`: pure content processing
- `dastyar/queue`: queue adapter
- `dastyar/workers`: background execution
- `dastyar/integrations`: external APIs
- `dastyar/modules`: optional product modules

## 3. Tenant Isolation

Current model: shared database/shared schema/row-level tenant key.

Required invariant:

```text
Workspace resource access
    ⇒ authenticated principal
    ⇒ active WorkspaceMember
    ⇒ TenantContext
    ⇒ tenant-scoped query
```

A helper is useful but is not a complete enforcement mechanism. Future hardening should add:
- repository interfaces that require TenantContext
- static checks for workspace-scoped queries
- integration tests that attempt cross-tenant access
- PostgreSQL RLS as defense in depth for high-risk deployments

## 4. Queue Architecture

Current Redis/arq integration is usable for MVP but has a transactional gap.

Target:

```text
DB transaction
 ├── business state
 └── outbox event
          ↓ commit
       Dispatcher
          ↓
        Redis
          ↓
        Worker
```

Never make Redis the source of truth.

## 5. Idempotency

Each external side effect should have a durable idempotency key, e.g.:

```text
publishing:{job_id}:{destination_id}
transfer:{route_id}:{destination_id}:{source_message_id}
```

A worker may run more than once. The database must make duplicate side effects detectable.

## 6. Data Integrity

Current JSON arrays:
- `PublishingJob.channel_ids`
- `TransferRoute.destination_ids`

are convenient but cannot enforce real foreign keys.

Target:
- `publishing_job_destinations`
- `transfer_route_destinations`

with composite tenant-aware constraints.

## 7. Money

Use `Decimal`/PostgreSQL `NUMERIC(18,2)` rather than floating point for prices/payments.

## 8. Destructive Lifecycle

Workspace purge must:
- prevent new work
- cancel/expire queue records
- account for Redis jobs already enqueued
- delete persistent assets
- be idempotent
- be auditable
- have retention/restore policy
