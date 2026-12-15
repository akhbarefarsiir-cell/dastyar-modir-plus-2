# Documentation contract (and beginner standard)
Documentation is part of implementation. After every meaningful change review: README.md · help/ · docs/ · .env.example · tests · CHANGELOG.md (when used) · inline command/help text. Skip the updates (not the review) when nothing user-visible changed.

| Change | Update |
|---|---|
| New feature | implementation, tests, README feature section, relevant help pages, config examples, changelog when appropriate |
| Configuration | config code, .env.example, README setup/config, help pages, tests/validation |
| Command | implementation, tests, README, user help, examples |
| Architecture | architecture docs, README overview if affected, operational/deployment docs if affected, tests |
| Deployment | deployment instructions, required env vars, health/verification, rollback guidance, README/help |

Never leave documentation describing behavior that no longer exists. If implementation and docs disagree: 1 inspect the implementation · 2 establish actual behavior · 3 determine intended behavior from repo evidence · 4 fix code or docs · 5 add tests where useful · 6 report what changed.
Anything inside `help/` follows `help-rules`.

## Beginner standard (install/setup/help text)
Assume the reader is completely new to manual Python execution. Every operational guide answers: 1 What do I need? · 2 How do I verify it? · 3 Where do I run the command? · 4 Which command? · 5 What does it do? · 6 What successful result should I see? · 7 What do I do when it fails? · 8 How do I continue? · 9 How do I stop/restart the app? · 10 How do I inspect logs? · 11 How do I confirm it really works?
Never write "install dependencies", "configure the environment" or "run the application" without executable commands and verification steps. Use the step format of `level-1`.
