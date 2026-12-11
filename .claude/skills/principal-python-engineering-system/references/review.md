# Review — risky changes, release readiness, reviewing a diff
Inspect: correctness · regressions · maintainability · security · tests · docs · operational risk.
Method: read `git diff` as a reviewer; classify every finding with the severity scale in `finish`; scan the diff against the anti-pattern list in `finish`.
Output: findings grouped by severity with file+line, evidence and fix; then a verdict (ready / ready after Blocker+High fixed / not ready).
