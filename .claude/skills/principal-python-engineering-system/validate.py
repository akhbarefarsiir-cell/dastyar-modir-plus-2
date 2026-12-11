#!/usr/bin/env python3
"""Validate the skill layout. Run from anywhere: python validate.py"""
import re, sys
from pathlib import Path

root = Path(__file__).resolve().parent
skill = (root / "SKILL.md").read_text(encoding="utf-8")
refs = {p.stem: p for p in sorted((root / "references").glob("*.md"))}
errors = []

# 1 frontmatter
m = re.match(r"^---\n(.*?)\n---\n", skill, re.S)
if not m:
    errors.append("SKILL.md: missing or malformed YAML frontmatter (--- ... ---)")
else:
    fm = m.group(1)
    name = re.search(r"^name:\s*(\S+)", fm, re.M)
    if not name or name.group(1) != root.name:
        errors.append(f"frontmatter name must equal folder name '{root.name}'")
    desc = re.search(r"^description:\s*>?\s*\n?(.*)", fm, re.S | re.M)
    dtxt = " ".join(desc.group(1).split()) if desc else ""
    if not dtxt or len(dtxt) > 1024:
        errors.append(f"description missing or over 1024 chars ({len(dtxt)})")

# 2 routing: every reference is routed; every routed id exists
body = skill[m.end():] if m else skill
routed = set()
for line in body.splitlines():
    if line.startswith("|") or line.startswith("Project types") or line.lstrip().startswith("- "):
        routed |= set(re.findall(r"[a-z][a-z0-9-]*", line))
routed_ids = {i for i in refs if i in routed}
for i in refs:
    if i not in routed_ids:
        errors.append(f"orphan reference (not in SKILL.md routing/events): {i}")
for tok in re.findall(r"`([a-z][a-z0-9-]*)`", skill):
    if tok.startswith(("level-", "type-")) and tok not in refs:
        errors.append(f"SKILL.md points to missing file: {tok}")

# 3 stale ids from the old single-file layout
stale = re.compile(r"`(level-2|blast|handoff|gate|checklist|report|fail|compose|prompts|self|cfg|"
                   r"mode-[a-z]+|pt-[a-z]+|cn-[a-z]+|ref-[a-z]+|pb-[a-z]+|doc-contract|"
                   r"doc-beginner|help-catalog)`")
for f in [root / "SKILL.md", *refs.values()]:
    for t in stale.findall(f.read_text(encoding="utf-8")):
        errors.append(f"{f.name}: stale old-layout id `{t}`")

# 4 backticked single-word ids that look like references but are missing
known_words = set(refs) | {"logging", "finally", "print", "except", "gather", "git", "status",
    "diff", "python", "python3", "venv", "yes", "help", "dry-run"}
for f in refs.values():
    for tok in re.findall(r"`([a-z][a-z0-9-]*)`", f.read_text(encoding="utf-8")):
        if tok in known_words or tok.startswith(("-", ".")):
            continue
        # flag only tokens that match the style of our ids but aren't files
        if tok in {"core","ask","stop","recover","decide","finish","ui","i18n","obs","async",
                   "privacy","perf","deploy","debug","arch","review","security","testing",
                   "database","runtime","resilience"} and tok not in refs:
            errors.append(f"{f.name}: pointer to missing file `{tok}`")

# 5 sizes
if len(skill.encode()) > 6500:
    errors.append(f"SKILL.md too large: {len(skill.encode())} bytes (limit 6500)")
for i, p in refs.items():
    if p.stat().st_size > 7500:
        errors.append(f"{p.name} too large: {p.stat().st_size} bytes (limit 7500)")

# 6 the approved reference example must still be what render.py produces
import subprocess
ref = root / "assets" / "deploy-cicd" / "reference"
if ref.is_dir():
    out = subprocess.run([sys.executable, str(root / "assets" / "deploy-cicd" / "render.py"), "cicd.json", "--stdout"],
                         cwd=ref, capture_output=True, text=True, encoding="utf-8")
    if out.returncode or out.stdout != (ref / "page.md").read_text(encoding="utf-8"):
        errors.append("assets/deploy-cicd/reference/page.md differs from render.py output; re-render it and show the user")

# 7 the report-backup tool must pass its self-test (fake Telegram, no network)
st = root / "assets" / "report-backup" / "selftest.py"
if st.exists():
    out = subprocess.run([sys.executable, str(st)], capture_output=True, text=True, encoding="utf-8")
    if out.returncode:
        errors.append("assets/report-backup/selftest.py failed: " + (out.stdout + out.stderr).strip()[-300:])

print(f"SKILL.md: {len(skill.encode())} bytes / {skill.count(chr(10))} lines; references: {len(refs)} files, "
      f"{sum(p.stat().st_size for p in refs.values())} bytes total")
if errors:
    print("FAILED:"); [print(" -", e) for e in errors]; sys.exit(1)
print("OK: frontmatter valid, all references routed, no stale ids, sizes within limits")
