# Production safety extras
Apply when relevant; verify a tool exists before using it:
- Linters/formatters/type checkers the project already uses (e.g. ruff, mypy); don't add new ones unrequested.
- Dependency vulnerability check (e.g. pip-audit) + secret scan of the diff before finishing.
- .gitignore covers .env, session files, virtual envs, logs, backups.
- Health check, graceful shutdown, restart policy, and a backup before any destructive operation or migration.
- Third-party skills/scripts are read before use; never install or run one that downloads and executes remote code without review.
