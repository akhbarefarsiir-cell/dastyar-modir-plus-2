# Python ↔ TypeScript implementation comparison

Date: 2026-12-15  
Source: `akhbarefarsiir-cell/dastyar-modir-plus` (private, branch `main`)  
Target: `akhbarefarsiir-cell/dastyar-modir-plus-2` (public, branch `main`)  
Imported snapshot: `python-backend/` on branch `feature/import-python-backend-audit-2026-12-15`

## Executive finding

These are not the same codebase at different completion stages. The private
repository is a Python application (FastAPI, aiogram, SQLAlchemy, PostgreSQL,
Redis/arq). The public repository is a separate TypeScript application
(Express, React, Firebase/Firestore-oriented client services and a custom
Telegram runtime). Before this import, the Python application package was
absent from the public tree. It is now preserved under `python-backend/`;
the existing TypeScript application remains at the repository root.

The public repository already contained feature inventory/mapping documents.
Those documents map older Bot A/B capabilities to a planned SaaS architecture,
but a mapping entry is not proof that runtime behavior is complete.

## Repository facts observed

| Item | Private Python source | Public target before import |
|---|---:|---:|
| Tree entries | 436 | 157 |
| Files | 394 | 138 |
| Main implementation language | Python | TypeScript |
| Bot/runtime | aiogram + FastAPI | custom Telegram runtime + Express |
| Persistence | PostgreSQL + SQLAlchemy + Alembic | Firebase/Firestore-oriented services and local store |
| Background work | Redis + arq workers | in-process scheduler/runtime paths |
| Test inventory | 88 Python test files in source; 81 imported after exclusions | no Python backend test suite |

Counts are Git tree counts at the inspected refs, not measures of feature completeness.

## Feature-by-feature status

Status meanings:
- **Present in both**: relevant implementation evidence exists in both trees.
- **Partial / different**: related capability exists, but architecture, scope,
  persistence, or guarantees differ.
- **Python-only in this comparison**: the Python source has an implementation;
  equivalent behavior was not confirmed in the public TypeScript source.
- **Needs runtime verification**: source symbols or UI exist, but acceptance
  behavior needs tests or end-to-end execution.

| Capability | Python source evidence | TypeScript target evidence | Assessment |
|---|---|---|---|
| Telegram bot operation and update handling | aiogram handlers, lifecycle, middleware | `src/telegramRuntime.ts`, bot routes, polling | Present in both; different runtimes |
| Workspace / multi-tenant concepts | workspace models/services, TenantContext | workspace routes, Firestore services, workspace UI | Present in both; isolation guarantees differ |
| Roles and permissions | RBAC models, seed, services, platform-admin handlers | platform admin panel and security module | Partial / different; parity not proven |
| Subscription and plans | subscription models/services, plan/payment handlers | subscription panel and platform routes | Present in both; billing flows need E2E comparison |
| Payment gateway integration | AbanGateway adapter and webhook/API | payments route and platform payment UI | Partial / different; provider and callback parity need tests |
| Force-subscription gate | membership models, verification service, bot handlers | force-subscription-related state/symbols exist, but the full gate contract was not established | Needs runtime verification |
| Direct content publishing | content models, publishing service and handlers | publish center, studio routes, Telegram runtime | Present in both |
| Preview / edit / confirm | bot publishing handlers and tests | publish center and Telegram runtime flows | Present in both; media edge cases need parity tests |
| Scheduling / recurring jobs | persistent job models, Redis/arq workers | scheduler/runtime and scheduling UI/state | Partial / different; Python has a dedicated worker queue |
| Per-channel settings | channel settings handlers/services/models | workspace channel panel and Firestore services | Present in both |
| Watermark / image processing | Pillow processing, watermark service, font/story rendering | mediaWatermark, watermark controls in runtime/studio | Present in both; output parity not verified |
| Caption cleanup / formatting | caption rules and messenger formatting services | cleanup/formatting logic in runtime and studio | Present in both; rule parity needs fixtures |
| Internal messengers (Rubika, Bale, Eitaa, Soroush, iGap) | dedicated modules/clients/services | matching platform terms and relay paths in runtime/studio | Present in both at code-path level; each provider needs live integration tests |
| Instagram content workflow | handlers, models, service, migrations | Instagram-related runtime/studio state and UI | Present in both at partial/code-path level; publishing parity unverified |
| Audit / monitoring | audit models/services, monitoring and platform reports | some audit/report/monitoring state and UI | Partial / different |
| Backup-notifier bot | separate confidential bot package in private source | intentionally not imported | Excluded from public snapshot |
| Database migrations | Alembic history and migration tests | no equivalent Alembic backend in public TypeScript tree | Python-only; TypeScript data migration strategy differs |
| API framework | FastAPI routers and dependencies | Express routes | Present in both; different API contracts |
| Production deployment | Python Dockerfile, Compose, worker services | Node/TypeScript Dockerfile and deployment config | Partial / different |

## Known incomplete or risky areas

The public repository's existing `docs/AUDIT_REPORT.md` records the following
as unresolved or requiring hardening in the TypeScript application:

### P0 — production-critical
1. Queue transaction race: enqueue may happen before the DB transaction commits.
2. Job claiming race: multiple schedulers can select the same due job.
3. Purge completeness: database deletion is not fully coordinated with queued
   work, media assets, and external side effects.
4. JSON foreign-key references: destination IDs in JSON cannot enforce relational
   integrity or tenant consistency.

### P1 — high priority
5. API-side 2FA step-up is not equivalent to Bot-side gating.
6. Durable per-destination idempotency for external sends needs hardening.
7. Architecture and implementation documentation have drifted.
8. The full Python test suite was not verified in the prior audit environment. The imported snapshot contains 81 test files; 7 backup-related tests were excluded with the confidential backup components.

The public audit report says the money representation was changed to
PostgreSQL `NUMERIC(18,2)` in the Python package; this imported snapshot retains
that migration history. It does not prove that the TypeScript application has
the same decimal-safe behavior.

## Security and privacy sanitization applied to the import

- Excluded `dastyar/backup_notifier/`: its source describes itself as a
  confidential source-backup bot and contains a hard-coded Telegram allow-list.
- Removed hard-coded Telegram super-admin IDs from
  `dastyar/bootstrap.py`; bootstrap now uses only
  `BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID`.
- Removed backup-notifier token/state settings from imported Python settings
  and `.env.example`.
- Removed the confidential backup-bot service from imported Compose config.
- Excluded private deployment/help documents that may disclose server-specific
  paths, operational topology, and backup procedures.
- Excluded secret-injection and live-database diagnostic scripts.
- Replaced deployment metadata with a minimal sanitized test fixture.
- No production `.env`, tokens, passwords, private keys, or database dumps
  were intentionally imported.

This is targeted sanitization, not a substitute for an independent secret
scanner and human security review before merging or keeping the public
repository public.

## Recommended next work

1. Run a dedicated secret scan on this branch and review any findings.
2. Install Python dependencies and run `compileall`, the full `pytest` suite,
   lint, and type checks.
3. Build a requirement-level parity matrix using actual test cases, not only
   file/symbol presence.
4. Resolve the P0 queue, job-claiming, purge, and tenant-integrity risks in the
   TypeScript implementation.
5. Compare provider-specific media, formatting, retries, and error handling
   against Python integration tests.
6. Decide whether Python is a migration reference, a supported second backend,
   or the canonical backend. Do not run both runtimes against the same Telegram
   bot token or production queue without an explicit ownership/coordination plan.

## Decision

The sanitized Python source is staged side-by-side under `python-backend/`
on a new feature branch. No changes were made to `main`, and no merge was
performed.
