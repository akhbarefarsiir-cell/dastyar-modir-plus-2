# Resilience — network, DB, queue, restarts, partial failure
- Timeouts everywhere: every network/DB/subprocess call has an explicit timeout.
- Retries: only transient errors (timeouts, 5xx, rate limits) and only idempotent operations; exponential backoff with jitter; hard max attempts; log each retry. (This is application design; retrying a failed workflow step is governed by `recover`.)
- Rate limits: honor Retry-After (Telegram retry_after on 429); queue and pace bulk sends.
- Idempotency: the same input processed twice must not duplicate effects (ids, upserts, dedup keys) — critical for duplicate updates and restarts.
- Partial failure: decide per step (retry, skip and report, roll back); never leave data half-written (atomic writes, transactions).
- Graceful shutdown: stop accepting work, finish or persist in-flight work, close connections, exit cleanly so the restart policy works.
- Degraded mode: when a non-critical dependency is down, keep the core working and tell the user plainly.
- Circuit breaker: only when a failing dependency would drag the system down; keep it simple.
Verify by simulating the failure (kill the dependency, return 429/500, restart mid-task) and showing the observed behavior.
