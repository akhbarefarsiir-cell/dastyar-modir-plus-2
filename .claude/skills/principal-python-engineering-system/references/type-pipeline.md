# Project type: Data pipeline / batch job
Inspect: inputs/outputs, schedule, schema, volumes, failure behavior, how reruns work, storage/retention.
Must have: idempotent runs · checkpoints or atomic output · input validation with quarantine for bad records · run summary (counts in/out/rejected, duration) · alerting on failure · backfill procedure · bounded memory (stream/chunk) · documented schema changes.
Verify: run on a small input; run twice to prove idempotency; feed a bad record; interrupt midway and rerun; show counts and logs. Related: `resilience`, `async`, `database`.
