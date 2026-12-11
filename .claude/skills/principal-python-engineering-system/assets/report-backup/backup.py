#!/usr/bin/env python3
"""Standard backup of ONE bot to the shared Telegram report bot (@ai_gozaresh_bot).

Every bot of the owner uses this same file (synced with the skill); only `deploy/backup.json`
differs per project. Python 3.8+, standard library only. See `report-backup` in references/.

    sudo python3 backup.py auto                           # once per server: setup + every bot found, now and later
    sudo python3 backup.py setup                          # once per server: report bot token + chat id
    sudo python3 backup.py install deploy/backup.json     # timer backup-<slug> + first backup now
    sudo python3 backup.py send deploy/backup.json        # send if something changed (what the timer runs)
    sudo python3 backup.py send deploy/backup.json --force --reason manual
    sudo python3 backup.py status deploy/backup.json      # one line: last backup
    sudo python3 backup.py remove deploy/backup.json      # stop the timer (keeps local archives)
    python3 backup.py dry-run deploy/backup.json          # build only, list contents, send nothing
    python3 backup.py page deploy/backup.json             # write the generated help page
    python3 backup.py check deploy/backup.json            # config + help page match the standard

When it sends (timer every `timer_minutes`, default 30): on install (activation), after the code
changed (new git commit = update/deploy), after settings/users/data changed, and at least every
`max_age_hours` (default 24) even with no change. Secrets are masked unless `"secrets": "include"`.

Automatic discovery (`auto`, once per server): copies this tool to /usr/local/lib/ai-gozaresh/backup.py and
installs `backup-autodiscover.timer`. Every 10 minutes it looks for `<folder>/deploy/backup.json` under
/root, /opt, /srv, /home and /var/www (3 levels deep), installs every bot it has not seen yet (first backup at
once), and reports new bots and bots without deploy/backup.json to the report chat. `remove` keeps a bot out.
On the server that runs ai-gozaresh, setup reads its token and chat from /etc/ai-gozaresh/server.env.

Bot panel switch (optional `"panel"` in backup.json): the bot's admin UI writes a small JSON file
(`{"enabled": true|false, "send_now": "<any new value>"}`) in its data folder. Off → the timer sends
nothing; a new `send_now` → sends at once (a systemd .path unit watches the file). After every run the
tool writes `report-backup.status.json` next to it, so the panel can show the last backup or the error.
"""
from __future__ import annotations

import argparse
import datetime as dt
import fnmatch
import getpass
import hashlib
import io
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

VERSION = "1.2.0"
REPORT_BOT = "@ai_gozaresh_bot"
CRED_FILE = Path(os.environ.get("REPORT_CRED_FILE", "/etc/ai-gozaresh/report-bot.env"))
SKILL_REL = ".claude/skills/principal-python-engineering-system/assets/report-backup/backup.py"
SERVER_ENV = Path(os.environ.get("REPORT_SERVER_ENV", "/etc/ai-gozaresh/server.env"))  # ai-gozaresh itself
SYSTEMD_DIR = Path(os.environ.get("REPORT_SYSTEMD_DIR", "/etc/systemd/system"))
SHARED_TOOL = Path(os.environ.get("REPORT_SHARED_TOOL", "/usr/local/lib/ai-gozaresh/backup.py"))
SCAN_ROOTS = os.environ.get("REPORT_SCAN_ROOTS", "/root:/opt:/srv:/home:/var/www")
SCAN_DEPTH = 3
SCAN_SKIP = {"node_modules", "venv", "env", "__pycache__", "site-packages", "dist-packages", "proc", "sys"}
AUTO_UNIT = "backup-autodiscover"
AUTO_MINUTES = 10
TEHRAN = dt.timezone(dt.timedelta(hours=3, minutes=30))  # Iran has no DST since 2022
PART_LIMIT = 45 * 1024 * 1024  # Bot API upload limit is 50 MB
MASK = "***"
SECRET_KEY = re.compile(
    r"(token|secret|passw|pwd|passphrase|api[_-]?key|api[_-]?hash|private|session(?![_-]?(?:name|file|dir|path))|cookie|credential|"
    r"auth[_-]?key|access[_-]?key|_key$|^key$)", re.I)
GENERIC_KEY = re.compile(r"(_key$|^key$)", re.I)  # also names identifiers (badge_key): kept in PK/UNIQUE columns
URL_CREDS = re.compile(r"(\w[\w+.-]*://[^:/@\s]+:)([^@\s]+)(@)")
ALWAYS_EXCLUDE = [".git/", "venv/", ".venv/", "env/", "node_modules/", "__pycache__/", "*.pyc", "*.pyo",
                  ".pytest_cache/", ".claude/", "*.db-journal", "*.db-wal", "*.db-shm", "*.sqlite-wal",
                  "*.sqlite-shm", "report-backup.status.json", "report-backup.status.tmp"]
SECRET_FILES = ["*.session", "*.session-journal", "*.pem", "*.key", "id_rsa*", "id_ed25519*", "*cookies.txt",
                "auth/"]
TEXT_MASKED = {".ini", ".cfg", ".conf", ".toml", ".yaml", ".yml", ".txt", ".properties"}
REASONS = {
    "install": "نصب و فعال‌سازی روی سرور",
    "first": "اولین بکاپ",
    "update": "به‌روزرسانی کد",
    "change": "تغییر تنظیمات یا داده",
    "daily": "بکاپ دوره‌ای",
    "manual": "دستی",
    "panel": "درخواست از پنل ربات",
}
STATUS_NAME = "report-backup.status.json"
FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def fa(value) -> str:
    return str(value).translate(FA_DIGITS)


def die(msg: str, code: int = 1):
    print(f"ERROR: {msg}", file=sys.stderr)
    sys.exit(code)


# ------------------------------------------------------------------------ config + credentials
class Cfg:
    def __init__(self, path: str):
        self.path = Path(path).resolve()
        try:
            self.d = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            die(f"cannot read config {path}: {e}")
        for key in ("slug", "name_fa", "repo", "project_dir", "help_page"):
            if not self.d.get(key):
                die(f"config: '{key}' is required")
        if not self.d.get("include") and not self.d.get("postgres"):
            die("config: 'include' (files/folders) or 'postgres' is required")
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", self.d["slug"]):
            die("config: slug must be lowercase letters, digits and '-'")
        if self.d.get("secrets", "mask") not in ("mask", "include"):
            die("config: secrets must be 'mask' or 'include'")
        self.slug = self.d["slug"]
        self.root = self.path.parent.parent  # <project>/deploy/backup.json
        self.mask = self.d.get("secrets", "mask") == "mask"
        self.unit = f"backup-{self.slug}"
        self.max_age = float(self.d.get("max_age_hours", 24))
        self.minutes = int(self.d.get("timer_minutes", 30))
        panel = self.d.get("panel") or []
        self.panel = [panel] if isinstance(panel, str) else list(panel)
        for item in self.panel:
            if ".." in Path(item).parts or not item.endswith(".json"):
                die(f"config: panel path not allowed: {item!r} (a .json file inside the project or an absolute path)")

    def panel_paths(self) -> list:
        return [Path(x) if Path(x).is_absolute() else self.root / x for x in self.panel]

    def panel_file(self) -> Path | None:
        """The switch file the bot writes: first candidate that exists, else the first whose folder exists."""
        paths = self.panel_paths()
        return (next((p for p in paths if p.is_file()), None)
                or next((p for p in paths if p.parent.is_dir()), None))


def read_panel(cfg: Cfg) -> dict:
    """{"enabled": bool, "send_now": str}; a missing or broken file means on (the bot's default)."""
    f = cfg.panel_file()
    try:
        d = json.loads(f.read_text(encoding="utf-8")) if f and f.is_file() else {}
    except (OSError, ValueError):
        d = {}
    d = d if isinstance(d, dict) else {}
    return {"enabled": d.get("enabled", True) is not False, "send_now": str(d.get("send_now") or "")}


def write_status(cfg: Cfg, **fields) -> None:
    """Status for the bot's panel, next to the switch file; never fails the backup."""
    f = cfg.panel_file()
    if not f:
        return
    out = f.parent / STATUS_NAME
    try:
        old = json.loads(out.read_text(encoding="utf-8")) if out.is_file() else {}
    except (OSError, ValueError):
        old = {}
    old.update(fields, checked_at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
               host=socket.gethostname(), tool=VERSION)
    try:
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(old, ensure_ascii=False, indent=2), encoding="utf-8")
        os.chmod(tmp, 0o644)
        tmp.replace(out)
    except OSError as e:
        print(f"WARNING: cannot write {out}: {e}", file=sys.stderr)


def read_env_file(path: Path) -> dict:
    out = {}
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return out
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        if k.startswith("export "):
            k = k[7:].strip()
        out[k] = v.strip().strip("'\"")
    return out


def credentials() -> dict:
    cred = read_env_file(CRED_FILE)
    for k in ("REPORT_BOT_TOKEN", "REPORT_CHAT_ID", "REPORT_BACKUP_PASSPHRASE", "REPORT_TELEGRAM_API",
              "REPORT_INGEST_URL", "REPORT_INGEST_TOKEN"):
        if os.environ.get(k):
            cred[k] = os.environ[k]
    return cred


def state_dir(slug: str) -> Path:
    base = Path(os.environ.get("REPORT_STATE_DIR") or ("/var/lib/ai-gozaresh" if os.geteuid() == 0
                                                       else Path.home() / ".local/state/ai-gozaresh"))
    d = base / slug
    d.mkdir(parents=True, exist_ok=True)
    os.chmod(base, 0o700)
    os.chmod(d, 0o700)
    return d


# ------------------------------------------------------------------------ Telegram
class TgError(Exception):
    pass


def tg(cred: dict, method: str, fields: dict, file: tuple | None = None, timeout: int = 120) -> dict:
    """Call the Bot API. Never puts the token in an error message."""
    token = cred.get("REPORT_BOT_TOKEN", "")
    if not token:
        raise TgError(f"no report bot token: run 'sudo python3 {SKILL_REL} setup' first")
    base = (cred.get("REPORT_TELEGRAM_API") or "https://api.telegram.org").rstrip("/")  # empty = default
    if not re.match(r"https?://", base):  # urllib would raise with the token inside the message
        raise TgError(f"REPORT_TELEGRAM_API must start with https:// (got {base!r})")
    url = f"{base}/bot{token}/{method}"
    if file:
        boundary = uuid.uuid4().hex
        body = io.BytesIO()
        for k, v in fields.items():
            body.write(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        name, data = file
        body.write(f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{name}"\r\n'
                   "Content-Type: application/octet-stream\r\n\r\n".encode())
        body.write(data)
        body.write(f"\r\n--{boundary}--\r\n".encode())
        payload, ctype = body.getvalue(), f"multipart/form-data; boundary={boundary}"
    else:
        payload, ctype = urllib.parse.urlencode(fields).encode(), "application/x-www-form-urlencoded"
    last = ""
    for attempt in range(4):
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": ctype})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                res = json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            try:
                res = json.loads(e.read().decode("utf-8"))
            except ValueError:
                res = {"ok": False, "error_code": e.code, "description": f"HTTP {e.code}"}
        except (urllib.error.URLError, socket.timeout, ConnectionError, OSError) as e:
            last = f"network error reaching {base}: {getattr(e, 'reason', e)}"
            time.sleep(2 ** attempt * 2)
            continue
        if res.get("ok"):
            return res["result"]
        code, desc = res.get("error_code"), res.get("description", "")
        last = f"Telegram {method} failed: {code} {desc}"
        if code == 429:
            time.sleep(int(res.get("parameters", {}).get("retry_after", 5)) + 1)
            continue
        if code and code >= 500:
            time.sleep(2 ** attempt * 2)
            continue
        if code == 401:
            last += " (the token in /etc/ai-gozaresh/report-bot.env is wrong: run setup again)"
        elif code in (400, 403) and "chat" in desc.lower():
            last += f" (open {REPORT_BOT} in Telegram, press Start, then check REPORT_CHAT_ID)"
        raise TgError(last)
    raise TgError(last)


# ------------------------------------------------------------------------ masking
def mask_value(key: str, value: str) -> tuple[str, bool]:
    if value and SECRET_KEY.search(key) and value != MASK:
        return MASK, True
    new = URL_CREDS.sub(lambda m: m.group(1) + MASK + m.group(3), value)
    return new, new != value


def mask_env(text: str) -> tuple[str, int]:
    n, out = 0, []
    for line in text.splitlines():
        m = re.match(r"^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_.-]*)(\s*=\s*)(.*)$", line)
        if m and not line.lstrip().startswith("#"):
            raw = m.group(4)
            quote = raw[:1] if raw[:1] in "'\"" and raw.endswith(raw[:1]) and len(raw) > 1 else ""
            val = raw[1:-1] if quote else raw
            new, hit = mask_value(m.group(2), val)
            if hit:
                n += 1
                line = f"{m.group(1)}{m.group(2)}{m.group(3)}{quote}{new}{quote}"
        out.append(line)
    return "\n".join(out) + ("\n" if text.endswith("\n") else ""), n


def mask_json(obj, key: str = ""):
    if isinstance(obj, dict):
        n = 0
        for k in list(obj):
            obj[k], c = mask_json(obj[k], str(k))
            n += c
        return obj, n
    if isinstance(obj, list):
        n = 0
        for i, v in enumerate(obj):
            obj[i], c = mask_json(v, key)
            n += c
        return obj, n
    if isinstance(obj, (str, int, float)) and not isinstance(obj, bool) and obj != "":
        new, hit = mask_value(key, str(obj))
        if hit:
            return new, 1
    return obj, 0


def mask_text(text: str, py: bool = False) -> tuple[str, int]:
    """key = value / key: value lines (config.py, .ini, .yaml ...)."""
    n, out = 0, []
    pat = re.compile(r"^(\s*)([A-Za-z_][\w.-]*)(\s*(?::[^=\n]*)?=\s*)(.+?)(\s*(?:#.*)?)$" if py else
                     r"^(\s*)([A-Za-z_][\w.-]*)(\s*[:=]\s*)(.+?)(\s*)$")
    for line in text.splitlines():
        m = pat.match(line)
        if m and not line.lstrip().startswith("#"):
            raw = m.group(4)
            quoted = re.fullmatch(r"([rbfu]?)(['\"])(.*)\2", raw, re.S)
            val = quoted.group(3) if quoted else raw
            if py and not quoted and not re.fullmatch(r"-?\d[\d_.]*", raw):
                new, hit = val, False  # an expression, not a literal: leave it
            else:
                new, hit = mask_value(m.group(2), val)
            if hit:
                n += 1
                q = quoted.group(2) if quoted else ('"' if py else "")
                line = f"{m.group(1)}{m.group(2)}{m.group(3)}{q}{new}{q}{m.group(5)}"
        out.append(line)
    return "\n".join(out) + ("\n" if text.endswith("\n") else ""), n


def mask_pg_dump(src: Path, dst: Path) -> int:
    """Mask secret-named columns inside the COPY blocks of a plain pg_dump."""
    n, cols = 0, None
    with src.open("rb") as fi, dst.open("wb") as fo:
        for line in fi:
            if cols is None:
                m = re.match(rb"^COPY [^(]+\((.*)\) FROM stdin;", line)
                if m:
                    names = [c.strip().strip('"') for c in m.group(1).decode("utf-8", "replace").split(",")]
                    cols = [i for i, c in enumerate(names) if SECRET_KEY.search(c)]
            elif line in (b"\\.\n", b"\\.\r\n"):
                cols = None
            elif cols:
                f = line.rstrip(b"\n").split(b"\t")
                for i in cols:
                    if i < len(f) and f[i] not in (b"\\N", b"", MASK.encode()):
                        f[i] = MASK.encode()
                        n += 1
                line = b"\t".join(f) + b"\n"
            fo.write(line)
    return n


def mask_sqlite(db: Path, extra_sql: list) -> int:
    """Mask secret-named columns and key/value rows with secret keys, then VACUUM (no leftovers)."""
    n = 0
    con = sqlite3.connect(str(db))
    try:
        tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' "
                                            "AND name NOT LIKE 'sqlite_%'")]
        for t in tables:
            q = '"' + t.replace('"', '""') + '"'
            cols = [r[1] for r in con.execute(f"PRAGMA table_info({q})")]
            low = {c.lower(): c for c in cols}
            kcol = next((low[k] for k in ("key", "name", "setting", "k") if k in low), None)
            vcol = next((low[k] for k in ("value", "val", "v", "data") if k in low), None)
            if kcol and vcol:
                kq, vq = '"' + kcol + '"', '"' + vcol + '"'
                for (k,) in con.execute(f"SELECT DISTINCT {kq} FROM {q}").fetchall():
                    if isinstance(k, str) and SECRET_KEY.search(k):
                        n += con.execute(f"UPDATE {q} SET {vq}=? WHERE {kq}=? AND {vq} IS NOT NULL AND {vq}!=''"
                                         f" AND {vq}!=?", (MASK, k, MASK)).rowcount
                # JSON values (e.g. a provider list with "key" fields) are masked inside
                for rowid, v in con.execute(f"SELECT rowid, {vq} FROM {q} WHERE {vq} LIKE '{{%' "
                                            f"OR {vq} LIKE '[%'").fetchall():
                    try:
                        obj, c = mask_json(json.loads(v))
                    except (ValueError, TypeError):
                        continue
                    if c:
                        con.execute(f"UPDATE {q} SET {vq}=? WHERE rowid=?", (json.dumps(obj, ensure_ascii=False),
                                                                              rowid))
                        n += c
            # PRIMARY KEY / UNIQUE columns: one shared "***" would break the constraint and drop the whole db
            uniq = {r[1] for r in con.execute(f"PRAGMA table_info({q})") if r[5]}
            for ix in con.execute(f"PRAGMA index_list({q})").fetchall():
                if ix[2]:
                    iq = '"' + ix[1].replace('"', '""') + '"'
                    uniq |= {r[2] for r in con.execute(f"PRAGMA index_info({iq})")}
            for c in cols:
                if c != kcol and SECRET_KEY.search(c):
                    if c in uniq and GENERIC_KEY.search(c) and not SECRET_KEY.search(GENERIC_KEY.sub("", c)):
                        continue  # an identifier such as badge_key, not a secret
                    cc = '"' + c.replace('"', '""') + '"'
                    if c in uniq:  # ***1, ***2 ... in value order: unique and stable between runs
                        vals = [r[0] for r in con.execute(f"SELECT {cc} FROM {q} WHERE {cc} IS NOT NULL AND "
                                                          f"{cc}!='' AND {cc} NOT LIKE ? ORDER BY {cc}", (MASK + "%",))]
                        for i, v in enumerate(vals, 1):
                            con.execute(f"UPDATE {q} SET {cc}=? WHERE {cc}=?", (f"{MASK}{i}", v))
                        n += len(vals)
                        continue
                    n += con.execute(f"UPDATE {q} SET {cc}=? WHERE {cc} IS NOT NULL AND {cc}!='' AND {cc}!=?",
                                     (MASK, MASK)).rowcount
        for sql in extra_sql:
            n += max(con.execute(sql).rowcount, 0)
        con.commit()
        con.execute("VACUUM")
    finally:
        con.close()
    return n


# ------------------------------------------------------------------------ collecting
def rel_match(rel: str, patterns: list) -> bool:
    parts = rel.split("/")
    for p in patterns:
        if p.endswith("/"):
            p = p[:-1]
            if any(fnmatch.fnmatch(x, p) for x in parts[:-1]) or fnmatch.fnmatch(rel, p) or \
                    fnmatch.fnmatch(rel, p + "/*"):
                return True
        elif fnmatch.fnmatch(rel, p) or fnmatch.fnmatch(parts[-1], p):
            return True
    return False


def ro_uri(p: Path) -> str:
    return "file:" + urllib.parse.quote(str(p.resolve())) + "?mode=ro"


def is_sqlite(p: Path) -> bool:
    try:
        with p.open("rb") as f:
            return f.read(16) == b"SQLite format 3\x00"
    except OSError:
        return False


class Build:
    def __init__(self, cfg: Cfg, work: Path):
        self.cfg, self.work = cfg, work
        self.files: list = []   # dicts: path, bytes, sha256, kind, masked, what
        self.missing: list = []
        self.errors: list = []
        self.masked = 0
        self.stats: list = []
        self.stage = work / "files"
        self.stage.mkdir()
        excl = list(ALWAYS_EXCLUDE) + list(cfg.d.get("exclude", [])) + [Path(x).name for x in cfg.panel]
        if cfg.mask:
            excl += SECRET_FILES
        self.exclude = excl

    def arcname(self, p: Path) -> str:
        try:
            return p.resolve().relative_to(self.cfg.root.resolve()).as_posix()
        except ValueError:
            return "abs" + p.resolve().as_posix()

    def add_file(self, src: Path, what: str, rel: str = ""):
        rel = rel or self.arcname(src)
        if rel_match(rel, self.exclude) or any(f["path"] == rel for f in self.files):
            return
        dst = self.stage / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        kind, masked = "file", 0
        try:
            name, suf = src.name.lower(), src.suffix.lower()
            if is_sqlite(src):
                kind = "sqlite"
                s = sqlite3.connect(ro_uri(src), uri=True, timeout=30)
                d = sqlite3.connect(str(dst))
                try:
                    s.backup(d)
                finally:
                    d.close()
                    s.close()
                if self.cfg.mask:
                    masked = mask_sqlite(dst, self.cfg.d.get("mask_sql", {}).get(rel, []))
            elif self.cfg.mask and (name == ".env" or name.endswith(".env") or name.startswith(".env.")):
                kind = "env"
                text, masked = mask_env(src.read_text(encoding="utf-8", errors="replace"))
                dst.write_text(text, encoding="utf-8")
            elif self.cfg.mask and suf == ".json":
                kind = "json"
                raw = src.read_text(encoding="utf-8", errors="replace")
                try:
                    obj, masked = mask_json(json.loads(raw))
                    dst.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                except ValueError:
                    text, masked = mask_text(raw)
                    dst.write_text(text, encoding="utf-8")
            elif self.cfg.mask and suf == ".py":
                kind = "py"
                text, masked = mask_text(src.read_text(encoding="utf-8", errors="replace"), py=True)
                dst.write_text(text, encoding="utf-8")
            elif self.cfg.mask and suf in TEXT_MASKED:
                kind = "text"
                text, masked = mask_text(src.read_text(encoding="utf-8", errors="replace"))
                dst.write_text(text, encoding="utf-8")
            else:
                shutil.copyfile(src, dst)
        except (OSError, sqlite3.Error) as e:
            self.errors.append(f"{rel}: {e}")
            if dst.exists():
                dst.unlink()
            return
        self.masked += masked
        self.files.append({"path": rel, "bytes": dst.stat().st_size, "sha256": sha256_file(dst), "kind": kind,
                           "masked": masked, "what": what})

    def add_include(self, item: dict):
        pattern, what = item["path"], item.get("what", "")
        base = Path(pattern) if os.path.isabs(pattern) else self.cfg.root / pattern
        if any(ch in pattern for ch in "*?["):
            anchor = Path(base.anchor) if base.is_absolute() else self.cfg.root
            rel = base.relative_to(anchor).as_posix() if base.is_absolute() else pattern
            matches = sorted(anchor.glob(rel))
        else:
            matches = [base] if base.exists() else []
        if not matches:
            if not item.get("optional"):
                self.missing.append(pattern)
            return
        as_ = item.get("as", "")
        for m in matches:
            if m.is_dir():
                for dirpath, dirnames, filenames in os.walk(m):
                    dirnames.sort()
                    dp = Path(dirpath)
                    dirnames[:] = [x for x in dirnames if not rel_match(self.arcname(dp / x) + "/x", self.exclude)]
                    for f in sorted(filenames):
                        if (dp / f).is_file():
                            rel = (as_.rstrip("/") + "/" + (dp / f).relative_to(m).as_posix()) if as_ else ""
                            self.add_file(dp / f, what, rel)
            elif m.is_file():
                self.add_file(m, what, as_)

    def add_postgres(self, item: dict):
        name = item.get("name", "database.sql")
        env = dict(read_env_file(self.cfg.root / ".env"))
        env.update({k: v for k, v in os.environ.items() if k == item.get("url_env", "DATABASE_URL")})
        url = env.get(item.get("url_env", "DATABASE_URL"), "")
        if not url.startswith("postgres"):
            self.errors.append(f"{name}: {item.get('url_env', 'DATABASE_URL')} is not a PostgreSQL URL")
            return
        u = urllib.parse.urlsplit(re.sub(r"^postgres(ql)?(\+\w+)?://", "postgresql://", url))
        db = u.path.lstrip("/") or "postgres"
        dst = self.stage / name
        excl = [f"--exclude-table-data={t}" for t in item.get("exclude_table_data", [])]
        common = ["--no-owner", "--no-privileges", *excl]
        tries = []
        if shutil.which("pg_dump"):
            penv = dict(os.environ, PGPASSWORD=urllib.parse.unquote(u.password or ""))
            tries.append((["pg_dump", "-h", u.hostname or "localhost", "-p", str(u.port or 5432),
                           "-U", urllib.parse.unquote(u.username or "postgres"), *common, db], penv))
        svc = item.get("compose_service")
        if svc and shutil.which("docker"):
            compose = self.cfg.root / item.get("compose_file", "docker-compose.yml")
            tries.append((["docker", "compose", "-f", str(compose), "exec", "-T", svc, "pg_dump",
                           "-U", urllib.parse.unquote(u.username or "postgres"), *common, db], None))
        if not tries:
            self.errors.append(f"{name}: neither pg_dump nor docker compose service is available")
            return
        err = ""
        for argv, penv in tries:
            with dst.open("wb") as out:
                p = subprocess.run(argv, stdout=out, stderr=subprocess.PIPE, env=penv, timeout=1800)
            if p.returncode == 0 and dst.stat().st_size > 0:
                masked = 0
                if self.cfg.mask:
                    raw = dst.with_name(dst.name + ".raw")
                    dst.rename(raw)
                    masked = mask_pg_dump(raw, dst)
                    raw.unlink()
                self.masked += masked
                self.files.append({"path": name, "bytes": dst.stat().st_size, "sha256": sha256_dump(dst),
                                   "kind": "postgres", "masked": masked, "what": item.get("what", "")})
                return
            err = p.stderr.decode("utf-8", "replace").strip().splitlines()[-1:] or [f"exit {p.returncode}"]
            err = err[0]
        dst.unlink()
        err = URL_CREDS.sub(lambda m: m.group(1) + MASK + m.group(3), err)
        self.errors.append(f"{name}: pg_dump failed: {err}")

    def add_stats(self):
        for s in self.cfg.d.get("stats", []):
            dbs = s["db"] if isinstance(s["db"], list) else [s["db"]]
            db = next((self.stage / x for x in dbs if (self.stage / x).exists()), None)
            if db is None:
                continue
            try:
                con = sqlite3.connect(ro_uri(db), uri=True)
                try:
                    value = con.execute(s["sql"]).fetchone()[0]
                finally:
                    con.close()
                self.stats.append((s["label"], value))
            except sqlite3.Error as e:
                self.errors.append(f"stat {s['label']}: {e}")


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_dump(p: Path) -> str:
    """pg_dump output without its comment lines (they can carry versions/times)."""
    h = hashlib.sha256()
    with p.open("rb") as f:
        for line in f:
            if not line.startswith(b"--"):
                h.update(line)
    return h.hexdigest()


def git_info(root: Path) -> dict:
    def g(*args):
        try:
            p = subprocess.run(["git", "-c", f"safe.directory={root}", "-C", str(root), *args],
                               capture_output=True, text=True, timeout=20)
            return p.stdout.strip() if p.returncode == 0 else ""
        except (OSError, subprocess.SubprocessError):
            return ""
    return {"sha": g("rev-parse", "--short=10", "HEAD"), "branch": g("rev-parse", "--abbrev-ref", "HEAD"),
            "subject": g("log", "-1", "--format=%s")[:120]}


def jalali(d: dt.date) -> str:
    gy, gm, gd = d.year, d.month, d.day
    g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
    gy2 = gy + 1 if gm > 2 else gy
    days = 355666 + 365 * gy + (gy2 + 3) // 4 - (gy2 + 99) // 100 + (gy2 + 399) // 400 + gd + g_d_m[gm - 1]
    jy = -1595 + 33 * (days // 12053)
    days %= 12053
    jy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        jy += (days - 1) // 365
        days = (days - 1) % 365
    jm = 1 + days // 31 if days < 186 else 7 + (days - 186) // 30
    jd = 1 + (days % 31 if days < 186 else (days - 186) % 30)
    return f"{jy:04d}/{jm:02d}/{jd:02d}"


def human(n: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1024
    return str(n)


def build(cfg: Cfg, work: Path) -> Build:
    b = Build(cfg, work)
    for item in cfg.d.get("include", []):
        b.add_include(item)
    for item in cfg.d.get("postgres", []):
        b.add_postgres(item)
    b.add_stats()
    return b


def content_hash(b: Build) -> str:
    return hashlib.sha256(json.dumps(sorted((f["path"], f["sha256"]) for f in b.files)).encode()).hexdigest()


def pack(cfg: Cfg, b: Build, reason: str, git: dict, now: dt.datetime, out_dir: Path) -> tuple[Path, dict]:
    local = now.astimezone(TEHRAN)
    stamp = local.strftime("%Y-%m-%d_%H-%M")
    top = f"{cfg.slug}_{stamp}"
    manifest = {
        "tool": f"report-backup {VERSION}", "slug": cfg.slug, "name": cfg.d["name_fa"], "repo": cfg.d["repo"],
        "host": socket.gethostname(), "project_dir": str(cfg.root), "reason": reason,
        "time_utc": now.astimezone(dt.timezone.utc).isoformat(timespec="seconds"),
        "time_tehran": local.isoformat(timespec="seconds"), "jalali": jalali(local.date()),
        "git": git, "secrets": "masked" if cfg.mask else "included", "masked_values": b.masked,
        "files": b.files, "missing": b.missing, "errors": b.errors, "stats": dict(b.stats),
        "restore": "files/ mirrors the project folder; stop the bot, copy back, start it. "
                   "Masked values (***) are not restorable: keep the server's own .env / tokens.",
    }
    (b.work / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    path = out_dir / f"{top}_{reason}.tar.gz"
    with tarfile.open(path, "w:gz") as tar:
        tar.add(b.work / "manifest.json", arcname=f"{top}/manifest.json")
        for f in b.files:
            tar.add(b.stage / f["path"], arcname=f"{top}/files/{f['path']}")
    os.chmod(path, 0o600)
    return path, manifest


def encrypt(path: Path, passphrase: str) -> Path:
    if not shutil.which("openssl"):
        raise TgError("REPORT_BACKUP_PASSPHRASE is set but openssl is not installed (sudo apt install openssl); "
                      "refusing to send unencrypted")
    out = path.with_name(path.name + ".enc")
    p = subprocess.run(["openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "200000", "-salt", "-in", str(path),
                        "-out", str(out), "-pass", "env:REPORT_BACKUP_PASSPHRASE"],
                       env=dict(os.environ, REPORT_BACKUP_PASSPHRASE=passphrase), capture_output=True, text=True)
    if p.returncode:
        raise TgError(f"openssl encryption failed: {p.stderr.strip()[:200]}")
    os.chmod(out, 0o600)
    path.unlink()
    return out


def caption(cfg: Cfg, m: dict, archive: Path, parts: int, encrypted: bool) -> str:
    local = dt.datetime.fromisoformat(m["time_tehran"])
    g = m["git"]
    lines = [
        f"🗄 بکاپ «{cfg.d['name_fa']}»",
        f"🤖 ربات: {cfg.slug} · {cfg.d['repo']}",
        f"🖥 سرور: {m['host']} · {m['project_dir']}",
        f"🕒 زمان: {fa(m['jalali'])} ساعت {fa(local.strftime('%H:%M'))} تهران ({local.strftime('%Y-%m-%d')})",
        f"📌 دلیل: {REASONS.get(m['reason'], m['reason'])}",
    ]
    if g.get("sha"):
        lines.append(f"🔖 کد: {g['branch']}@{g['sha']} — {g['subject'][:60]}")
    lines.append(f"📦 {fa(len(m['files']))} فایل، {human(archive.stat().st_size)}"
                 + (f"، {fa(parts)} تکه" if parts > 1 else ""))
    for label, value in m["stats"].items():
        lines.append(f"• {label}: {fa(value)}")
    lines.append("🔒 رمزها و توکن‌ها: " + (f"پنهان شده ({fa(m['masked_values'])} مقدار)" if cfg.mask
                                          else "داخل بکاپ هستند (secrets=include)"))
    if encrypted:
        lines.append("🔐 فایل رمزگذاری شده است (openssl، راهنمای پروژه ← بازیابی)")
    if m["missing"]:
        lines.append("ℹ️ پیدا نشد: " + "، ".join(m["missing"])[:200])
    if m["errors"]:
        lines.append("⚠️ خطا: " + " | ".join(m["errors"])[:300])
    if parts > 1:
        lines.append(f"🧩 بعد از دانلود همه‌ی تکه‌ها: cat {archive.name}.part* > {archive.name}")
    text = "\n".join(lines)
    return text[:1020]


def keep_last(d: Path, n: int = 3):
    files = sorted((p for p in d.iterdir() if p.is_file() and ".tar.gz" in p.name), key=lambda p: p.stat().st_mtime)
    for p in files[:-n]:
        p.unlink()


# ------------------------------------------------------------------------ commands
def ingest(cred: dict, cfg: "Cfg", name: str, chunk: bytes, cap: str, reason: str, sha: str | None) -> None:
    """Optional: post the archive to the ai-gozaresh server (REPORT_INGEST_URL). The server stores it, keeps
    history, watches for late backups and forwards the file to Telegram. Raises TgError on failure."""
    import base64
    meta = {"slug": cfg.slug, "name_fa": cfg.d["name_fa"], "host": socket.gethostname(), "reason": reason,
            "filename": name, "caption": cap, "commit": sha or "", "max_age_hours": cfg.max_age}
    url = cred["REPORT_INGEST_URL"].rstrip("/") + "/api/v1/backups"
    headers = {"Authorization": f"Bearer {cred.get('REPORT_INGEST_TOKEN', '')}", "Content-Type": "application/octet-stream",
               "X-Backup-Meta": base64.b64encode(json.dumps(meta, ensure_ascii=False).encode()).decode()}
    last = ""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=chunk, headers=headers), timeout=600):
                return
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}"
            if e.code < 500:  # 4xx will not heal by retrying (bad token / meta / size)
                break
        except (urllib.error.URLError, socket.timeout, ConnectionError, OSError) as e:
            last = f"network error: {getattr(e, 'reason', e)}"
        time.sleep(2 ** attempt * 2)
    raise TgError(f"ingest server {cred['REPORT_INGEST_URL']}: {last}")


def cmd_send(cfg: Cfg, reason: str | None, force: bool) -> int:
    cred = credentials()
    use_ingest = bool(cred.get("REPORT_INGEST_URL") and cred.get("REPORT_INGEST_TOKEN"))
    direct = bool(cred.get("REPORT_BOT_TOKEN") and cred.get("REPORT_CHAT_ID"))
    if not direct and not use_ingest:
        write_status(cfg, ok=False, error="report bot is not set up on this server (backup.py setup)")
        die(f"report bot is not set up on this server: sudo python3 {SKILL_REL} setup")
    sdir = state_dir(cfg.slug)
    state_file = sdir / "state.json"
    try:
        state = json.loads(state_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        state = {}
    panel = read_panel(cfg) if cfg.panel else {"enabled": True, "send_now": ""}
    if panel["send_now"] and panel["send_now"] != state.get("panel_request"):
        force, reason = True, reason or "panel"
    elif not panel["enabled"] and not force:
        write_status(cfg, enabled=False, ok=True, error="")
        print("skipped: backup is turned off in the bot panel")
        return 0
    now = dt.datetime.now(dt.timezone.utc)
    git = git_info(cfg.root)
    with tempfile.TemporaryDirectory(prefix=f"backup-{cfg.slug}-") as tmp:
        b = build(cfg, Path(tmp))
        h = content_hash(b)
        if not force:
            age = (now - dt.datetime.fromisoformat(state["sent_at"])).total_seconds() / 3600 \
                if state.get("sent_at") else None
            auto = ("first" if not state else "update" if git["sha"] and git["sha"] != state.get("sha")
                    else "change" if h != state.get("content") else "daily" if age is None or age >= cfg.max_age
                    else None)
            if auto is None:
                write_status(cfg, enabled=panel["enabled"], ok=True, error="")
                print(f"nothing to send: no change since {state['sent_at']}")
                return 0
            reason = reason or auto
        reason = reason or "manual"
        archive, manifest = pack(cfg, b, reason, git, now, sdir)
    encrypted = bool(cred.get("REPORT_BACKUP_PASSPHRASE"))
    try:
        if encrypted:
            archive = encrypt(archive, cred["REPORT_BACKUP_PASSPHRASE"])
        data = archive.read_bytes()
        chunks = [data[i:i + PART_LIMIT] for i in range(0, len(data), PART_LIMIT)] or [b""]
        cap = caption(cfg, manifest, archive, len(chunks), encrypted)
        for i, chunk in enumerate(chunks, 1):
            name = archive.name if len(chunks) == 1 else f"{archive.name}.part{i:02d}"
            if use_ingest:
                try:
                    ingest(cred, cfg, name, chunk, cap if i == 1 else "", reason, git["sha"])
                    continue
                except TgError as e:
                    if not direct:
                        raise
                    print(f"WARNING: {e}; sending straight to Telegram instead", file=sys.stderr)
            fields = {"chat_id": cred["REPORT_CHAT_ID"]}
            if i == 1:
                fields["caption"] = cap
            tg(cred, "sendDocument", fields, (name, chunk), timeout=600)
    except TgError as e:
        write_status(cfg, enabled=panel["enabled"], ok=False, error=f"not sent: {e}"[:300])
        print(f"ERROR: backup not sent: {e}; kept locally: {archive}", file=sys.stderr)
        return 1
    finally:
        keep_last(sdir)
    state = {"sent_at": now.isoformat(timespec="seconds"), "sha": git["sha"], "content": h, "reason": reason,
             "file": archive.name, "bytes": archive.stat().st_size if archive.exists() else 0,
             "panel_request": panel["send_now"] or state.get("panel_request", "")}
    state_file.write_text(json.dumps(state, indent=2), encoding="utf-8")
    write_status(cfg, enabled=panel["enabled"], ok=not manifest["errors"], error=" | ".join(manifest["errors"])[:300],
                 last_sent_at=state["sent_at"], last_reason=reason, last_reason_fa=REASONS.get(reason, reason),
                 last_file=archive.name, last_bytes=state["bytes"])
    print(f"sent {archive.name} ({human(state['bytes'])}, {len(manifest['files'])} files, reason {reason})"
          + (f"; WARNING: {len(manifest['errors'])} error(s): " + " | ".join(manifest["errors"])
             if manifest["errors"] else ""))
    return 1 if manifest["errors"] else 0


def cmd_dry_run(cfg: Cfg) -> int:
    with tempfile.TemporaryDirectory(prefix=f"backup-{cfg.slug}-") as tmp:
        b = build(cfg, Path(tmp))
        out = Path(tmp) / "out"
        out.mkdir()
        archive, m = pack(cfg, b, "manual", git_info(cfg.root), dt.datetime.now(dt.timezone.utc), out)
        for f in m["files"]:
            print(f"  {f['kind']:8} {human(f['bytes']):>9}  {f['path']}" + (f"  (masked {f['masked']})"
                                                                           if f["masked"] else ""))
        for p in m["missing"]:
            print(f"  missing  {p}")
        for e in m["errors"]:
            print(f"  ERROR    {e}")
        print("---- caption ----")
        print(caption(cfg, m, archive, 1, False))
        print(f"dry-run OK: {len(m['files'])} files, {human(archive.stat().st_size)}, nothing sent")
    return 1 if m["errors"] else 0


def need_root():
    if os.geteuid() != 0:
        die("run it with sudo")


def cmd_setup(reset: bool) -> int:
    need_root()
    cred = credentials()
    if cred.get("REPORT_BOT_TOKEN") and cred.get("REPORT_CHAT_ID") and not reset:
        try:
            me = tg(cred, "getMe", {})
        except TgError as e:
            die(f"saved settings do not work: {e}. Run: sudo python3 {SKILL_REL} setup --reset")
        print(f"OK: already set up: @{me.get('username')} -> chat {cred['REPORT_CHAT_ID']} ({CRED_FILE})")
        return 0
    local = from_server_env()
    if local:
        print(f"using the report bot settings of ai-gozaresh on this server ({SERVER_ENV})")
    token = os.environ.get("REPORT_BOT_TOKEN") or local.get("REPORT_BOT_TOKEN") or getpass.getpass(
        f"Token of {REPORT_BOT} (from @BotFather, input is hidden): ").strip()
    if not re.fullmatch(r"\d{5,}:[\w-]{30,}", token):
        die("that is not a bot token (it looks like 123456789:AA...); copy it again from @BotFather")
    cred = {"REPORT_BOT_TOKEN": token,
            "REPORT_TELEGRAM_API": cred.get("REPORT_TELEGRAM_API") or local.get("REPORT_TELEGRAM_API", "")}
    try:
        me = tg(cred, "getMe", {})
    except TgError as e:
        die(str(e))
    chat = os.environ.get("REPORT_CHAT_ID") or local.get("REPORT_CHAT_ID") or input(
        "Numeric chat id to receive backups (Enter = detect it from your /start): ").strip()
    if not chat:
        print(f"Now open @{me.get('username')} in Telegram and send /start (waiting up to 3 minutes)...")
        deadline, offset = time.time() + 180, 0
        while not chat and time.time() < deadline:
            try:
                ups = tg(cred, "getUpdates", {"timeout": 25, "offset": offset}, timeout=40)
            except TgError as e:
                die(f"{e}. Another program may be reading this bot; run setup again and type your numeric "
                    "id (send /start to @userinfobot to see it)")
            for u in ups:
                offset = u["update_id"] + 1
                msg = u.get("message") or u.get("channel_post") or {}
                if str(msg.get("text", "")).startswith("/start"):
                    chat = str(msg["chat"]["id"])
        if not chat:
            die("no /start arrived in 3 minutes; run setup again")
    if not re.fullmatch(r"-?\d{5,}", chat):
        die("chat id must be a number like 123456789 (or -100... for a group/channel)")
    cred["REPORT_CHAT_ID"] = chat
    try:
        tg(cred, "sendMessage", {"chat_id": chat, "text": f"✅ سرور {socket.gethostname()} به ربات گزارش و بکاپ "
                                                         "وصل شد. بکاپ ربات‌های این سرور به همین چت می‌آید."})
    except TgError as e:
        die(str(e))
    CRED_FILE.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(CRED_FILE.parent, 0o700)
    old = read_env_file(CRED_FILE)
    lines = ["# Report/backup bot for every bot on this server (report-backup standard). Never commit this.",
             f"REPORT_BOT_TOKEN={token}", f"REPORT_CHAT_ID={chat}"]
    keep = {"REPORT_BACKUP_PASSPHRASE": old.get("REPORT_BACKUP_PASSPHRASE"),
            "REPORT_TELEGRAM_API": cred.get("REPORT_TELEGRAM_API") or old.get("REPORT_TELEGRAM_API"),
            "REPORT_INGEST_URL": old.get("REPORT_INGEST_URL") or local.get("REPORT_INGEST_URL"),
            "REPORT_INGEST_TOKEN": old.get("REPORT_INGEST_TOKEN") or local.get("REPORT_INGEST_TOKEN")}
    lines += [f"{k}={v}" for k, v in keep.items() if v]
    fd = os.open(str(CRED_FILE), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    os.chmod(CRED_FILE, 0o600)
    print(f"OK: saved {CRED_FILE} (bot @{me.get('username')}, chat {chat}); a test message was sent")
    return 0


def from_server_env() -> dict:
    """Report bot settings from ai-gozaresh's own env file, when this server runs it (same token + owner)."""
    e = read_env_file(SERVER_ENV)
    owners = sorted(int(x) for x in e.get("GOZARESH_OWNER_IDS", "").replace(" ", "").split(",")
                    if x.lstrip("-").isdigit())
    if not e.get("GOZARESH_BOT_TOKEN") or not owners:
        return {}
    out = {"REPORT_BOT_TOKEN": e["GOZARESH_BOT_TOKEN"], "REPORT_CHAT_ID": e.get("GOZARESH_CHAT_ID") or str(owners[0]),
           "REPORT_TELEGRAM_API": e.get("GOZARESH_TELEGRAM_API", "")}
    if len(e.get("GOZARESH_INGEST_TOKEN", "")) >= 24:  # API on this host: history, /status and late alerts
        out["REPORT_INGEST_URL"] = f"http://127.0.0.1:{e.get('GOZARESH_PORT') or 8088}"
        out["REPORT_INGEST_TOKEN"] = e["GOZARESH_INGEST_TOKEN"]
    return out


def path_unit(cfg: Cfg) -> str:
    """Runs the backup service as soon as the bot panel writes its switch file (on/off/send now)."""
    watch = "\n".join(f"PathModified={p}" for p in cfg.panel_paths())
    return f"""[Unit]
Description=Backup of {cfg.slug}: react to the bot panel switch at once

[Path]
{watch}
Unit={cfg.unit}.service

[Install]
WantedBy=paths.target
"""


def units(cfg: Cfg, script: Path | None = None) -> tuple[str, str]:
    script = script or Path(__file__).resolve()
    service = f"""[Unit]
Description=Backup of {cfg.slug} to the report bot ({REPORT_BOT})
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
WorkingDirectory={cfg.root}
ExecStart={sys.executable} {script} send {cfg.path}
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=3600
"""
    timer = f"""[Unit]
Description=Backup of {cfg.slug} every {cfg.minutes} minutes when something changed

[Timer]
OnBootSec=5min
OnUnitActiveSec={cfg.minutes}min
RandomizedDelaySec=60
Persistent=true

[Install]
WantedBy=timers.target
"""
    return service, timer


def systemctl(*args):
    p = subprocess.run(["systemctl", *args], capture_output=True, text=True)
    if p.returncode:
        die(f"systemctl {' '.join(args)}: {p.stderr.strip()}")


def write_units(cfg: Cfg, script: Path | None = None) -> None:
    service, timer = units(cfg, script)
    (SYSTEMD_DIR / f"{cfg.unit}.service").write_text(service, encoding="utf-8")
    (SYSTEMD_DIR / f"{cfg.unit}.timer").write_text(timer, encoding="utf-8")
    if cfg.panel:
        (SYSTEMD_DIR / f"{cfg.unit}.path").write_text(path_unit(cfg), encoding="utf-8")
    systemctl("daemon-reload")


def cmd_install(cfg: Cfg) -> int:
    need_root()
    cred = credentials()
    if not cred.get("REPORT_BOT_TOKEN") or not cred.get("REPORT_CHAT_ID"):
        die(f"report bot is not set up on this server yet: sudo python3 {SKILL_REL} setup")
    auto_state(lambda st: st["skip"].remove(cfg.slug) if cfg.slug in st["skip"] else None)
    write_units(cfg)
    systemctl("enable", "--now", f"{cfg.unit}.timer")
    if cfg.panel:
        systemctl("enable", "--now", f"{cfg.unit}.path")
    rc = cmd_send(cfg, "install", True)
    print(f"OK: {cfg.unit}.timer active (every {cfg.minutes} min when something changed)" if rc == 0 else
          f"{cfg.unit}.timer is active but the first backup had a problem (see the line above)")
    return rc


def cmd_remove(cfg: Cfg) -> int:
    need_root()
    subprocess.run(["systemctl", "disable", "--now", f"{cfg.unit}.timer"], capture_output=True)
    subprocess.run(["systemctl", "disable", "--now", f"{cfg.unit}.path"], capture_output=True)
    for suffix in ("timer", "path", "service"):
        p = SYSTEMD_DIR / f"{cfg.unit}.{suffix}"
        if p.exists():
            p.unlink()
    systemctl("daemon-reload")
    auto_state(lambda st: st["skip"].append(cfg.slug) if cfg.slug not in st["skip"] else None)
    print(f"OK: {cfg.unit} removed; local copies stay in {state_dir(cfg.slug)}")
    return 0


def cmd_status(cfg: Cfg) -> int:
    try:
        s = json.loads((state_dir(cfg.slug) / "state.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        print("no backup sent yet from this server")
        return 1
    print(f"last backup {s['sent_at']} reason {s['reason']} file {s['file']} ({human(s.get('bytes', 0))})"
          + (f"; bot panel: {'on' if read_panel(cfg)['enabled'] else 'off'}" if cfg.panel else ""))
    return 0


# ------------------------------------------------------------------------ automatic discovery
def auto_state(change=None) -> dict:
    """/var/lib/ai-gozaresh/autodiscover.json: bots removed on purpose (skip) and problems already reported."""
    f = state_dir("_autodiscover") / "state.json"
    try:
        st = json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        st = {}
    st = {"skip": list(st.get("skip", [])), "reported": list(st.get("reported", []))}
    if change:
        change(st)
        f.write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")
    return st


def find_projects(roots: str = None) -> tuple[list, list]:
    """(deploy/backup.json files, project folders that have the skill but no deploy/backup.json)."""
    configs, without = [], []
    for root in (roots or SCAN_ROOTS).split(":"):
        base = Path(root)
        if not root or not base.is_dir():
            continue
        for dirpath, dirnames, _ in os.walk(base, onerror=lambda e: None):
            here = Path(dirpath)
            depth = len(here.relative_to(base).parts)
            if (here / "deploy" / "backup.json").is_file():
                configs.append((here / "deploy" / "backup.json").resolve())
                dirnames[:] = []
            elif (here / SKILL_REL).is_file() and not (here / "principal-python-engineering-system").is_dir():
                without.append(here)
                dirnames[:] = []
            elif depth >= SCAN_DEPTH:
                dirnames[:] = []
            else:
                dirnames[:] = sorted(d for d in dirnames if not d.startswith(".") and d not in SCAN_SKIP)
    return sorted(set(configs)), sorted(set(without))


def version_of(script: Path) -> tuple:
    try:
        m = re.search(r'^VERSION = "(\d+)\.(\d+)\.(\d+)"', script.read_text(encoding="utf-8"), re.M)
    except OSError:
        return ()
    return tuple(int(x) for x in m.groups()) if m else ()


def root_only(p: Path) -> bool:
    """Runs as root: only trust files that no other user can change."""
    try:
        st = p.stat()
    except OSError:
        return False
    return st.st_uid == os.geteuid() and not st.st_mode & 0o022


def refresh_shared(candidates: list) -> Path:
    """Keep the shared copy at the newest backup.py found on this server (bots update theirs with git pull)."""
    best = max([Path(__file__).resolve(), *filter(root_only, candidates)], key=version_of)
    if not SHARED_TOOL.is_file() or version_of(best) > version_of(SHARED_TOOL):
        SHARED_TOOL.parent.mkdir(parents=True, exist_ok=True)
        tmp = SHARED_TOOL.with_suffix(".tmp")
        shutil.copyfile(best, tmp)
        os.chmod(tmp, 0o755)
        tmp.replace(SHARED_TOOL)
    return SHARED_TOOL


def cmd_discover(announce: bool = False) -> int:
    """Install every bot of this server that has deploy/backup.json; report what is new."""
    need_root()
    cred = credentials()
    if not (cred.get("REPORT_BOT_TOKEN") and cred.get("REPORT_CHAT_ID")) and not cred.get("REPORT_INGEST_URL"):
        die(f"report bot is not set up on this server yet: sudo python3 {SKILL_REL} auto")
    configs, without = find_projects()
    tool = refresh_shared([c.parent.parent / SKILL_REL for c in configs if (c.parent.parent / SKILL_REL).is_file()])
    st = auto_state()
    added, active, problems, slugs = [], [], [], {}
    for path in configs:
        if not root_only(path):
            problems.append(f"⚠️ {path}: مالکش root نیست یا دیگران می‌توانند عوضش کنند؛ خودکار وصل نشد "
                            "(اگر مطمئنید، install همان ربات را دستی بزنید)")
            continue
        try:
            cfg = Cfg(str(path))
        except SystemExit:
            problems.append(f"⚠️ {path}: deploy/backup.json خراب است (dry-run همان ربات را بزنید)")
            continue
        if cfg.slug in slugs:
            problems.append(f"⚠️ نام تکراری {cfg.slug}: {slugs[cfg.slug]} و {cfg.root}؛ فقط اولی بکاپ می‌شود")
            continue
        slugs[cfg.slug] = cfg.root
        if cfg.slug in st["skip"]:
            continue
        unit = SYSTEMD_DIR / f"{cfg.unit}.service"
        old = unit.read_text(encoding="utf-8") if unit.is_file() else ""
        if f" send {cfg.path}\n" in old:
            active.append(cfg.d["name_fa"])
            continue
        try:
            write_units(cfg, tool)
            systemctl("enable", "--now", f"{cfg.unit}.timer")
            if cfg.panel:
                systemctl("enable", "--now", f"{cfg.unit}.path")
            rc = cmd_send(cfg, "install", True)
        except SystemExit:
            rc = 1
        print(f"{'installed' if rc == 0 else 'PROBLEM'}: {cfg.unit} ({cfg.root})")
        (added if rc == 0 else problems).append(
            f"✅ {cfg.d['name_fa']} ({cfg.root})" if rc == 0 else
            f"⚠️ {cfg.d['name_fa']} ({cfg.root}): اولین بکاپ نرسید؛ status همان ربات را ببینید")
    for folder in without:
        problems.append(f"ℹ️ {folder}: deploy/backup.json ندارد؛ از Claude در مخزن همین ربات بخواهید بکاپ را بسازد")
    for slug in (s for s in st["skip"] if s in slugs):
        print(f"skipped (removed on purpose): backup-{slug}")
    new = [p for p in problems if p not in st["reported"]]
    auto_state(lambda s: s.update(reported=sorted(set(problems))))  # a fixed problem is reported again if it returns
    lines = added + new
    if announce:
        lines = added + problems + ([f"🔁 از قبل فعال: {', '.join(active)}"] if active else [])
    if lines and cred.get("REPORT_BOT_TOKEN") and cred.get("REPORT_CHAT_ID"):
        text = f"🔎 ربات‌های سرور {socket.gethostname()}:\n" + "\n".join(lines)
        if not configs and not without:
            text += "\nهیچ رباتی پیدا نشد."
        try:
            tg(cred, "sendMessage", {"chat_id": cred["REPORT_CHAT_ID"], "text": text[:4000]})
        except TgError as e:
            print(f"WARNING: report not sent: {e}", file=sys.stderr)
    print(f"OK: {len(added)} new, {len(active)} already active, {len(problems)} problem(s), "
          f"{len(without)} without deploy/backup.json")
    return 0


def cmd_auto(reset: bool) -> int:
    """Once per server: report bot settings + a timer that finds and installs every bot, now and later."""
    need_root()
    cred = credentials()
    if reset or not (cred.get("REPORT_BOT_TOKEN") and cred.get("REPORT_CHAT_ID")):
        cmd_setup(reset)
    configs, _ = find_projects()
    tool = refresh_shared([c.parent.parent / SKILL_REL for c in configs if (c.parent.parent / SKILL_REL).is_file()])
    (SYSTEMD_DIR / f"{AUTO_UNIT}.service").write_text(f"""[Unit]
Description=Find bots on this server and back them up to the report bot ({REPORT_BOT})
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart={sys.executable} {tool} discover
Nice=10
TimeoutStartSec=3600
""", encoding="utf-8")
    (SYSTEMD_DIR / f"{AUTO_UNIT}.timer").write_text(f"""[Unit]
Description=Look for new bots every {AUTO_MINUTES} minutes

[Timer]
OnBootSec=3min
OnUnitActiveSec={AUTO_MINUTES}min
Persistent=true

[Install]
WantedBy=timers.target
""", encoding="utf-8")
    systemctl("daemon-reload")
    systemctl("enable", f"{AUTO_UNIT}.timer")
    rc = cmd_discover(announce=True)
    systemctl("start", f"{AUTO_UNIT}.timer")
    print(f"OK: {AUTO_UNIT}.timer active (new bots are found every {AUTO_MINUTES} min)")
    return rc


# ------------------------------------------------------------------------ help page
def block(command: str, result: str) -> str:
    return f"```bash\n{command}\n```\nنتیجه‌ی درست: {result}\n"


def render_page(cfg: Cfg) -> str:
    d, s, u = cfg.d, cfg.slug, cfg.unit
    py = f"sudo python3 {SKILL_REL}"
    pages = d.get("pages", {})

    def link(role, fallback=""):
        item = pages.get(role)
        return f"[{item[0]}]({item[1]})" if item else fallback

    rows = "\n".join(f"| `{i['path']}` | {i.get('what', '')} |" for i in d.get("include", []))
    rows += "".join(f"\n| پایگاه داده‌ی PostgreSQL (`{p.get('name', 'database.sql')}`) | {p.get('what', '')} |"
                    for p in d.get("postgres", []))
    excluded = ", ".join(f"`{x}`" for x in d.get("exclude", []))
    secret_line = ("رمزها، توکن‌ها، کلیدها و فایل‌های session **داخل بکاپ نیستند**: مقدارشان با `***` "
                   "جایگزین می‌شود (در `.env`، فایل‌های JSON، `config.py` و ستون‌هایی از پایگاه داده که نامشان "
                   "token/secret/password/session/key دارد). برای همین بعد از بازیابی، `.env` و توکن‌های فعلیِ "
                   "سرور را نگه دارید." if cfg.mask else
                   "⚠️ این پروژه `\"secrets\": \"include\"` دارد: رمزها، توکن‌ها و session داخل بکاپ هستند. هرکس "
                   "فایل را بگیرد همه‌ی دسترسی‌های ربات را دارد؛ رمزگذاری (بخش آخر) را حتماً روشن کنید.")
    pg_restore = ""
    ok_sql = "چند خط `SET`، `CREATE TABLE` و `COPY` چاپ می‌شود و خطای `ERROR` نمی‌آید."
    for p in d.get("postgres", []):
        name, db = p.get("name", "database.sql"), p.get("db_name", "postgres")
        pg_restore += ("\nبرای پایگاه داده، روی یک پایگاه داده‌ی **خالی** (نصب بدون Docker):\n\n"
                       + block(f"sudo -u postgres psql {db} < files/{name}", ok_sql))
        if p.get("compose_service"):
            pg_restore += ("\nهمان کار برای نصب با Docker:\n\n"
                           + block(f"sudo docker compose -f {d['project_dir']}/docker-compose.yml exec -T "
                                   f"{p['compose_service']} psql -U {p.get('db_user', 'postgres')} {db} < "
                                   f"files/{name}", ok_sql))
        pg_restore += ("\nستون‌های محرمانه (نامشان token/secret/password/...) در این فایل `***` هستند؛ "
                       "اگر روی پایگاه داده‌ی تازه بازیابی می‌کنید، آن مقدارها را دوباره از پنل ربات وارد کنید.\n"
                       if cfg.mask else "")
    manual = f"\nروش کامل بکاپ و بازیابیِ دستی: {link('backup')}.\n" if pages.get("backup") else ""
    panel = ""
    if cfg.panel:
        where = d.get("panel_ui") or "پنل مدیریت ربات ← بخش بکاپ"
        panel = f"""
## روشن و خاموش کردن از داخل ربات (تیک بکاپ)

بعد از گام ۳ لازم نیست دوباره سراغ سرور بیایید: در خود ربات به **{where}** بروید.

| گزینه | کار |
|---|---|
| ✅ بکاپ و گزارش به {REPORT_BOT} روشن | بکاپ‌ها طبق جدول بالا فرستاده می‌شوند (پیش‌فرض) |
| ⬜ خاموش | تا وقتی دوباره تیک نزنید هیچ بکاپی فرستاده نمی‌شود |
| 📤 ارسال بکاپ همین حالا | چند ثانیه بعد یک بکاپ با دلیل «درخواست از پنل ربات» می‌رسد |

همان صفحه زمان و نتیجه‌ی آخرین بکاپ را نشان می‌دهد. اگر نوشت «سرور هنوز به ربات گزارش وصل نشده»، گام ۲ و ۳ همین صفحه را انجام دهید؛ تیکِ ربات به‌تنهایی بدون این دو گام چیزی نمی‌فرستد.
"""
    return f"""# بکاپ خودکار به ربات گزارش و بکاپ ({REPORT_BOT})

این ربات (`{s}`، مخزن `{d['repo']}`) از تنظیمات، کاربران و داده‌های امکاناتش یک بکاپ **جدا** می‌سازد و با نام همین ربات، نام سرور، تاریخ شمسی و ساعت به ربات تلگرامیِ «ربات هوشمند گزارش و بکاپ» ({REPORT_BOT}) می‌فرستد. همه‌ی ربات‌های این مالک همین روش را دارند؛ روی هر سرور فقط **یک بار** ربات گزارش تنظیم می‌شود و هر ربات با یک دستور به آن وصل می‌شود.

این صفحه از فایل `deploy/backup.json` ساخته شده است (`backup.py page`)؛ آن را دستی ویرایش نکنید.

## چه وقت بکاپ فرستاده می‌شود

| زمان | توضیح |
|---|---|
| نصب و فعال‌سازی | همان لحظه‌ی گام ۳ (دلیل: «نصب و فعال‌سازی روی سرور») |
| به‌روزرسانی کد | بعد از هر `git pull` یا استقرار خودکار، در اولین بررسی بعدی |
| تغییر تنظیمات، کاربران یا داده | هر {fa(cfg.minutes)} دقیقه بررسی می‌شود؛ فقط اگر چیزی عوض شده باشد ارسال می‌شود |
| دوره‌ای | اگر چیزی عوض نشده باشد، هر {fa(int(cfg.max_age))} ساعت یک بار |
| دستی | هر وقت بخواهید (بخش «بکاپ دستی») |

## چه چیزهایی در بکاپ هست

| مسیر | محتوا |
|---|---|
{rows}

{secret_line}

همیشه کنار گذاشته می‌شود: `.git`، `venv`، `node_modules`، `__pycache__`{(", " + excluded) if excluded else ""}.

هر فایل بکاپ یک `manifest.json` دارد: نام ربات، سرور، زمان، commitِ کد، فهرست فایل‌ها با حجم و هش، و هر چیزی که پیدا نشد.

## قانون‌های طلایی

۱. **هر بلوک کد یک دستور است.** هر بلوک را جدا کپی و اجرا کنید و خروجی را با «نتیجه‌ی درست» زیرش مقایسه کنید.

۲. **توکن ربات گزارش را هیچ‌جا جز دستور گام ۲ وارد نکنید**؛ نه در چت، نه در GitHub، نه در `.env` پروژه. فقط در `/etc/ai-gozaresh/report-bot.env` روی سرور (فقط root می‌خواند) ذخیره می‌شود.

۳. فایل‌های بکاپ اطلاعات کاربران را دارند؛ چتِ مقصد را فقط خودتان (یا گروه خصوصیِ مدیران) داشته باشید.

## راه ساده — یک دستور برای همه‌ی ربات‌های این سرور

اگر این دستور را یک بار روی سرور زده باشید، **هیچ گامی از این صفحه لازم نیست**: هر ۱۰ دقیقه ربات‌های سرور (پوشه‌هایی که `deploy/backup.json` دارند، در `/root`، `/opt`، `/srv`، `/home` و `/var/www`) پیدا می‌شوند، هر ربات تازه همان لحظه اولین بکاپش را می‌فرستد، و فهرست ربات‌های پیداشده در تلگرام می‌آید. پیش از آن در تلگرام {REPORT_BOT} را باز کنید و **Start** را بزنید.

{block(f"cd {d['project_dir']}", "هیچ چیزی چاپ نمی‌شود.")}
{block(f"{py} auto", "روی سروری که ربات گزارش (ai-gozaresh) نصب است چیزی نمی‌پرسد. روی سرورهای دیگر یک بار توکن و شناسه‌ی چت را می‌پرسد (مثل گام ۲). در پایان `OK: backup-autodiscover.timer active (new bots are found every 10 min)` چاپ می‌شود و در تلگرام پیام «🔎 ربات‌های سرور ...» با فهرست ربات‌ها می‌آید.")}
اگر این راه را زدید، از اینجا فقط بخش‌های «بکاپ دستی»، «بازیابی» و «جدول خطاها» به کارتان می‌آید. گام‌های زیر روش دستی برای همین یک ربات است.

## گام ۱ — رفتن به پوشه‌ی پروژه

{block(f"cd {d['project_dir']}", "هیچ چیزی چاپ نمی‌شود. اگر `No such file or directory` آمد، پروژه را در پوشه‌ی دیگری نصب کرده‌اید؛ همان پوشه را به‌جای این مسیر بگذارید.")}
{block(f"ls {SKILL_REL}", f"یک خط: `{SKILL_REL}`. اگر `No such file` آمد، اول کد را به‌روز کنید ({link('update', 'صفحه‌ی به‌روزرسانی')}).")}
## گام ۲ — اتصال سرور به ربات گزارش (یک بار برای هر سرور)

اگر قبلاً برای ربات دیگری روی **همین سرور** این گام را زده‌اید، دستور زیر فقط می‌گوید `OK: already set up` و می‌توانید سراغ گام ۳ بروید.

پیش از دستور: در تلگرام {REPORT_BOT} را باز کنید و **Start** را بزنید (ربات تا وقتی شما Start نزده‌اید نمی‌تواند به شما پیام بدهد). توکن این ربات را از [@BotFather](https://t.me/BotFather) بگیرید: `/mybots` ← `ai_gozaresh_bot` ← **API Token**.

{block(f"{py} setup", "اول توکن را می‌پرسد (هنگام چسباندن چیزی دیده نمی‌شود؛ Enter بزنید)، بعد شناسه‌ی چت را می‌پرسد: شناسه‌ی عددی خودتان را تایپ کنید (در تلگرام به @userinfobot پیام `/start` بدهید؛ عدد جلوی `Id`). Enter خالی (تشخیص خودکار) فقط وقتی کار می‌کند که ربات گزارش (سرویس ai-gozaresh) روی همین سرور روشن نباشد. در پایان یک خط `OK: saved /etc/ai-gozaresh/report-bot.env (bot @ai_gozaresh_bot, chat ...)` چاپ می‌شود و در تلگرام پیام «✅ سرور ... وصل شد» می‌آید. برای فرستادن به یک گروه یا کانال، ربات را عضو و ادمین آن کنید و به‌جای Enter شناسه‌ی عددیِ آن (با `-100` شروع می‌شود) را بنویسید.")}
## گام ۳ — فعال کردن بکاپ خودکار همین ربات

{block(f"{py} install deploy/backup.json", f"دو خط: `sent {s}_..._install.tar.gz (...)` و `OK: {u}.timer active (every {cfg.minutes} min when something changed)`. همزمان فایل بکاپ با کپشنِ «🗄 بکاپ «{d['name_fa']}»» در تلگرام می‌رسد.")}
## گام ۴ — بررسی

{block(f"systemctl list-timers {u}.timer --no-pager", f"یک ردیف با نام `{u}.timer` و زمان اجرای بعدی (ستون `NEXT`). اگر `0 timers listed` آمد، گام ۳ را دوباره بزنید.")}
{block(f"{py} status deploy/backup.json", "یک خط: `last backup <زمان> reason install file ... (...)`.")}
{panel}## بکاپ دستی

{block(f"{py} send deploy/backup.json --force --reason manual", f"یک خط `sent {s}_..._manual.tar.gz (...)` و فایل در تلگرام می‌رسد.")}
برای دیدنِ محتوای بکاپ بدون فرستادن:

{block(f"{py} dry-run deploy/backup.json", "فهرست فایل‌ها، متن کپشن و در پایان یک خط `dry-run OK: ... nothing sent`.")}
## بازیابی از یک بکاپ

فایل را از تلگرام دانلود کنید و با `scp` یا برنامه‌ی WinSCP در پوشه‌ی پروژه روی سرور بگذارید. اگر فایل چند تکه (`.part01`، `.part02`، ...) است، دستورِ کپشن (`cat ...`) را اول بزنید. اگر فایل با `.enc` تمام می‌شود، اول رمزگشایی کنید (بخش رمزگذاری). سپس:

{block("tar -xzf <نام-فایل>.tar.gz", f"هیچ چیزی چاپ نمی‌شود و پوشه‌ای به نام `{s}_<تاریخ>` ساخته می‌شود.")}
{block(f"cd {s}_<تاریخ>", "هیچ چیزی چاپ نمی‌شود.")}
ربات را متوقف کنید ({link('restart', 'صفحه‌ی راه‌اندازی مجدد و توقف')})، فایل‌های داخل پوشه‌ی `files/` را به همان مسیر در پوشه‌ی پروژه برگردانید (`files/data/x.db` ← `{d['project_dir']}/data/x.db`) و ربات را دوباره روشن کنید. فایل `.env` بکاپ را روی `.env` سرور کپی **نکنید** (رمزهایش `***` است){'؛ فقط مقدارهای غیرمحرمانه را از آن بردارید' if cfg.mask else ''}.
{pg_restore}{manual}
## رمزگذاری فایل بکاپ (اختیاری، توصیه‌شده)

اگر یک خط `REPORT_BACKUP_PASSPHRASE=<یک-رمز-طولانی>` به `/etc/ai-gozaresh/report-bot.env` اضافه کنید، همه‌ی بکاپ‌های این سرور با AES-256 (`openssl`) رمزگذاری و با پسوند `.enc` فرستاده می‌شوند. رمز را جای دیگری (نه تلگرام) نگه دارید؛ بدون آن بکاپ قابل باز شدن نیست.

{block("sudo nano /etc/ai-gozaresh/report-bot.env", "ویرایشگر باز می‌شود؛ خط را در انتها اضافه کنید، `Ctrl+O`، Enter و `Ctrl+X` بزنید.")}
رمزگشایی یک فایل:

{block("openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in <نام-فایل>.tar.gz.enc -out <نام-فایل>.tar.gz", "رمز را می‌پرسد؛ بعد از آن هیچ چیزی چاپ نمی‌شود و فایل `.tar.gz` ساخته می‌شود.")}
## خاموش کردن بکاپ خودکار این ربات

{block(f"{py} remove deploy/backup.json", f"یک خط `OK: {u} removed; local copies stay in /var/lib/ai-gozaresh/{s}`.")}
## جدول خطاها

| پیام یا علامت | علت | راه‌حل |
|---|---|---|
| `report bot is not set up on this server` | گام ۲ روی این سرور انجام نشده | گام ۲ |
| `Telegram getMe failed: 401` | توکن اشتباه یا باطل شده | `{py} setup --reset` با توکن درست از BotFather |
| `chat not found` یا `bot was blocked by the user` | {REPORT_BOT} را Start نزده‌اید یا بلاکش کرده‌اید، یا شناسه‌ی چت اشتباه است | ربات را Start کنید و `setup --reset` |
| `network error reaching https://api.telegram.org` | سرور به تلگرام دسترسی ندارد | اگر سرور پروکسی دارد، `HTTPS_PROXY=...` یا آدرس Bot API دیگری را با خط `REPORT_TELEGRAM_API=https://...` در `/etc/ai-gozaresh/report-bot.env` بگذارید |
| `backup not sent ... kept locally` | ارسال نشد | فایل در `/var/lib/ai-gozaresh/{s}/` مانده؛ بررسیِ بعدی دوباره می‌فرستد |
| `pg_dump failed` | پایگاه داده در دسترس نیست | ربات و پایگاه داده را روشن کنید ({link('restart', 'صفحه‌ی راه‌اندازی مجدد')}) |
| `ℹ️ پیدا نشد` در کپشن | آن فایل هنوز ساخته نشده (ربات هنوز اجرا نشده) | ربات را یک بار اجرا کنید؛ بکاپ بعدی آن را دارد |
| `run it with sudo` | دستور بدون `sudo` زده شده | همان دستور با `sudo` |
| در پیام «🔎 ربات‌های سرور» جلوی یک پوشه «deploy/backup.json ندارد» | مخزن آن ربات هنوز تنظیم بکاپ ندارد | از Claude در مخزن همان ربات بخواهید `deploy/backup.json` را بسازد؛ بعد از `git pull` در ده دقیقه‌ی بعد خودکار وصل می‌شود |
| بعد از `remove` ربات دوباره وصل نمی‌شود | `remove` آن ربات را از پیدا کردن خودکار هم کنار می‌گذارد | گام ۳ (`install`) را بزنید |
| `0 timers listed` | تایمر فعال نیست | گام ۳ |
| `Another program may be reading this bot` هنگام setup | سرویس ai-gozaresh روی همین سرور پیام‌های همان ربات را می‌خواند؛ تشخیص خودکار شناسه کار نمی‌کند | setup را دوباره بزنید و به‌جای Enter شناسه‌ی عددی را تایپ کنید (از @userinfobot) |
| `unknown url type` هنگام setup | `backup.py` قدیمی (پیش از 1.0.1) | کد را به‌روز کنید (`git pull`) و setup را دوباره بزنید؛ اگر توکن در خروجی چاپ شد، در @BotFather با `/revoke` عوضش کنید |
| `WARNING: ... UNIQUE constraint failed` و پایگاه داده در بکاپ نیست | `backup.py` قدیمی (پیش از 1.0.1) ستون‌هایی مثل `badge_key` را رمز حساب می‌کرد | کد را به‌روز کنید (`git pull`) و «بکاپ دستی» را بزنید |
| فایل بزرگ‌تر از ۴۵ مگابایت | محدودیت تلگرام برای ربات‌ها | خودکار چند تکه می‌شود؛ پوشه‌های حجیم را در `exclude` فایل `deploy/backup.json` بگذارید |
"""


def cmd_page(cfg: Cfg) -> int:
    out = cfg.root / cfg.d["help_page"]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(render_page(cfg), encoding="utf-8")
    print(f"wrote {cfg.d['help_page']}")
    return 0


def cmd_check(cfg: Cfg) -> int:
    errors = []
    page = cfg.root / cfg.d["help_page"]
    if not page.exists():
        errors.append(f"{cfg.d['help_page']} missing: run backup.py page")
    elif page.read_text(encoding="utf-8") != render_page(cfg):
        errors.append(f"{cfg.d['help_page']} differs from the generated page: run backup.py page (never hand-edit)")
    else:
        lines = page.read_text(encoding="utf-8").splitlines()
        i = 0
        while i < len(lines):
            if lines[i].startswith("```bash"):
                body = []
                i += 1
                while lines[i] != "```":
                    body.append(lines[i])
                    i += 1
                if len(body) != 1 or re.search(r"&&|\|\||;", body[0]):
                    errors.append(f"line {i}: one command per block")
                if not (i + 1 < len(lines) and lines[i + 1].startswith("نتیجه‌ی درست:")):
                    errors.append(f"line {i}: 'نتیجه‌ی درست:' must follow the block")
            i += 1
    for item in cfg.d.get("include", []):
        p = item.get("path", "")
        if not p or ".." in Path(p).parts:
            errors.append(f"include path not allowed: {p!r}")
    help_dir = page.parent
    index = next(iter(sorted(help_dir.glob("00-*.md"))), None) or (help_dir / "README.md")
    if index.exists() and page.name not in index.read_text(encoding="utf-8"):
        errors.append(f"{index.name} does not list {page.name} (help index)")
    for e in errors:
        print(f"FAIL: {e}")
    print("OK" if not errors else f"{len(errors)} problem(s)")
    return 1 if errors else 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("command", choices=["auto", "discover", "setup", "install", "send", "dry-run", "status", "remove",
                                        "page", "check"])
    ap.add_argument("config", nargs="?", help="deploy/backup.json of the project")
    ap.add_argument("--reason", choices=sorted(REASONS))
    ap.add_argument("--force", action="store_true", help="send even if nothing changed")
    ap.add_argument("--reset", action="store_true", help="setup: replace the saved token/chat id")
    a = ap.parse_args(argv)
    if a.command == "setup":
        return cmd_setup(a.reset)
    if a.command == "auto":
        return cmd_auto(a.reset)
    if a.command == "discover":
        return cmd_discover()
    if not a.config:
        die(f"{a.command} needs the project's config: deploy/backup.json")
    cfg = Cfg(a.config)
    return {"install": lambda: cmd_install(cfg), "send": lambda: cmd_send(cfg, a.reason, a.force),
            "dry-run": lambda: cmd_dry_run(cfg), "status": lambda: cmd_status(cfg),
            "remove": lambda: cmd_remove(cfg), "page": lambda: cmd_page(cfg),
            "check": lambda: cmd_check(cfg)}[a.command]()


if __name__ == "__main__":
    sys.exit(main())
