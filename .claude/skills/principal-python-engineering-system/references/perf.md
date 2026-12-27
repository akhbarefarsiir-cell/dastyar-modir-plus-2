# Performance (and caching)
Inspect: N+1 queries · blocking I/O · excessive network calls · memory growth · unbounded queues · concurrency limits · external API rate limits · cache opportunities · indexes + query plans.

## Measure-first
1 Define metric + target (latency p95, memory, throughput, API calls per action) before changing anything. 2 Measure a baseline with a real workload or faithful sample; save the numbers. 3 Change one thing, re-measure, keep it only if the number improves meaningfully. 4 Prefer fewer calls and better queries/indexes over micro-optimizations; caching last. 5 Report before/after numbers measured THIS session, never estimates.
No optimization of speculative bottlenecks without evidence or documented risk.

## Cache (only when measurement shows repeated expensive work)
For each cache define: key (every input that changes the result) · TTL · max size · invalidation trigger · behavior on miss or backend failure (fall back to source).
Prevent stampedes (lock or single-flight for expensive keys). Never cache secrets or personal data without `privacy`; never share a cache across users when results are user-specific. Document the staleness a user may see. Expose hit rate (log/metric); verify the cache is actually used and actually invalidated.
