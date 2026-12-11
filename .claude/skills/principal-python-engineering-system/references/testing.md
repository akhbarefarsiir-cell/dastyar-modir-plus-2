# Testing — test-first and verification ladder
## Test-first (new behavior and bug fixes)
1 Write a test expressing the requirement or reproducing the bug. 2 Run it; confirm it fails for the right reason. 3 Write the smallest code that passes. 4 Run it again, then the related suite. 5 Refactor only with tests green.
A regression test must be shown to fail without the fix. If test-first is impractical (UI, infra, docs-only), say why and use the strongest available verification (`decide` → hard to test).

## Verification ladder
syntax/import check → focused tests → related suite → full suite → integration/runtime. Use the project's own test command (found by inspection). Never report tests as passing unless run THIS session after the last edit.

## Release verification
Full suite + app startup + health/status + one real end-to-end flow + logs read. List anything not run, why, and what the user should run (`finish`).
