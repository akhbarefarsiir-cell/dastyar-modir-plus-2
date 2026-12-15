"""scripts/backup_postgres.sh is what a production cron job/systemd timer
actually runs unattended — these tests don't require a real Postgres
(pg_dump would fail without one anyway), they just verify the guard rails
that keep it from silently doing the wrong thing: refusing when neither
the environment nor .env provides DATABASE_URL, refusing a non-Postgres
DATABASE_URL, and preferring an already-set environment variable over
whatever .env says.

The real script resolves its own repo root from its own file location
(`BASH_SOURCE`), so exercising ".env exists vs. doesn't" needs a script
copy living under a fake `<tmp>/scripts/` — copying it is also a cheap way
to confirm the checked-in script doesn't secretly depend on anything else
in the real repo layout.
"""

import os
import shutil
import subprocess
from pathlib import Path

SCRIPT_SRC = Path(__file__).resolve().parent.parent / "scripts" / "backup_postgres.sh"


def _sandbox(tmp_path: Path) -> Path:
    scripts_dir = tmp_path / "scripts"
    scripts_dir.mkdir()
    dest = scripts_dir / "backup_postgres.sh"
    shutil.copy(SCRIPT_SRC, dest)
    return dest


def _run(script: Path, env: dict, cwd: Path) -> subprocess.CompletedProcess:
    return subprocess.run(["bash", str(script)], env=env, cwd=cwd, capture_output=True, text=True, timeout=30)


def test_missing_database_url_fails_clearly(tmp_path):
    script = _sandbox(tmp_path)
    result = _run(script, {"PATH": os.environ["PATH"]}, tmp_path)
    assert result.returncode != 0
    assert "DATABASE_URL" in result.stderr


def test_sqlite_database_url_is_rejected(tmp_path):
    script = _sandbox(tmp_path)
    env = {"PATH": os.environ["PATH"], "DATABASE_URL": "sqlite+aiosqlite:///./dev.db"}
    result = _run(script, env, tmp_path)
    assert result.returncode != 0
    assert "PostgreSQL" in result.stderr


def test_env_file_is_used_when_database_url_not_already_set(tmp_path):
    script = _sandbox(tmp_path)
    (tmp_path / ".env").write_text("DATABASE_URL=sqlite+aiosqlite:///./dev.db\n")
    result = _run(script, {"PATH": os.environ["PATH"]}, tmp_path)
    assert result.returncode != 0
    assert "PostgreSQL" in result.stderr  # picked up the sqlite URL from .env and rejected it


def test_environment_variable_takes_priority_over_env_file(tmp_path):
    script = _sandbox(tmp_path)
    (tmp_path / ".env").write_text("DATABASE_URL=not-even-a-url\n")
    env = {"PATH": os.environ["PATH"], "DATABASE_URL": "sqlite+aiosqlite:///./dev.db"}
    result = _run(script, env, tmp_path)
    assert result.returncode != 0
    assert "PostgreSQL" in result.stderr  # rejected the sqlite URL, not "not-even-a-url"
