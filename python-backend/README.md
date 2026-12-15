# Python backend snapshot (sanitized)

Imported from the private repository `akhbarefarsiir-cell/dastyar-modir-plus` for side-by-side engineering review against the TypeScript application at this repository's root.

- This is a reference snapshot, not a replacement for the TypeScript app.
- The private source repository remains unchanged.
- The confidential `dastyar/backup_notifier/` package and its tests were not imported.
- Hard-coded personal Telegram super-admin IDs were removed from bootstrap. Configure an initial admin only through `BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID`.
- Private deployment/help documents, server-specific paths, secret-injection scripts, and live-database diagnostic scripts were omitted.
- The environment template contains placeholders only. Never commit production secrets.
- Import success does not prove test success or behavioral parity.

## Layout
- `dastyar/`: Python application, bot handlers, services, models, integrations.
- `alembic/`: database migrations.
- `tests/`: Python tests (confidential backup-notifier tests excluded).
- `requirements.txt`, `Dockerfile`, `docker-compose.yml`: Python runtime setup.

## Local verification
From this directory, create a virtual environment, install `requirements-dev.txt`, then run:

```bash
python -m compileall -q dastyar
pytest -q
```
