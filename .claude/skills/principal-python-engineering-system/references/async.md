# Async and concurrency
- No blocking I/O or CPU-heavy work in the event loop; use an executor/thread/process or an async client.
- Keep a reference to every task; no fire-and-forget without error handling (add_done_callback or a supervisor).
- Bound concurrency (semaphore/queue size); no unbounded queues or `gather` over unbounded input.
- Prefer passing data over shared mutable global state; protect shared state (lock, queue, single owner task).
- Handle cancellation: clean up in `finally`; never swallow CancelledError.
- Do not mix sync and async DB sessions/clients in one flow.
- Scheduled jobs: define overlap policy (skip, queue, cancel previous), missed-run behavior, post-restart behavior.
Test races deliberately (two concurrent calls, double-pressed button, simultaneous config edits) and show the result.
