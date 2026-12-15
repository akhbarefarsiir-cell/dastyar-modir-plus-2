# Observability — logs, metrics, health
Logging: use the `logging` module with named loggers and levels (DEBUG detail, INFO lifecycle/business, WARNING recoverable, ERROR failed operation, CRITICAL cannot continue); never `print` in services. Log start/stop, effective configuration (secrets masked), every external call outcome (target, status, duration), every handled error with context. Put a correlation id (request id, Telegram update id) on every line of one unit of work. Never log secrets, tokens, full message bodies or personal data (`privacy`). Rotate logs or rely on the platform (Docker log driver, journald) and say which in the help pages. Log an error once, at the boundary that handles it, with the traceback.

Metrics (only if the project needs them): counters for events/errors, histograms for latency, gauges for queue size/backlog; consistent names; do not add a metrics system the project lacks.

Health: check real dependencies (DB, queue, external API reachability), not just "process alive". For a bot: an admin status screen/command with version, uptime, last successful update, queue backlog, last error.

Verify: trigger the event, read the actual log line or metric, show it. A logger never exercised is not verified.
