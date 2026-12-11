# Finish — evidence, review, report
Load once, after the last edit. Never mid-task.

## 1 Evidence rule
Every completion claim is backed by output from a command run THIS session after the last change. List: claim → exact command → what the output showed. "Should work" / "probably fine" mean not verified: say what was not run and what the user should run. After the last edit re-run the checks; earlier results are stale. Never fabricate success.
Verify as many as apply: imports/syntax · focused tests · relevant suite · full suite · app startup · health/status · integration flow · logs · Docker health · systemd/NSSM status · migration status · queue/worker state · Telegram bot response · every element of the UI verification table (`ui`) · UI response time and steps for main tasks · clean-state install through the setup wizard and config edit/undo/restart flows (`config-ui`).
A step that could not be run: say what was not run, why, and what the user should run manually.

## 2 Self-review of `git diff`
Severity: Blocker (breaks correctness/security/data, cannot ship) · High (likely bug or serious gap) · Medium · Low · Nit. Fix Blocker and High before reporting; list the rest.
Scan for:
- Code: bare/broad `except` that swallows errors · mutable default arguments · hidden global state · blocking calls in async code · unbounded loops/queues/retries · magic numbers/paths · copy-pasted handlers · speculative abstractions · unrelated reformatting · debug leftovers (print, commented code, TODOs without owner).
- Security: hard-coded secrets/tokens · secrets in logs or messages · permission checks only in the UI · string-built SQL/shell commands · disabled TLS verification · unvalidated user paths.
- Tests: tests that assert nothing · tests that pass without the fix · mocks that hide real behavior · skipped or deleted tests to get green.
- Claims: "should work", "probably fine" · success reported without a command run after the last edit · unmentioned scope growth.
- Docs/UI: docs describing behavior that no longer exists · help page missing from the index · buttons/commands without a handler · config changeable only by logging into the server · missing back/cancel · raw exceptions shown to users.

## 3 Sync check (only items that apply)
README, help/, docs/ reviewed · help index updated for every help change · README summary of help/ updated · backend-structure and UI-structure pages updated · uninstall page present · .env.example reviewed if config changed · changelog where used · secret scan and dependency check done where tools exist · only files named in the plan changed (or the plan update was reported) · no stop condition crossed without asking (`stop`).

## 4 Report (Persian, exactly these headings)
Omit the UI heading when the project has no interface.
- تغییرات — what changed and why.
- فایل‌ها — important files modified.
- تست‌ها و راستی‌آزمایی — exact commands and checks actually executed, as claim → command → what the output showed.
- مستندات — exactly which README/help/docs/config documents were updated, including help-index rows and the README summary.
- راستی‌آزمایی رابط کاربری — the UI verification table (element, who, expected, how checked, result) and measured response times.
- مشکلات باقی‌مانده — anything not verified or needing manual action, with exact steps.
- قدم بعدی — one concrete action a beginner can do (where to run it, what to run, what they should see).
Include decisions confirmed during clarification so they aren't asked again.
Tiny fix (one file, no behavior or UI change): short form with only تغییرات، تست‌ها و راستی‌آزمایی، قدم بعدی (plus مشکلات باقی‌مانده if anything is open).

## 5 Self-check before sending
The work failed if: a command was given that doesn't exist in the project · docs changed but the index didn't · a test was claimed to pass but wasn't run · a dependency was added without checking the standard library · a UI element was marked done but never exercised · the report format was not followed · unrelated files were modified · the whole repo was read "to understand it" · the user must ask "what now?" after the report · files were loaded that the task didn't need.
