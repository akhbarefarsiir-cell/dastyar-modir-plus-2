# Audit Report — Uploaded Project (Legacy Python Archive)

> **توجه:** این گزارش مربوط به نسخه **بایگانی‌شده پایتون** (FastAPI / SQLAlchemy / Alembic) است و وضعیت مخزن فعلی TypeScript/Node.js را بازتاب نمی‌دهد.  
> برای ممیزی واقعی، اندازه‌ی فایل‌ها، وضعیت امنیتی و نقشه راه فعلی، به سند **`docs/ENGINEERING_AUDIT.md`** و **`docs/DATA_INVENTORY.md`** مراجعه کنید.

## Executive Summary

The uploaded project is significantly more mature than a blank Telegram bot: it already has 32 SQLAlchemy models, Alembic migrations, FastAPI, aiogram, Redis/arq, tenant/RBAC concepts, subscription logic, an optional Telegram→Rubika module and a sizeable test suite.

The main weakness is not lack of code. It is **mismatch between implementation maturity and engineering guarantees**: some documentation declares features complete when the code/roadmap itself says they remain partial, and several production-critical consistency/concurrency boundaries are not yet strong enough.

## Severity

### P0 — Must resolve before production
1. **Queue transaction race:** Redis enqueue can happen before the surrounding DB transaction commits. A worker may run before the job row is visible/committed.
2. **Job claiming race:** scheduler can select the same due job more than once when multiple schedulers/workers run.
3. **Purge completeness:** database rows are deleted, but queued Redis work and stored media/external side effects are not fully coordinated.
4. **JSON foreign-key references:** channel/destination IDs stored in JSON cannot enforce relational integrity or tenant consistency.

### P1 — High
5. **Money uses Float:** fixed in this package by changing models to `NUMERIC(18,2)` and adding an Alembic migration; application values should be treated as Decimal.
6. **API 2FA gap:** Bot handlers enforce 2FA session state, while API dependency resolution does not establish an equivalent step-up proof.
7. **Worker idempotency:** external sends need durable per-destination idempotency.
8. **Documentation drift:** architecture references `platform/...` while actual source is under `dastyar/...`.

### P2 — Medium
9. **Roadmap overstates completion:** several features are explicitly partial in the same document.
10. **Test count in README is stale:** source tree contains 32 test files, while README claims 12.
11. **Generic exception handling:** some broad catches can make operational diagnosis harder if not consistently logged/classified.
12. **Polling vs webhook deployment mode:** both capabilities exist; deployment must explicitly choose one.

## Positive Findings

- Clear Platform vs Workspace conceptual separation.
- Dedicated `TenantContext`.
- Granular RBAC.
- Optional Rubika module boundary.
- Persistent DB-backed content/job models.
- Alembic migration history.
- Retry/backoff concepts.
- 32 test modules covering several important areas.
- Production guards for SQLite/Redis fallback.
- TOTP implementation and Bot-side gating.
- Persian/Arabic/English i18n foundation.
- Media send dispatch was already corrected in worker code.

## Verification Evidence

- Python bytecode compilation: **PASS**
- Full pytest run: **NOT VERIFIED** because dependencies were unavailable in the execution environment and package installation could not reach the package index.
- Therefore no claim of a green test suite is made.

## Recommended Fix Order

```text
1. Outbox / queue transaction
2. Atomic job claiming + idempotency
3. Relational destination tables
4. Money Decimal migration
5. Purge lifecycle + asset/queue coordination
6. API 2FA step-up
7. Documentation/roadmap cleanup
8. Full integration/E2E/concurrency/security tests
```

## Fixes Applied in This Package

- Money columns changed to `NUMERIC(18,2)` with migration `20260829_01_money_numeric.py`.
- Inline queue fallback now propagates the resulting job status into `queue_jobs` bookkeeping instead of leaving a false `PENDING` record.
- The larger queue transaction race, atomic claiming, JSON foreign-key integrity and purge/storage coordination remain documented as next hardening phases; they were not hidden behind superficial code changes.
