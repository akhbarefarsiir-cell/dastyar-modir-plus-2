#!/usr/bin/env python3
"""Check a project's auto-deploy (CI/CD) help page and workflow against the standard.

    python check.py deploy/cicd.json        # run from the project root; exit 1 on any problem

Enforces the user's rules: only this project's own names/paths/URLs, one command per code block,
and the expected result written directly after every block. Also checks the workflow deploy job
and runs `bash -n` on every script the page creates.
"""
from __future__ import annotations

import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

PERSIAN = re.compile(r"[؀-ۿ]")
PLACEHOLDERS = ["<یوزرنیم>", "<نام‌مخزن>", "<نام مخزن>", "youruser", "your-server-ip", "IP_سرور",
                "cd /path/to", "{slug}", "{dir}", "{owner}", "{repo}"]
HEADINGS = ["## مسیر کامل در یک نگاه", "## قانون‌های طلایی", "## نام‌های مخصوص همین پروژه", "## پیش‌نیازها",
            "## کدام روش؟", "## گام ۱", "## گام ۲", "## گام ۳", "## گام ۴", "## گام ۵", "## روش ۱", "## روش ۲",
            "## تأیید نهایی", "## خاموش کردن موقت و برگشت به نسخه‌ی قبل",
            "## اضافه کردن پروژه‌ی دیگری به همین سرور", "## جدول خطاها"]


def blocks(text: str):
    """Yield (start_line, lang, lines, line_after) for every fenced code block."""
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        m = re.match(r"^```(\w*)\s*$", lines[i])
        if not m:
            i += 1
            continue
        start, lang, body = i + 1, m.group(1), []
        i += 1
        while i < len(lines) and lines[i].strip() != "```":
            body.append(lines[i])
            i += 1
        after = ""
        j = i + 1
        while j < len(lines) and not lines[j].strip():
            j += 1
        if j < len(lines):
            after = lines[j]
        yield start, lang, body, after
        i += 1


def command_lines(body: list[str]) -> tuple[list[str], list[str]]:
    """Split a bash block into command lines and heredoc bodies."""
    cmds, docs, i = [], [], 0
    while i < len(body):
        line = body[i]
        cmds.append(line)
        m = re.search(r"<<-?\s*'?\"?(\w+)'?\"?", line)
        if m:
            end = m.group(1)
            doc = []
            i += 1
            while i < len(body) and body[i].strip() != end:
                doc.append(body[i])
                i += 1
            docs.append("\n".join(doc))
        i += 1
    return cmds, docs


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    cfg = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    slug, owner, repo, branch = cfg["slug"], cfg["owner"], cfg["repo"], cfg["branch"]
    page_path = pathlib.Path(cfg["help_page"])
    text = page_path.read_text(encoding="utf-8")
    errs: list[str] = []
    legacy_text = "\n".join(json.dumps(cfg.get("legacy", {}), ensure_ascii=False).split("\\n"))
    for step in cfg.get("legacy", {}).get("server", []):
        units = re.findall(r"systemctl\s+disable\s+--now\s+([^;&|]+)", step.get("cmd", ""))
        if units and len(units[0].split()) > 1:
            errs.append(f"legacy: one unit per 'systemctl disable' (a missing unit aborts the rest): {step['cmd']}")

    # rule 1 — only this project's own names, paths and URLs
    for p in PLACEHOLDERS:
        if p in text:
            errs.append(f"placeholder left in page: {p}")
    for x in set(re.findall(r"/path/to/([A-Za-z0-9_.-]+)", text)):
        if x not in (repo, "..."):
            errs.append(f"placeholder of another project: /path/to/{x}")
    for o, r in re.findall(r"github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)", text):
        if (o, r) != (owner, repo):
            errs.append(f"URL of another repository: github.com/{o}/{r}")
    for a in set(re.findall(r"github\.com-([a-z0-9-]+)", text)):
        if a != slug:
            errs.append(f"SSH alias of another project: github.com-{a}")
    for n in set(re.findall(r"\bdeploy(?:ed)?-([a-z0-9][a-z0-9-]*?)(?=\.sh|\.service|\.timer|\.lock|\.log|[`'\"\s:]|$)", text)):
        if n != slug and n not in legacy_text:
            errs.append(f"deploy name of another project: deploy-{n}")
    for o, r in re.findall(r"git@github\.com[-a-z0-9]*:([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)\.git", text):
        if (o, r) != (owner, repo):
            errs.append(f"remote of another repository: {o}/{r}")

    # rule 2 + 3 — one command per block, result right after it
    scripts = []
    for start, lang, body, after in blocks(text):
        where = f"{page_path.name}:{start}"
        if not after.startswith("نتیجه‌ی درست"):
            errs.append(f"{where}: no 'نتیجه‌ی درست' line directly after the code block")
        if lang != "bash":
            errs.append(f"{where}: code block must be ```bash")
            continue
        cmds, docs = command_lines(body)
        scripts += [d for d in docs if d.startswith("#!")]
        if len(cmds) != 1:
            errs.append(f"{where}: {len(cmds)} commands in one block (one command per block)")
        for c in cmds:
            bare = re.sub(r'"[^"]*"', '""', re.sub(r"'[^']*'", "''", c.split("<<")[0]))
            if PERSIAN.search(c):
                errs.append(f"{where}: Persian text on a code line")
            if re.search(r"\s(&&|\|\|)\s", bare):
                errs.append(f"{where}: commands chained with && or || (one command per block)")
            if re.search(r";(?!\s*echo\s*$)", bare):
                errs.append(f"{where}: commands joined with ';' (one command per block)")
        for d in docs:
            if PERSIAN.search(d):
                errs.append(f"{where}: Persian text inside a file the block creates")

    # fixed format — headings in order
    pos = -1
    for h in HEADINGS:
        k = text.find("\n" + h)
        if k < 0:
            errs.append(f"missing section: {h}")
        elif k < pos:
            errs.append(f"section out of order: {h}")
        else:
            pos = k

    # scripts the page creates must parse
    if shutil.which("bash"):
        for s in scripts:
            with tempfile.NamedTemporaryFile("w", suffix=".sh", delete=False) as f:
                f.write(s)
            r = subprocess.run(["bash", "-n", f.name], capture_output=True, text=True)
            pathlib.Path(f.name).unlink()
            if r.returncode:
                errs.append(f"deploy script does not parse: {r.stderr.strip()}")

    # workflow deploy job
    wf = pathlib.Path(cfg["workflow"])
    if not wf.exists():
        errs.append(f"workflow missing: {wf}")
    else:
        y = wf.read_text(encoding="utf-8")
        for need in ["# >>> deploy-cicd", "# <<< deploy-cicd", f"group: deploy-{slug}", f"refs/heads/{branch}",
                     "workflow_dispatch", "StrictHostKeyChecking=yes", f"deploy-{slug} </dev/null"]:
            if need not in y:
                errs.append(f"{wf}: missing '{need}'")
        if not re.search(r"^on:", y, re.M) or "push" not in y.split("jobs:")[0]:
            errs.append(f"{wf}: must run on push")
        if "appleboy/ssh-action" in y or "DEPLOY_SSH_KEY_B64 }}" in y.replace("secrets.DEPLOY_SSH_KEY_B64 != ''", ""):
            errs.append(f"{wf}: old deploy method still present (appleboy/ssh-action or DEPLOY_SSH_KEY_B64)")
        for job in [j.strip() for j in cfg.get("test_job", "").split(",") if j.strip()]:
            if f"\n  {job}:" not in y:
                errs.append(f"{wf}: test job '{job}' not found")

    if errs:
        print("FAILED:")
        for e in errs:
            print(" -", e)
        sys.exit(1)
    print(f"OK: {page_path} and {wf} follow the auto-deploy standard for {owner}/{repo} ({slug})")


if __name__ == "__main__":
    main()
