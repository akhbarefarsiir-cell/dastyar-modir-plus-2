# Level 3 — Orchestrator for large or production work
Coordinate specialist files; enforce one consistent workflow. Specialists: arch, debug, review, security, perf, deploy, plus testing and docs-contract. Use only those that materially help; load each when ENTERING it, not up front. State the chosen sequence + one-line reason before starting. Do not change files until the plan and risk assessment are clear.

| Situation | Sequence |
|---|---|
| Bug | debug → testing → docs |
| New feature | arch (if needed) → implement → testing → docs |
| Security-sensitive feature | arch → implement → security → testing → docs |
| Performance problem | perf → implement → testing → docs |
| Production deployment | security → deploy → verification → docs |
| Large redesign | arch → security → perf (if relevant) → testing → review → docs → deploy |

Never invoke every specialist mechanically.
