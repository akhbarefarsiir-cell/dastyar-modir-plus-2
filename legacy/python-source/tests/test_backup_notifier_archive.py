"""Per explicit owner decision, the backup zip includes the ENTIRE project
tree with no exclusions at all — .git, caches, backups/, and even .env.
See archive.py's module docstring for why this isn't an oversight.
"""

import zipfile

from dastyar.backup_notifier.archive import build_backup_zip


def _make_fake_project(root):
    (root / "dastyar").mkdir()
    (root / "dastyar" / "bot.py").write_text("print('hi')")
    (root / ".git").mkdir()
    (root / ".git" / "HEAD").write_text("ref: refs/heads/main")
    (root / "__pycache__").mkdir()
    (root / "__pycache__" / "bot.cpython-312.pyc").write_text("junk")
    (root / "backups").mkdir()
    (root / "backups" / "dastyar-20260101.sql.gz").write_text("dump")
    (root / ".env").write_text("SECRET_KEY=super-secret")
    (root / ".env.example").write_text("SECRET_KEY=")
    (root / "README.md").write_text("# دستیار مدیر")


def test_backup_zip_includes_absolutely_everything(tmp_path):
    project = tmp_path / "project"
    project.mkdir()
    _make_fake_project(project)

    zip_path = build_backup_zip(project, tmp_path / "out.zip")

    with zipfile.ZipFile(zip_path) as zf:
        names = set(zf.namelist())

    assert "dastyar/bot.py" in names
    assert "README.md" in names
    assert ".env.example" in names
    assert ".env" in names
    assert ".git/HEAD" in names
    assert "__pycache__/bot.cpython-312.pyc" in names
    assert "backups/dastyar-20260101.sql.gz" in names
