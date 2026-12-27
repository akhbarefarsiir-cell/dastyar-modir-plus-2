#!/usr/bin/env python3
"""Self-test for backup.py against a fake Telegram Bot API (no network, no root).

    python selftest.py      # prints OK or the failed check; validate.py runs it too
"""
from __future__ import annotations

import datetime as dt
import http.server
import importlib.util
import io
import json
import os
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import threading
import urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent
SECRETS = ["123456:SECRET-BOT-TOKEN-abcdefghijklmnopqrstuvwxyz", "pg-pass-xyz", "json-token-xyz", "py-token-xyz",
           "db-col-token-xyz", "kv-token-xyz", "session-bytes-xyz",
           "kv-json-key-xyz", "uniq-token-a-xyz", "uniq-token-b-xyz"]
RECEIVED: list = []


class FakeTelegram(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        method = self.path.rsplit("/", 1)[-1]
        RECEIVED.append((method, self.headers.get("Content-Type", ""), body))
        out = json.dumps({"ok": True, "result": {"message_id": len(RECEIVED), "username": "ai_gozaresh_bot"}})
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(out.encode())

    def log_message(self, *a):
        pass


def check(cond, msg):
    if not cond:
        print(f"FAIL: {msg}")
        sys.exit(1)


def document(body: bytes, boundary: str) -> tuple[bytes, str]:
    parts = body.split(b"--" + boundary.encode())
    data, cap = b"", ""
    for p in parts:
        head, _, rest = p.partition(b"\r\n\r\n")
        if b'name="document"' in head:
            data = rest[:-2]
        elif b'name="caption"' in head:
            cap = rest[:-2].decode()
    return data, cap


def make_project(root: Path):
    (root / "deploy").mkdir(parents=True)
    (root / "data").mkdir()
    (root / "venv").mkdir()
    (root / "venv" / "big.bin").write_bytes(b"x" * 1000)
    (root / ".env").write_text(f"BOT_TOKEN={SECRETS[0]}\nDATABASE_URL=postgresql://u:{SECRETS[1]}@db/x\n"
                               "API_PORT=8080\nSUPERADMIN_IDS=1,2\n", encoding="utf-8")
    (root / "data" / "settings.json").write_text(json.dumps({"channels": [{"id": 5, "bot_token": SECRETS[2]}],
                                                             "lang": "fa"}), encoding="utf-8")
    (root / "config.py").write_text(f'bot_token = "{SECRETS[3]}"\nINTERVAL = 12\nNAME = os.getenv("X")\n',
                                    encoding="utf-8")
    (root / "data" / "user.session").write_text(SECRETS[6], encoding="utf-8")
    con = sqlite3.connect(str(root / "data" / "bot.db"))
    con.execute("CREATE TABLE users (id INTEGER, name TEXT, api_token TEXT)")
    con.execute("CREATE TABLE settings (key TEXT, value TEXT)")
    con.executemany("INSERT INTO users VALUES (?,?,?)", [(1, "ali", SECRETS[4]), (2, "sara", None)])
    con.executemany("INSERT INTO settings VALUES (?,?)", [("bot_token", SECRETS[5]), ("welcome", "سلام"),
                                                         ("cfg:providers", json.dumps([{"name": "a", "key": SECRETS[7]}]))])
    # PK/UNIQUE columns: badge_key is an identifier (kept), a UNIQUE token is masked without breaking the index
    con.execute("CREATE TABLE user_badges (user_id INTEGER, badge_key TEXT, PRIMARY KEY (user_id, badge_key))")
    con.executemany("INSERT INTO user_badges VALUES (?,?)", [(1, "badge-first"), (1, "badge-pro")])
    con.execute("CREATE TABLE bots (id INTEGER PRIMARY KEY, bot_token TEXT UNIQUE)")
    con.executemany("INSERT INTO bots VALUES (?,?)", [(1, SECRETS[8]), (2, SECRETS[9])])
    con.commit()
    con.close()
    (root / "help").mkdir()
    (root / "help" / "00-فهرست.md").write_text("| 30-بکاپ-خودکار-به-ربات-گزارش.md |\n", encoding="utf-8")
    cfg = {"slug": "demo-bot", "name_fa": "ربات نمونه", "repo": "owner/demo", "project_dir": "/opt/demo",
           "help_page": "help/30-بکاپ-خودکار-به-ربات-گزارش.md",
           "include": [{"path": "data/", "what": "داده"}, {"path": ".env", "what": "تنظیمات"},
                       {"path": "config.py", "what": "تنظیمات"}, {"path": "venv/big.bin"},
                       {"path": "data/missing.db"}],
           "stats": [{"label": "کاربران", "db": "data/bot.db", "sql": "SELECT COUNT(*) FROM users"}],
           "panel": ["/nonexistent-volume/report-backup.json", "data/report-backup.json"],
           "panel_ui": "پنل مدیریت ← 🗄 بکاپ"}
    (root / "deploy" / "backup.json").write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")


def main():
    spec = importlib.util.spec_from_file_location("backup", HERE / "backup.py")
    bk = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bk)
    check(bk.jalali(dt.date(2026, 10, 7)) == "1405/07/15", "jalali 2026-10-07")
    check(bk.jalali(dt.date(2025, 3, 21)) == "1404/01/01", "jalali 2025-03-21")
    check(bk.jalali(dt.date(2024, 3, 20)) == "1403/01/01", "jalali 2024-03-20")

    with tempfile.TemporaryDirectory() as tmp:
        src, dst = Path(tmp) / "a.sql", Path(tmp) / "b.sql"
        src.write_bytes(b"-- x\nCOPY public.bots (id, name, bot_token_ref, two_factor_secret) FROM stdin;\n"
                        b"1\tali\tpg-tok-xyz\t\\N\n2\tsara\t\tpg-2fa-xyz\n\\.\n"
                        b"COPY public.users (id, name) FROM stdin;\n1\tbot_token\n\\.\n")
        check(bk.mask_pg_dump(src, dst) == 2, "pg_dump masked count")
        out = dst.read_bytes()
        check(b"pg-tok-xyz" not in out and b"pg-2fa-xyz" not in out and b"1\tali\t***\t\\N\n" in out
              and b"1\tbot_token\n" in out, f"pg_dump masking: {out!r}")

    # setup passes REPORT_TELEGRAM_API="" when none is configured: must fall back to api.telegram.org
    urls, real_urlopen = [], bk.urllib.request.urlopen

    class _Ok(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    bk.urllib.request.urlopen = lambda req, timeout=None: urls.append(req.full_url) or _Ok(b'{"ok": true, "result": {}}')
    try:
        bk.tg({"REPORT_BOT_TOKEN": "1:" + "a" * 35, "REPORT_TELEGRAM_API": ""}, "getMe", {})
        try:
            bk.tg({"REPORT_BOT_TOKEN": "1:" + "a" * 35, "REPORT_TELEGRAM_API": "api.example"}, "getMe", {})
            bad = None
        except bk.TgError as e:
            bad = str(e)
    finally:
        bk.urllib.request.urlopen = real_urlopen
    check(urls and urls[0].startswith("https://api.telegram.org/bot1:"), f"empty REPORT_TELEGRAM_API: {urls}")
    check(bad is not None and "a" * 35 not in bad and len(urls) == 1, f"bad REPORT_TELEGRAM_API: {bad}")

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeTelegram)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        root = tmp / "proj"
        make_project(root)
        env = dict(os.environ, HOME=str(tmp / "home"), REPORT_BOT_TOKEN="1:" + "a" * 35, REPORT_CHAT_ID="42",
                   REPORT_TELEGRAM_API=f"http://127.0.0.1:{srv.server_port}", REPORT_CRED_FILE=str(tmp / "none"), REPORT_STATE_DIR=str(tmp / "state"))
        env.pop("HTTP_PROXY", None), env.pop("HTTPS_PROXY", None), env.pop("http_proxy", None)
        env.pop("https_proxy", None)

        def run(*args):
            return subprocess.run([sys.executable, str(HERE / "backup.py"), *args], cwd=root, env=env,
                                  capture_output=True, text=True)

        r = run("send", "deploy/backup.json")
        check(r.returncode == 0 and r.stdout.startswith("sent demo-bot_"), f"first send: {r.stdout}{r.stderr}")
        check("_first.tar.gz" in r.stdout, "first send reason")
        method, ctype, body = RECEIVED[-1]
        check(method == "sendDocument", "sendDocument used")
        data, cap = document(body, ctype.split("boundary=")[1])
        check("ربات نمونه" in cap and "۱۴۰۵" not in "" and "کاربران: ۲" in cap, f"caption: {cap}")
        check("پیدا نشد: data/missing.db" in cap, "missing file reported")
        raw = b""
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            names = tar.getnames()
            for m in tar.getmembers():
                if m.isfile():
                    raw += tar.extractfile(m).read()
            man = json.loads(tar.extractfile([n for n in names if n.endswith("manifest.json")][0]).read())
        for s in SECRETS:
            check(s.encode() not in raw, f"secret leaked into backup: {s}")
        check(not any(n.endswith(".session") for n in names), "session file excluded")
        check(not any("/venv/" in n for n in names), "venv excluded")
        check(any(n.endswith("files/data/bot.db") for n in names), "sqlite db included")
        check(man["masked_values"] >= 8, f"masked count {man['masked_values']}")
        check(not man["errors"] and b"badge-first" in raw and b"badge-pro" in raw, f"PK/UNIQUE columns: {man['errors']}")
        check("سلام".encode() in raw and b"API_PORT=8080" in raw and b"postgresql://u:***@db/x" in raw,
              "non-secret values kept")

        vol = tmp / "volumes" / "proj_data" / "_data"
        vol.mkdir(parents=True)
        (vol / "extra.json").write_text('{"api_key": "vol-secret-xyz"}', encoding="utf-8")
        cfgp = root / "deploy" / "backup.json"
        cfg = json.loads(cfgp.read_text(encoding="utf-8"))
        cfg["include"].append({"path": str(tmp / "volumes" / "*_data" / "_data"), "as": "data/", "optional": True})
        cfg["include"].append({"path": str(tmp / "nowhere" / "*"), "optional": True})
        cfgp.write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")
        r = run("send", "deploy/backup.json")
        data, cap = document(RECEIVED[-1][2], RECEIVED[-1][1].split("boundary=")[1])
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            names = tar.getnames()
            raw = b"".join(tar.extractfile(m).read() for m in tar.getmembers() if m.isfile())
        check(any(n.endswith("files/data/extra.json") for n in names), f"'as' maps a volume to data/: {names}")
        check(b"vol-secret-xyz" not in raw and "nowhere" not in cap, "volume masked, optional not reported")

        r = run("send", "deploy/backup.json")
        check(r.stdout.startswith("nothing to send"), f"unchanged must not send: {r.stdout}{r.stderr}")
        con = sqlite3.connect(str(root / "data" / "bot.db"))
        con.execute("INSERT INTO users VALUES (3, 'reza', NULL)")
        con.commit()
        con.close()
        r = run("send", "deploy/backup.json")
        check(r.returncode == 0 and "_change.tar.gz" in r.stdout, f"changed data must send: {r.stdout}{r.stderr}")
        r = run("send", "deploy/backup.json", "--force", "--reason", "manual")
        check("_manual.tar.gz" in r.stdout, "forced manual send")
        r = run("status", "deploy/backup.json")
        check(r.stdout.startswith("last backup") and "manual" in r.stdout, f"status: {r.stdout}")
        r = run("dry-run", "deploy/backup.json")
        check(r.returncode == 0 and "dry-run OK" in r.stdout and "(masked" in r.stdout, f"dry-run: {r.stdout}")

        # optional ingest server: archive goes to REPORT_INGEST_URL, not straight to Telegram
        base_env = dict(env)
        env.update(REPORT_INGEST_URL=f"http://127.0.0.1:{srv.server_port}", REPORT_INGEST_TOKEN="t" * 32)
        before = len(RECEIVED)
        r = run("send", "deploy/backup.json", "--force", "--reason", "update")
        check(r.returncode == 0 and [m for m, _, _ in RECEIVED[before:]] == ["backups"], f"ingest used: {r.stdout}{r.stderr}")
        # ingest server down -> falls back to Telegram directly (token + chat are configured)
        env["REPORT_INGEST_URL"] = "http://127.0.0.1:9"
        before = len(RECEIVED)
        r = run("send", "deploy/backup.json", "--force", "--reason", "change")
        check(r.returncode == 0 and RECEIVED[-1][0] == "sendDocument" and len(RECEIVED) == before + 1
              and "sending straight to Telegram" in r.stderr, f"ingest fallback: {r.stdout}{r.stderr}")
        env.clear(); env.update(base_env)

        check(run("check", "deploy/backup.json").returncode == 1, "check must fail before page exists")
        r = run("page", "deploy/backup.json")
        r = run("check", "deploy/backup.json")
        check(r.returncode == 0 and r.stdout.strip() == "OK", f"check after page: {r.stdout}")

        # bot panel switch: status next to the switch, off skips, send_now sends once
        status = root / "data" / "report-backup.status.json"
        check(status.is_file() and json.loads(status.read_text(encoding="utf-8")).get("last_sent_at"),
              "status file written after send")
        r = run("send", "deploy/backup.json")
        check(r.stdout.startswith("nothing to send"), f"status file must not count as a change: {r.stdout}{r.stderr}")
        switch = root / "data" / "report-backup.json"
        switch.write_text(json.dumps({"enabled": False}), encoding="utf-8")
        (root / "data" / "settings.json").write_text('{"lang": "en"}', encoding="utf-8")
        before = len(RECEIVED)
        r = run("send", "deploy/backup.json")
        check(r.returncode == 0 and r.stdout.startswith("skipped") and len(RECEIVED) == before,
              f"panel off must skip: {r.stdout}{r.stderr}")
        check(json.loads(status.read_text(encoding="utf-8"))["enabled"] is False, "status shows off")
        switch.write_text(json.dumps({"enabled": False, "send_now": "1"}), encoding="utf-8")
        r = run("send", "deploy/backup.json")
        check(r.returncode == 0 and "_panel.tar.gz" in r.stdout and len(RECEIVED) == before + 1,
              f"send_now must send once: {r.stdout}{r.stderr}")
        r = run("send", "deploy/backup.json")
        check(r.stdout.startswith("skipped"), f"same send_now must not resend: {r.stdout}{r.stderr}")
        switch.write_text(json.dumps({"enabled": True, "send_now": "1"}), encoding="utf-8")
        r = run("send", "deploy/backup.json")
        check(r.returncode == 0 and r.stdout.startswith("nothing to send"),
              f"panel back on, already sent by send_now: {r.stdout}{r.stderr}")
        page_text = (root / "help" / "30-بکاپ-خودکار-به-ربات-گزارش.md").read_text(encoding="utf-8")
        check("تیک بکاپ" in page_text and "پنل مدیریت ← 🗄 بکاپ" in page_text, "page has the panel section")
        unit = bk.path_unit(bk.Cfg(str(root / "deploy" / "backup.json")))
        check(f"PathModified={root}/data/report-backup.json" in unit and "Unit=backup-demo-bot.service" in unit,
              f"path unit: {unit}")

        bk.PART_LIMIT = 300  # split into parts
        sent_before = len(RECEIVED)
        os.environ.update({k: env[k] for k in ("REPORT_BOT_TOKEN", "REPORT_CHAT_ID", "REPORT_TELEGRAM_API",
                                                "REPORT_CRED_FILE", "REPORT_STATE_DIR")})
        for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
            os.environ.pop(k, None)
        bk.CRED_FILE = Path(env["REPORT_CRED_FILE"])
        rc = bk.cmd_send(bk.Cfg(str(root / "deploy" / "backup.json")), "manual", True)
        parts = RECEIVED[sent_before:]
        check(rc == 0 and len(parts) > 1, f"large archive must be split ({len(parts)} parts)")
        check(b'filename="demo-bot_' in parts[1][2] and b".part02" in parts[1][2], "part names")
        bk.PART_LIMIT = 45 * 1024 * 1024

        # setup on the ai-gozaresh server reads its own env file (no questions)
        bk.SERVER_ENV = tmp / "server.env"
        bk.SERVER_ENV.write_text("GOZARESH_BOT_TOKEN=9:" + "b" * 35 + "\nGOZARESH_OWNER_IDS=7, 5\n"
                                 "GOZARESH_INGEST_TOKEN=" + "i" * 30 + "\nGOZARESH_PORT=9000\n", encoding="utf-8")
        local = bk.from_server_env()
        check(local.get("REPORT_CHAT_ID") == "5" and local.get("REPORT_BOT_TOKEN", "").startswith("9:")
              and local.get("REPORT_INGEST_URL") == "http://127.0.0.1:9000", f"server.env settings: {local}")

        # automatic discovery: every bot under the scan roots is installed once; removed bots stay out
        systemctl_calls = []
        bk.need_root = lambda: None
        bk.systemctl = lambda *a: systemctl_calls.append(a)
        bk.SYSTEMD_DIR = tmp / "systemd"
        bk.SYSTEMD_DIR.mkdir()
        bk.SHARED_TOOL = tmp / "shared" / "backup.py"
        bk.SCAN_ROOTS = f"{tmp / 'srv'}:{tmp / 'nowhere'}"
        bot2 = tmp / "srv" / "bot2"
        make_project(bot2)
        c2 = json.loads((bot2 / "deploy" / "backup.json").read_text(encoding="utf-8"))
        c2.update(slug="bot-two", name_fa="ربات دوم")
        (bot2 / "deploy" / "backup.json").write_text(json.dumps(c2, ensure_ascii=False), encoding="utf-8")
        nobak = tmp / "srv" / "nobak" / bk.SKILL_REL
        nobak.parent.mkdir(parents=True)
        nobak.write_text('VERSION = "0.1.0"\n', encoding="utf-8")
        deep = tmp / "srv" / "a" / "b" / "c" / "d" / "deploy"
        deep.mkdir(parents=True)
        (deep / "backup.json").write_text("{}", encoding="utf-8")
        os.chmod(bot2 / "deploy" / "backup.json", 0o664)
        check(not bk.root_only(bot2 / "deploy" / "backup.json"), "group-writable config must not run as root")
        os.chmod(bot2 / "deploy" / "backup.json", 0o644)
        configs, without = bk.find_projects()
        check(configs == [(bot2 / "deploy" / "backup.json").resolve()] and without == [tmp / "srv" / "nobak"],
              f"find_projects: {configs} {without}")
        before = len(RECEIVED)
        check(bk.cmd_discover() == 0, "discover")
        new = RECEIVED[before:]
        unit = (bk.SYSTEMD_DIR / "backup-bot-two.service").read_text(encoding="utf-8")
        check([m for m, _, _ in new] == ["sendDocument", "sendMessage"], f"discover sends: {[m for m, _, _ in new]}")
        report = urllib.parse.unquote_plus(new[1][2].decode())
        check("ربات دوم" in report and "nobak" in report and "deploy/backup.json ندارد" in report, f"report: {report}")
        check(bk.SHARED_TOOL.is_file() and f"{bk.SHARED_TOOL} send {bot2.resolve()}/deploy/backup.json" in unit
              and ("enable", "--now", "backup-bot-two.timer") in systemctl_calls, f"units: {unit}")
        before = len(RECEIVED)
        bk.cmd_discover()
        check(len(RECEIVED) == before, "second discover must send nothing (already installed, already reported)")
        cfg2 = bk.Cfg(str(bot2 / "deploy" / "backup.json"))
        bk.cmd_remove(cfg2)
        bk.cmd_discover()
        check(not (bk.SYSTEMD_DIR / "backup-bot-two.service").exists() and len(RECEIVED) == before,
              "removed bot must not be reinstalled")
        bk.cmd_install(cfg2)
        check("bot-two" not in bk.auto_state()["skip"], "install brings a removed bot back")
        before = len(RECEIVED)
        check(bk.cmd_auto(False) == 0, "auto")
        auto_unit = (bk.SYSTEMD_DIR / "backup-autodiscover.service").read_text(encoding="utf-8")
        check(f"{bk.SHARED_TOOL} discover" in auto_unit and (bk.SYSTEMD_DIR / "backup-autodiscover.timer").is_file()
              and ("start", "backup-autodiscover.timer") in systemctl_calls, f"auto units: {auto_unit}")
        check([m for m, _, _ in RECEIVED[before:]] == ["sendMessage"]
              and "از قبل فعال" in urllib.parse.unquote_plus(RECEIVED[-1][2].decode()), "auto announces the full list")
    srv.shutdown()
    print("OK: report-backup selftest passed")


if __name__ == "__main__":
    main()
