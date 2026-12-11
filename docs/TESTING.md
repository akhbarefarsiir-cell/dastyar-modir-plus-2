# TESTING STRATEGY

## Current Verification

`python -m compileall` was run successfully against source/tests.

`pytest` could not be executed in the audit environment because required dependencies were not installed and the environment could not reach the package index. This is **NOT VERIFIED**, not a passing result.

## Test Layers

### Unit
- scheduling
- caption rules
- permission checks
- serializers
- media transforms

### Integration
- PostgreSQL repositories
- Redis queue
- Telegram adapter mocks
- Rubika adapter mocks
- Alembic migrations

### E2E
- `/start`
- workspace resolution
- create content
- preview
- publish
- schedule
- retry
- admin/2FA
- subscription gating

### Security
- cross-tenant access
- forged callback workspace ID
- JWT scope confusion
- inactive member
- inactive platform admin
- secret leakage
- webhook secret validation

### Concurrency
- two workers claim one job
- duplicate scheduling tick
- simultaneous publish
- purge vs new subscription
- retry vs cancel

### Contract
- Telegram adapter
- Rubika adapter
- payment gateway
- webhook payloads

## Definition of Done

A feature is not done until:
- tests pass
- migration is tested
- logs/errors are reviewed
- tenant boundary is tested
- docs are updated
- `CLAUDE.md` rules are respected
