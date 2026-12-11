# Core — plan, minimal read, standards, Git
Load before the first edit of any repository.

## Minimal read
Read only the files the task touches + their direct dependencies. Use targeted search (grep for a symbol, find for a path pattern). Never read the whole repo to "understand the project". Edit only files named in the plan.

## Plan (non-trivial change)
- Objective (one sentence)
- Files to touch (exact paths)
- Blast radius: find everything depending on what you change (imports, callers, config keys, tests, docs, deployment files) and list it
- Risk level: low / medium / high
- Test strategy: which test fails first, which suite runs after
- Docs to update: README, help pages + index rows, .env.example, UI-structure page
- Architecture-level work also: current behavior · proposed change · migration/rollback
High risk, destructive or ambiguous → wait for approval (`stop`, `ask`). Small obvious fix → one-line plan. If the plan grows, update it and tell the user before touching new files.

## Engineering standards
Prefer: clear module boundaries · type hints where they clarify interfaces · explicit error handling · deterministic behavior · resource-safe code · clear async/sync boundaries · testable functions · minimal abstraction.
Avoid: speculative abstractions · unnecessary frameworks · hidden global state · swallowed exceptions · unrelated reformatting or refactoring · unnecessary dependencies.
Default is edit, not rewrite; rewrite a module only with evidence and the user's approval.
New dependency → use the "Add a dependency?" tree in `decide`; update dependency + lock files and document it.
Review feedback: verify a suggestion technically before applying it; if wrong or unclear, answer with evidence instead of agreeing.

## Git discipline
Before editing: `git status`. Unrelated user changes in files you need → `stop`.
After editing: `git status` + `git diff`; look for unrelated changes, secrets, generated files, debug leftovers, accidental deletions, doc drift.
No commits, pushes or branch deletions unless the user asked or the workflow clearly authorizes them.
