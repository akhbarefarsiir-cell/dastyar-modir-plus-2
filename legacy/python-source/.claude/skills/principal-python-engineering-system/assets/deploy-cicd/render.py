#!/usr/bin/env python3
"""Render the standard auto-deploy (CI/CD) help page and workflow deploy job for ONE project.

Every name, path and URL comes from the project's own config file, so two projects can never
share a key, alias, script or sudoers file. See `deploy-cicd` in references/ for the rules.

    python render.py deploy/cicd.json            # write the help page and the workflow deploy job
    python render.py deploy/cicd.json --stdout   # print the page only, write nothing

Run from the project root. Afterwards run check.py with the same config.
"""
from __future__ import annotations

import json
import pathlib
import re
import sys

START = "  # >>> deploy-cicd"
END = "  # <<< deploy-cicd"
FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


class Cfg:
    def __init__(self, data: dict, root: pathlib.Path):
        self.d = data
        self.root = root
        for key in ("slug", "owner", "repo", "branch", "project_dir", "help_page", "workflow", "variants"):
            if not data.get(key):
                sys.exit(f"config: '{key}' is required")
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", data["slug"]):
            sys.exit("config: slug must be lowercase letters, digits and '-'")
        self.slug = data["slug"]
        self.u = self.slug.replace("-", "_")
        self.owner = data["owner"]
        self.repo = data["repo"]
        self.branch = data["branch"]
        self.dir = data["project_dir"]
        self.page = pathlib.PurePosixPath(data["help_page"]).name
        self.pages = data.get("pages", {})
        self.variants = data["variants"]
        self.alias = f"github.com-{self.slug}"
        self.remote = f"git@{self.alias}:{self.owner}/{self.repo}.git"
        self.gh = f"https://github.com/{self.owner}/{self.repo}"
        self.script = f"~/bin/deploy-{self.slug}.sh"
        self.sudoers = f"/etc/sudoers.d/deploy-{self.slug}"
        self.deploy_key = f"~/.ssh/{self.u}_deploy"
        self.gha_key = f"~/.ssh/gha_{self.u}"
        self.log = f"~/deploy-{self.slug}.log"
        self.workflow_file = pathlib.PurePosixPath(data["workflow"]).name

    def link(self, role: str, fallback: str = "") -> str:
        item = self.pages.get(role)
        if not item:
            return fallback
        title, file = item
        return f"[{title}]({file})"


# ---------------------------------------------------------------- page building blocks
def cmd(command: str, result: str) -> str:
    return f"```bash\n{command}\n```\nنتیجه‌ی درست: {result}\n"


def heredoc(text: str, result: str = "هیچ چیزی چاپ نمی‌شود.") -> str:
    return f"```bash\n{text.rstrip()}\n```\nنتیجه‌ی درست: {result}\n"


def fa(n: int) -> str:
    return str(n).translate(FA_DIGITS)


def sub_dir(text: str, value: str) -> str:
    return text.replace("{dir}", value)


def sudo_cmds(v: dict) -> list[str]:
    cmds = [s["run"] for s in v.get("steps", []) if s.get("sudo")]
    for compose in v.get("compose_check", []):
        cmds.append(f"docker compose -f {{dir}}/{compose['file']} ps --status running --services")
    return list(dict.fromkeys(cmds))


def sudoers_line(c: str) -> str:
    first, _, rest = c.partition(" ")
    first = sub_dir(first, "$PWD") if first.startswith("{dir}") else f"$(command -v {first})"
    return (first + (" " + sub_dir(rest, "$PWD") if rest else "")).replace(",", "\\,")


# ---------------------------------------------------------------- server deploy script
def script(c: Cfg, v: dict) -> str:
    L = [
        f"cat > {c.script} <<'EOF'",
        "#!/usr/bin/env bash",
        f'PROJECT_DIR="/path/to/{c.repo}"',
        f'EXPECTED_REMOTE="{c.remote}"',
        f'BRANCH="{c.branch}"',
        f'LOG="$HOME/deploy-{c.slug}.log"',
        'export PATH="$HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"',
        "",
        'if [ -f "$LOG" ] && [ "$(wc -c <"$LOG")" -gt 1000000 ]; then mv "$LOG" "$LOG.1"; fi',
        "exec 3>&1 4>&2",
        'touch "$LOG"',
        'FIRST_LINE="$(( $(wc -l <"$LOG") + 1 ))"',
        'exec >>"$LOG" 2>&1 </dev/null',
        'echo "=== $(date -u +%Y-%m-%dT%H:%M:%SZ) deploy-' + c.slug + ' start"',
        "",
        "(",
        "    set -euo pipefail",
        '    cd "$PROJECT_DIR"',
        f'    exec 9>"$PROJECT_DIR/.git/deploy-{c.slug}.lock"',
        "    if ! flock -w 900 9; then",
        f'        echo "ERROR: another deploy of {c.slug} is still running"',
        "        exit 1",
        "    fi",
        '    REMOTE_URL="$(git remote get-url origin)"',
        '    case "$REMOTE_URL" in',
        '        "$EXPECTED_REMOTE") ;;',
        f'        *) echo "ERROR: origin is \'$REMOTE_URL\' but {c.slug} expects \'$EXPECTED_REMOTE\'; deploy stopped"; exit 1 ;;',
        "    esac",
        '    CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"',
        '    if [ "$CURRENT_BRANCH" != "$BRANCH" ]; then',
        '        echo "ERROR: checked-out branch is \'$CURRENT_BRANCH\', expected \'$BRANCH\'; deploy stopped"',
        "        exit 1",
        "    fi",
        '    if [ -n "$(git status --porcelain --untracked-files=no)" ]; then',
        '        echo "ERROR: tracked files were changed on the server (see git status in $PROJECT_DIR); deploy stopped"',
        "        exit 1",
        "    fi",
        '    git fetch --quiet origin "$BRANCH"',
        '    NEW_COMMIT="$(git rev-parse "origin/$BRANCH")"',
        f'    MARKER="$PROJECT_DIR/.git/deployed-{c.slug}"',
        '    LAST_DEPLOYED="$(cat "$MARKER" 2>/dev/null || true)"',
        '    if [ "$(git rev-parse HEAD)" = "$NEW_COMMIT" ] && [ "$LAST_DEPLOYED" = "$NEW_COMMIT" ]; then',
        f'        echo "{c.slug} is already at $NEW_COMMIT; nothing to deploy"',
        "        exit 0",
        "    fi",
        '    git merge --ff-only --quiet "origin/$BRANCH"',
    ]
    for step in v.get("steps", []):
        run = ("sudo -n " if step.get("sudo") else "") + sub_dir(step["run"], '"$PROJECT_DIR"')
        if step.get("if_exists"):
            L.append(f'    if [ -e "$PROJECT_DIR/{step["if_exists"]}" ]; then {run} 9>&-; fi')
        else:
            L.append(f"    {run} 9>&-")
    if v.get("units"):
        L += ["    sleep 5", f"    for UNIT in {' '.join(v['units'])}; do",
              '        if ! systemctl is-active --quiet "$UNIT"; then',
              f'            echo "ERROR: service $UNIT is not active after deploy of {c.slug}; see: sudo journalctl -u $UNIT -n 50"',
              "            exit 1", "        fi", "    done"]
    for compose in v.get("compose_check", []):
        f = compose["file"]
        L += ["    sleep 10",
              f'    RUNNING="$(sudo -n docker compose -f "$PROJECT_DIR/{f}" ps --status running --services)"',
              f"    for SERVICE in {' '.join(compose['services'])}; do",
              '        if ! printf \'%s\\n\' "$RUNNING" | grep -qx "$SERVICE"; then',
              f'            echo "ERROR: container $SERVICE of {c.slug} is not running after deploy; see: sudo docker compose -f $PROJECT_DIR/{f} logs --tail 50 $SERVICE"',
              "            exit 1", "        fi", "    done"]
    h = v.get("health")
    if h:
        L += [f'    PORT="$(grep -s \'^{h["port_env"]}=\' "$PROJECT_DIR/.env" | tail -n 1 | cut -d= -f2 | tr -d \'"[:space:]\' || true)"',
              f'    PORT="${{PORT:-{h["default_port"]}}}"',
              '    HEALTHY=""', "    for _ in $(seq 1 24); do",
              f'        if curl -fsS "http://127.0.0.1:$PORT{h["path"]}" >/dev/null 2>&1; then HEALTHY=1; break; fi',
              "        sleep 5", "    done",
              '    if [ -z "$HEALTHY" ]; then',
              f'        echo "ERROR: {c.slug} health check failed on http://127.0.0.1:$PORT{h["path"]}"',
              "        exit 1", "    fi"]
    L += ['    echo "$NEW_COMMIT" > "$MARKER"',
          f'    echo "{c.slug} deployed $NEW_COMMIT"',
          ") 3>&- 4>&-",
          "CODE=$?",
          'if [ "$CODE" -eq 0 ]; then',
          '    tail -n 1 "$LOG" >&3',
          "else",
          f'    echo "ERROR: deploy of {c.slug} failed (exit $CODE); last lines of $LOG:" >&3',
          '    tail -n +"$FIRST_LINE" "$LOG" | tail -n 30 >&3',
          "fi",
          'exit "$CODE"',
          "EOF"]
    return "\n".join(L)


# ---------------------------------------------------------------- workflow deploy job
def deploy_job(c: Cfg) -> str:
    jobs = [j.strip() for j in c.d.get("test_job", "").split(",") if j.strip()]
    needs = f"    needs: [{', '.join(jobs)}]\n" if len(jobs) > 1 else (f"    needs: {jobs[0]}\n" if jobs else "")
    p = c.page
    return f"""{START}: generated from deploy/cicd.json by the skill's assets/deploy-cicd/render.py; edit the config, not this block
  # Auto-deploy of {c.slug} after green tests on {c.branch} (help: {p}). Does nothing until the
  # DEPLOY_* repository secrets exist; repository variable DEPLOY_ENABLED=false pauses it.
  deploy:
{needs}    if: (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && github.ref == 'refs/heads/{c.branch}' && vars.DEPLOY_ENABLED != 'false'
    runs-on: ubuntu-latest
    timeout-minutes: 30
    concurrency:
      group: deploy-{c.slug}
      cancel-in-progress: false
    steps:
      - name: Deploy to server over SSH
        env:
          DEPLOY_HOST: ${{{{ secrets.DEPLOY_HOST }}}}
          DEPLOY_PORT: ${{{{ secrets.DEPLOY_PORT }}}}
          DEPLOY_USER: ${{{{ secrets.DEPLOY_USER }}}}
          DEPLOY_SSH_KEY: ${{{{ secrets.DEPLOY_SSH_KEY }}}}
          DEPLOY_KNOWN_HOSTS: ${{{{ secrets.DEPLOY_KNOWN_HOSTS }}}}
          OLD_SETUP: ${{{{ secrets.DEPLOY_SSH_KEY_B64 != '' }}}}
        run: |
          set -euo pipefail
          DEPLOY_HOST="$(printf '%s' "$DEPLOY_HOST" | tr -d '[:space:]')"
          DEPLOY_PORT="$(printf '%s' "$DEPLOY_PORT" | tr -d '[:space:]')"
          DEPLOY_USER="$(printf '%s' "$DEPLOY_USER" | tr -d '[:space:]')"
          if [ "$OLD_SETUP" = "true" ] && [ -z "$DEPLOY_SSH_KEY" ]; then
            echo "::error::old auto-deploy setup found (secret DEPLOY_SSH_KEY_B64); it no longer works. Set up the standard one from help/{p}"
            exit 1
          fi
          missing=""
          for name in DEPLOY_HOST DEPLOY_USER DEPLOY_SSH_KEY DEPLOY_KNOWN_HOSTS; do
            if [ -z "${{!name:-}}" ]; then missing="$missing $name"; fi
          done
          if [ "$missing" = " DEPLOY_HOST DEPLOY_USER DEPLOY_SSH_KEY DEPLOY_KNOWN_HOSTS" ]; then
            echo "::warning::auto-deploy is not configured: no DEPLOY_* repository secrets found (help/{p})"
            exit 0
          fi
          if [ -n "$missing" ]; then
            echo "::error::missing repository secrets:$missing (help/{p})"
            exit 1
          fi
          case "$DEPLOY_HOST" in
            *[!A-Za-z0-9.-]*)
              echo "::error::secret DEPLOY_HOST must be only the server IP or domain, like 203.0.113.10 (no http://, user@, :port or other text) (help/{p})"
              exit 1
              ;;
          esac
          case "${{DEPLOY_PORT:-22}}" in
            *[!0-9]*)
              echo "::error::secret DEPLOY_PORT must be only a number, like 22 (help/{p})"
              exit 1
              ;;
          esac
          install -m 700 -d ~/.ssh
          case "$DEPLOY_SSH_KEY" in
            *BEGIN*)
              printf '%s\\n' "$DEPLOY_SSH_KEY" | tr -d '\\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e '/^$/d' > ~/.ssh/deploy_{c.u}
              ;;
            *)
              printf '%s' "$DEPLOY_SSH_KEY" | tr -d '[:space:]' | base64 -d > ~/.ssh/deploy_{c.u} 2>/dev/null || true
              ;;
          esac
          chmod 600 ~/.ssh/deploy_{c.u}
          case "$DEPLOY_SSH_KEY" in
            ssh-ed25519*|ssh-rsa*|ecdsa-*)
              echo "::error::secret DEPLOY_SSH_KEY holds a PUBLIC key (.pub); it needs the single line printed by: base64 -w0 {c.gha_key} (help/{p})"
              exit 1
              ;;
          esac
          if ! ssh-keygen -y -f ~/.ssh/deploy_{c.u} >/dev/null; then
            echo "::error::secret DEPLOY_SSH_KEY is not a valid private key; paste the single line printed by: base64 -w0 {c.gha_key} (help/{p})"
            exit 1
          fi
          printf '%s\\n' "$DEPLOY_KNOWN_HOSTS" | tr -d '\\r' > ~/.ssh/known_hosts
          if [ "${{DEPLOY_PORT:-22}}" = "22" ]; then HOST_ENTRY="$DEPLOY_HOST"; else HOST_ENTRY="[$DEPLOY_HOST]:$DEPLOY_PORT"; fi
          if ! ssh-keygen -F "$HOST_ENTRY" -f ~/.ssh/known_hosts >/dev/null; then
            echo "::error::secret DEPLOY_KNOWN_HOSTS has no line for $HOST_ENTRY; re-run the ssh-keyscan command with the same host and port as DEPLOY_HOST/DEPLOY_PORT (help/{p})"
            exit 1
          fi
          ssh -i ~/.ssh/deploy_{c.u} -p "${{DEPLOY_PORT:-22}}" \\
            -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=30 \\
            -o ServerAliveInterval=30 -o ServerAliveCountMax=4 \\
            "$DEPLOY_USER@$DEPLOY_HOST" deploy-{c.slug} </dev/null
{END}
"""


def write_workflow(c: Cfg) -> None:
    path = c.root / c.d["workflow"]
    block = deploy_job(c)
    if path.exists():
        text = path.read_text(encoding="utf-8")
        pattern = re.compile(re.escape(START) + r".*?" + re.escape(END) + r"\n?", re.S)
        if pattern.search(text):
            text = pattern.sub(lambda _: block, text, count=1)
        else:
            text = text.rstrip("\n") + "\n\n" + block
    else:
        header = c.d.get("workflow_header")
        if not header:
            sys.exit(f"{path} does not exist and config has no 'workflow_header'")
        text = header.rstrip("\n") + "\n\n" + block
        path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


# ---------------------------------------------------------------- the help page
def page(c: Cfg) -> str:
    S, O, R, B, D, G = c.slug, c.owner, c.repo, c.branch, c.dir, c.gh
    hi = f"`Hi {O}/{R}! You've successfully authenticated, but GitHub does not provide shell access.`"
    multi = len(c.variants) > 1
    out: list[str] = []
    w = out.append

    w(f"# {c.d.get('title', 'استقرار خودکار از GitHub (CI/CD)')}\n")
    w(f"بعد از راه‌اندازیِ این صفحه، هر بار که تغییری به برنچِ `{B}` مخزنِ `{O}/{R}` پوش شود، خودِ GitHub (روش ۱) یا خودِ سرور (روش ۲) آخرین کد را می‌گیرد و {c.d.get('app_fa', 'ربات')} را ری‌استارت می‌کند؛ دیگر لازم نیست دستی روی سرور `git pull` بزنید{(' (' + c.link('update') + ' همان کار دستی است)') if c.pages.get('update') else ''}.\n")
    w("این صفحه طبق دستورالعمل ثابتِ استقرار خودکارِ همه‌ی پروژه‌ها نوشته شده و همه‌ی خطاهایی که در راه‌اندازی‌های واقعی پیش آمد در آن رفع شده است. **گام‌ها را به همین ترتیب** بزنید و تا یک دستور «نتیجه‌ی درست» را نداده، سراغ دستور بعد نروید.\n")

    w("## مسیر کامل در یک نگاه\n")
    w("| ترتیب | کار | کجا | بخش |\n|---|---|---|---|")
    rows = [("رفتن به پوشه‌ی پروژه و بررسی برنچ", "سرور", "گام ۱"),
            ("Deploy Key و alias اختصاصی (سرور بتواند کد را از GitHub بگیرد)", "سرور + GitHub ← Deploy keys", "گام ۲"),
            ("ساختن اسکریپت استقرار", "سرور", "گام ۳"),
            ("اجازه‌ی sudo فقط برای دستورهای همین پروژه", "سرور", "گام ۴"),
            ("دو بار اجرای دستی", "سرور", "گام ۵"),
            ("کلید ورود GitHub به سرور و پنج Secret", "سرور + GitHub ← Secrets", "روش ۱ (یا تایمر: روش ۲)"),
            ("آزمایش با Run workflow و تأیید نهایی", "GitHub ← Actions + سرور", "روش ۱ ← «ث» و «تأیید نهایی»")]
    for i, (a, b, s) in enumerate(rows, 1):
        w(f"| {fa(i)} | {a} | {b} | {s} |")
    if c.d.get("legacy"):
        w(f"| {fa(8)} | پاک کردن راه‌اندازیِ قدیمی | سرور + GitHub | «برچیدن راه‌اندازی قدیمی» |")
    w("")

    w("## قانون‌های طلایی\n")
    w("۱. **هر بلوک کد یک دستور است.** هر بلوک را جدا کپی کنید، Enter بزنید و خروجی را با «نتیجه‌ی درست» زیرش مقایسه کنید. چند بلوک را با هم کپی نکنید. (تنها استثنا بلوک‌هایی است که با `<<'EOF'` یک فایل می‌سازند؛ آن‌ها را کامل، از خط اول تا `EOF`، کپی کنید.)\n")
    w("۲. **از خروجی فقط همان یک خط را کپی کنید.** دستورهایی که مقدار برای GitHub می‌دهند دقیقاً یک خط چاپ می‌کنند؛ از اولین حرف تا آخرین حرفِ همان خط را کپی کنید، نه خطِ `root@...:~#` و نه خودِ دستور.\n")
    w("۳. **هیچ متن فارسی یا توضیحی روی خط کد ننویسید** و کد را عیناً کپی کنید (خطای `cd: too many arguments` از همین می‌آید).\n")
    w("۴. **کلید خصوصی را هیچ‌جا جز Secret در GitHub نچسبانید**؛ نه در چت، نه در Issue. اگر جایی فرستادید، آن کلید را دور بیندازید و کلید تازه بسازید.\n")
    w(f"۵. **همه‌ی نام‌ها مخصوص همین پروژه است** (جدول پایین). روی سرور پروژه‌های دیگر هم هست؛ به `Host github.com` عمومی، کلیدها و اسکریپت‌های آن‌ها دست نزنید.\n")
    w("۶. Secretها در **Repository secrets** ساخته می‌شوند، نه تب Variables و نه Environment.\n")
    w("۷. همه‌ی دستورها روی سرور با **همان کاربری** زده می‌شوند که صاحبِ پوشه‌ی پروژه است. وسط کار کاربر را عوض نکنید (`sudo -i`، `su`). اگر با `root` کار می‌کنید، `~` یعنی `/root`.\n")

    w("## نام‌های مخصوص همین پروژه\n")
    w("روی یک سرور معمولاً چند پروژه کنار هم است. اگر دو پروژه یک نامِ مشترک داشته باشند (مثلاً `Host github.com` در `~/.ssh/config` یا یک `deploy.sh` عمومی)، دومی اولی را خراب می‌کند. برای همین همه‌ی نام‌های این صفحه فقط مالِ همین پروژه است:\n")
    w("| چیز | نامِ مخصوص همین پروژه |\n|---|---|")
    w(f"| مخزن GitHub | `{O}/{R}`، برنچ `{B}` |")
    w(f"| پوشه‌ی پروژه روی سرور | `{D}` (خروجیِ `pwd` در گام ۱) |")
    w(f"| alias اتصال SSH به GitHub | `{c.alias}` |")
    w(f"| آدرس remote درست | `{c.remote}` |")
    w(f"| Deploy Key روی سرور (گرفتن کد) | `{c.deploy_key}` |")
    w(f"| کلید ورود GitHub Actions به سرور | `{c.gha_key}` |")
    w(f"| اسکریپت استقرار | `{c.script}` |")
    w(f"| لاگ کاملِ هر استقرار | `{c.log}` |")
    w(f"| فایل اجازه‌ی sudo | `{c.sudoers}` |")
    w(f"| سرویس و تایمر استقرار (روش ۲) | `deploy-{S}.service` و `deploy-{S}.timer` |")
    w(f"| workflow در GitHub | `.github/workflows/{c.workflow_file}` ← job `deploy` |")
    w("")

    w("## پیش‌نیازها\n")
    inst = c.link("install", "صفحه‌ی نصب")
    w(f"- {c.d.get('app_fa', 'ربات')} یک بار به‌صورت دستی نصب شده و کار می‌کند ({inst}).")
    w(f"- پروژه با `git clone` روی سرور آمده است (نه ZIP). روش توکن و ZIP برای استقرار خودکار مناسب نیست؛ گام ۲ همین صفحه remote را به روش درست می‌برد.")
    w(f"- برنچ استقرار `{B}` است؛ فقط پوش به همین برنچ مستقر می‌شود.\n")

    w("## کدام روش؟\n")
    w("| | روش ۱ — GitHub Actions + SSH (پیشنهادی) | روش ۲ — تایمر روی خودِ سرور |\n|---|---|---|")
    w("| چه کسی شروع می‌کند | GitHub، بلافاصله بعد از پوش | سرور، هر ۲ دقیقه یک بار GitHub را نگاه می‌کند |")
    w("| فقط بعد از سبز شدن تست‌ها؟ | **بله** (job `deploy` بعد از تست‌ها) | **نه**؛ هر چه روی برنچ باشد مستقر می‌شود |")
    w("| کلید ورود به سرور در GitHub | لازم است (فقط اجازه‌ی اجرای همین اسکریپت را دارد) | لازم نیست |")
    w("| وقتی پورت SSH سرور از اینترنت بسته است | کار نمی‌کند | کار می‌کند |")
    w(f"| گزارش | تب Actions در GitHub + `{c.log}` | `journalctl` + `{c.log}` |\n")
    w("فقط **یکی** را راه بیندازید. گام‌های ۱ تا ۵ برای هر دو روش مشترک است.\n")

    # step 1
    w("## گام ۱ — رفتن به پوشه‌ی پروژه\n")
    w(cmd(f"cd {D}", f"هیچ چیزی چاپ نمی‌شود. اگر `No such file or directory` دید، پروژه جای دیگری است؛ با `ls -d /opt/*/ ~/*/` پیدایش کنید و در همه‌ی دستورهای این صفحه همان مسیر را به‌جای `{D}` بنویسید."))
    w(cmd("pwd", f"یک خط: `{D}`"))
    w(cmd("git rev-parse --abbrev-ref HEAD", f"یک خط: `{B}`. اگر چیز دیگری بود (مثلاً برنچ قدیمی)، فعلاً کاری نکنید و ادامه دهید؛ سرور تا گام ۲ کامل نشود نمی‌تواند برنچ `{B}` را از GitHub بگیرد و برنچ در ۲-۱۱ عوض می‌شود."))
    w("**تا آخرِ گام ۴ در همین پوشه بمانید** (دستورهای گام ۲ تا ۴ مسیر را از همین‌جا برمی‌دارند).\n")

    # step 2
    w("## گام ۲ — Deploy Key و alias اختصاصی\n")
    w("**این گام اجباری است و باید قبل از همه‌چیز انجام شود.** اسکریپت استقرار کد را با `git fetch` از GitHub می‌گیرد؛ پس اول باید خودِ سرور بتواند **بدون رمز** و با کلیدِ مخصوص همین پروژه به همین مخزن وصل شود. اگر این گام جا بیفتد، هم دستی و هم در GitHub Actions خطای `Permission denied (publickey)` یا `exit code 128` می‌گیرید.\n")
    w("**۲-۱. شاید از قبل درست باشد؛ اول این دو را بزنید:**")
    w(cmd("git remote get-url origin", f"یک خط: `{c.remote}`"))
    w(cmd(f"ssh -T git@{c.alias}", f"{hi} (کلمه‌ی `shell access` خطا نیست؛ یعنی موفق)."))
    w("اگر **هر دو** درست بود، مستقیم به ۲-۱۰ بروید. وگرنه ۲-۲ تا ۲-۱۱ را به ترتیب بزنید.\n")
    w("**۲-۲. پوشه‌ی کلیدها:**")
    w(cmd("mkdir -p ~/.ssh", "هیچ چیزی چاپ نمی‌شود."))
    w(cmd("chmod 700 ~/.ssh", "هیچ چیزی چاپ نمی‌شود."))
    w("**۲-۳. ساخت کلید مخصوص گرفتن کد** (اگر پرسید `Overwrite (y/n)?` یعنی کلید از قبل هست: `n` بزنید و به ۲-۴ بروید):")
    w(cmd(f'ssh-keygen -t ed25519 -f {c.deploy_key} -N "" -C {S}-deploy', "چند خط که با `Your identification has been saved in` شروع می‌شود و یک شکلِ مربعیِ `+--[ED25519 256]--+`."))
    w("**۲-۴. نمایش کلید عمومی** (این کلید عمومی است و دیدنش بی‌خطر است):")
    w(cmd(f"cat {c.deploy_key}.pub", f"یک خط که با `ssh-ed25519 AAAA` شروع و با `{S}-deploy` تمام می‌شود. **همین یک خط** را از اول تا آخر کپی کنید."))
    w(f"**۲-۵. ثبت در GitHub:** این صفحه را باز کنید: {G}/settings/keys/new\n")
    w(f"- Title: `{S} server`\n- Key: همان یک خطِ ۲-۴\n- **Allow write access را تیک نزنید**\n- دکمه‌ی **Add key**\n")
    w(f"نتیجه‌ی درست: کلید در فهرست {G}/settings/keys دیده می‌شود. اگر GitHub گفت `Key is already in use`، این کلید قبلاً به مخزن دیگری داده شده؛ کلید را پاک کنید (`rm {c.deploy_key} {c.deploy_key}.pub`) و از ۲-۳ دوباره بزنید.\n")
    w("**۲-۶. alias اختصاصی از قبل هست یا نه:**")
    w(cmd(f"grep -c '^Host {c.alias}$' ~/.ssh/config", "اگر `1` بود alias هست؛ ۲-۷ را نزنید و به ۲-۸ بروید. اگر `0` یا `No such file or directory` بود، ۲-۷ را بزنید. اگر `2` یا بیشتر بود، با `nano ~/.ssh/config` بلوک‌های تکراری را پاک کنید تا یکی بماند."))
    w("**۲-۷.** فقط اگر ۲-۶ صفر بود:")
    w(cmd(f"printf '\\nHost {c.alias}\\n    HostName github.com\\n    User git\\n    IdentityFile {c.deploy_key}\\n    IdentitiesOnly yes\\n' >> ~/.ssh/config", "هیچ چیزی چاپ نمی‌شود."))
    w(cmd("chmod 600 ~/.ssh/config", "هیچ چیزی چاپ نمی‌شود."))
    w("**۲-۸. آزمایش اتصال** (بار اول می‌پرسد `Are you sure you want to continue connecting (yes/no/[fingerprint])?`؛ کامل `yes` تایپ کنید و Enter):")
    w(cmd(f"ssh -T git@{c.alias}", f"{hi} اگر `Permission denied (publickey)` دید، کلید در ۲-۵ در **همین** مخزن ثبت نشده یا ناقص کپی شده؛ ۲-۴ و ۲-۵ را دوباره انجام دهید. تا این دستور «Hi ...» نگفته، جلو نروید."))
    w("**۲-۹. بردن remote به alias:**")
    w(cmd(f"git remote set-url origin {c.remote}", "هیچ چیزی چاپ نمی‌شود."))
    w(cmd("git remote get-url origin", f"یک خط: `{c.remote}`"))
    w("**۲-۱۰. گرفتن کد با alias:**")
    w(cmd(f"git fetch origin {B}", f"بدون `fatal` یا `Permission denied` تمام می‌شود (ممکن است چیزی چاپ نکند یا یک خط `From {c.alias}:...` بدهد)."))
    w(f"**۲-۱۱. رفتن به برنچ `{B}`:**")
    w(cmd(f"git checkout {B}", f"`Already on '{B}'`، یا `Switched to branch '{B}'` (اگر برنچ قدیمی بود). اگر `would be overwritten` گفت، فایلی روی سرور دستی ویرایش شده؛ با `git status` ببینید و بایستید."))
    w(cmd("git rev-parse --abbrev-ref HEAD", f"یک خط: `{B}`"))
    acc = c.link("github_access")
    if acc:
        w(f"اگر قبلاً پروژه را با آدرس عمومی `git@github.com:` کلون کرده‌اید و بلوک قدیمی `Host github.com` دارید، فقط وقتی پاکش کنید که هیچ پروژه‌ی دیگری از آن استفاده نکند ({acc}).\n")

    # step 3
    w("## گام ۳ — ساختن اسکریپت استقرار\n")
    w(f"اسکریپت `{c.script}` تنها چیزی است که GitHub (یا تایمر) اجرا می‌کند. محافظ‌های آن: فقط وقتی remote دقیقاً `{c.remote}` باشد کار می‌کند؛ فقط روی برنچ `{B}`؛ اگر فایلی روی سرور دستی ویرایش شده باشد pull نمی‌کند؛ فقط fast-forward می‌کند (هیچ‌وقت چیزی را پاک یا بازنویسی نمی‌کند)؛ دو استقرار هم‌زمان را پشت سر هم می‌گذارد؛ اگر نصب نیمه‌کاره شکست بخورد دفعه‌ی بعد دوباره امتحان می‌کند؛ و همه‌ی خروجیِ طولانی را در `{c.log}` می‌نویسد تا اتصال SSH گیر نکند (فقط خلاصه برمی‌گردد).\n")
    w("**۳-۱.**")
    w(cmd("mkdir -p ~/bin", "هیچ چیزی چاپ نمی‌شود."))
    if multi:
        w("**۳-۲.** از نمونه‌های پایین **فقط یکی** را، **عیناً** (از `cat` تا `EOF`) کپی کنید و در ترمینال سرور بچسبانید. رشته‌ی `/path/to/...` را خودتان عوض **نکنید**؛ ۳-۳ آن را خودکار با خروجیِ `pwd` گام ۱ جایگزین می‌کند.\n")
    else:
        w("**۳-۲.** این بلوک را **عیناً** (از `cat` تا `EOF`) کپی کنید و در ترمینال سرور بچسبانید. رشته‌ی `/path/to/...` را خودتان عوض **نکنید**؛ ۳-۳ آن را خودکار با خروجیِ `pwd` گام ۱ جایگزین می‌کند.\n")
    letters = "الف ب پ ت".split()
    for i, v in enumerate(c.variants):
        if multi:
            w(f"### نمونه‌ی {letters[i]} — {v['label']}\n")
            w(f"{v['when']}\n")
        elif v.get("when"):
            w(f"{v['when']}\n")
        w(heredoc(script(c, v)))
    w("**۳-۳. گذاشتن مسیر واقعی و اجازه‌ی اجرا** (هنوز در پوشه‌ی پروژه هستید):")
    w(cmd(f'sed -i "s#/path/to/{R}#$PWD#" {c.script}', "هیچ چیزی چاپ نمی‌شود."))
    w(cmd(f"chmod 700 {c.script}", "هیچ چیزی چاپ نمی‌شود."))
    w(cmd(f"bash -n {c.script}", f"هیچ چیزی چاپ نمی‌شود. اگر `syntax error` دید، فایل را با `rm {c.script}` پاک کنید و ۳-۲ را عیناً از اول کپی کنید."))
    w(cmd(f"grep '^PROJECT_DIR=' {c.script}", f"یک خط: `PROJECT_DIR=\"{D}\"` (همان خروجیِ `pwd`). اگر هنوز `/path/to/` بود، ۳-۳ را از اول بزنید."))

    # step 4
    w("## گام ۴ — اجازه‌ی sudo فقط برای دستورهای همین پروژه\n")
    w("GitHub و تایمر نمی‌توانند رمز تایپ کنند؛ پس اسکریپت برای ری‌استارت به `sudo` بدون رمز نیاز دارد. این اجازه فقط برای **چند دستورِ دقیقِ همین پروژه** داده می‌شود، نه برای همه‌ی دستورها. (با `root` هم این گام را بزنید؛ ضرری ندارد.) هنوز در پوشه‌ی پروژه بمانید.\n")
    w("**۴-۱.**" + (" فقط **یکی** از این‌ها را بزنید، همانی که با نمونه‌ی گام ۳ یکی است:" if multi else ""))
    for i, v in enumerate(c.variants):
        line = ", ".join(sudoers_line(x) for x in sudo_cmds(v))
        if multi:
            w(f"اگر نمونه‌ی **{letters[i]}** ({v['label']}) را ساختید:")
        w(cmd(f'echo "$(whoami) ALL=(root) NOPASSWD: {line}" | sudo tee {c.sudoers} >/dev/null', "هیچ چیزی چاپ نمی‌شود."))
    w("**۴-۲.**")
    w(cmd(f"sudo chmod 440 {c.sudoers}", "هیچ چیزی چاپ نمی‌شود."))
    w("**۴-۳.**")
    w(cmd(f"sudo visudo -cf {c.sudoers}", f"یک خط: `{c.sudoers}: parsed OK`. اگر چیز دیگری دید، فوراً فایل را پاک کنید (`sudo rm {c.sudoers}`) و ۴-۱ را دوباره بزنید."))

    # step 5
    w("## گام ۵ — دو بار اجرای دستی\n")
    w("این اسکریپت تا آخر کار **هیچ چیزی روی صفحه چاپ نمی‌کند** (همه را در فایل لاگ می‌نویسد) و ساختن و روشن کردن ممکن است چند دقیقه طول بکشد؛ شبیه گیر کردن است ولی گیر نکرده. **Ctrl+C نزنید** (وگرنه `exit 130` می‌گیرید). برای دیدن پیشرفت، در یک پنجره‌ی SSH دیگر `tail -f " + c.log + "` بزنید.\n")
    w(cmd(c.script, f"یک خط: `{S} deployed <شناسه‌ی commit>`. {c.d.get('app_fa', 'ربات')} یک بار ری‌استارت می‌شود. اگر خطی با `ERROR:` دید، همان خط را در جدول خطاها پیدا کنید."))
    w("همین دستور را **یک بار دیگر** بزنید:")
    w(cmd(c.script, f"یک خط: `{S} is already at <شناسه>; nothing to deploy`"))
    w(f"خروجیِ کامل (نصب کتابخانه‌ها، ساخت کانتینر و...) در `{c.log}` است: `tail -n 50 {c.log}`. **تا این گام بی‌خطا نشده، سراغ روش ۱ یا ۲ نروید**: GitHub Actions دقیقاً همین اسکریپت را اجرا می‌کند و همین خطاها را آن‌جا هم می‌گیرید.\n")

    # method 1
    w("## روش ۱ — GitHub Actions + SSH (پیشنهادی)\n")
    w(f"job `deploy` در `.github/workflows/{c.workflow_file}` همین مخزن هست و تا وقتی Secretهای `DEPLOY_*` را (بخش «ت») نسازید فقط یک هشدار زرد `auto-deploy is not configured` می‌دهد و کاری نمی‌کند. وقتی ساختید: بعد از هر پوش به `{B}`، اول تست‌ها اجرا می‌شوند و **فقط اگر سبز شدند** GitHub با SSH به سرور وصل می‌شود و اسکریپت گام ۳ را اجرا می‌کند. قبل از وصل شدن، خودِ Secretها هم بررسی می‌شوند و اگر یکی شکلِ اشتباه داشت، پیامِ دقیق می‌گوید کدام را درست کنید.\n")
    w("این کلید با کلید گام ۲ **فرق دارد**: کلید گام ۲ برای این است که سرور از GitHub کد بگیرد؛ کلید این بخش برای این است که GitHub وارد سرور شود.\n")
    w("**الف) ساخت کلید ورود GitHub به سرور** (روی سرور، با همان کاربر):")
    w(cmd(f'ssh-keygen -t ed25519 -f {c.gha_key} -N "" -C gha-{S}', "چند خط که با `Your identification has been saved in` شروع می‌شود. (اگر پرسید `Overwrite (y/n)?`: اگر Secret آن در GitHub هست و کار می‌کند `n`، وگرنه `y` و همه‌ی «الف» تا «ت» از نو.)"))
    w(cmd(f"printf 'restrict,command=\"%s\" %s\\n' \"$HOME/bin/deploy-{S}.sh\" \"$(cat {c.gha_key}.pub)\" >> ~/.ssh/authorized_keys", "هیچ چیزی چاپ نمی‌شود."))
    w(cmd("chmod 600 ~/.ssh/authorized_keys", "هیچ چیزی چاپ نمی‌شود."))
    w(cmd(f"grep -c 'gha-{S}$' ~/.ssh/authorized_keys", f"یک خط: `1`. اگر `2` یا بیشتر بود (این بخش را چند بار زده‌اید)، خط‌ها را با `sed -i '/gha-{S}$/d' ~/.ssh/authorized_keys` پاک کنید و دو دستور `printf` و `chmod` بالا را دوباره بزنید."))
    w("این کلید **فقط** همین اسکریپت را اجرا می‌کند (`command=`)؛ نه شِل می‌گیرد، نه پورت باز می‌کند، نه به پروژه‌ی دیگری دسترسی دارد (`restrict`).\n")
    w("**ب) آزمایش کلید روی خودِ سرور.** اگر با `root` وارد می‌شوید، اول ببینید SSH ورودِ `root` با کلید را اجازه می‌دهد:")
    w(cmd("sudo sshd -T | awk '/^permitrootlogin /{print $2; exit}'", "یک خط: `yes` یا `prohibit-password` یا `without-password`. اگر `no` بود، یا در `/etc/ssh/sshd_config` مقدار `PermitRootLogin prohibit-password` بگذارید و `sudo systemctl reload ssh` بزنید، یا همه‌ی گام‌ها را با یک کاربر معمولیِ دارای sudo انجام دهید."))
    w(cmd(f"ssh -i {c.gha_key} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -p \"$(sudo sshd -T | awk '/^port /{{print $2; exit}}')\" \"$(whoami)@127.0.0.1\"", f"یک خط: `{S} is already at <شناسه>; nothing to deploy` و ارتباط خودش بسته می‌شود. اگر رمز خواست یا `Permission denied (publickey)` داد، «الف» را دوباره بررسی کنید. اگر شِلِ سرور باز شد، خط `restrict,command=` ثبت نشده؛ `exit` بزنید و «الف» را دوباره بزنید."))
    w("**پ) جمع کردن مقدارها برای GitHub.** هر دستور زیر **فقط یک خط** چاپ می‌کند و همان یک خط مقدارِ یکی از Secretهاست. هر مقدار را **بلافاصله** در GitHub بچسبانید (بخش «ت») و بعد دستور بعدی را بزنید تا قاطی نشوند.\n")
    w("۱. برای `DEPLOY_HOST`:")
    w(cmd("curl -4 -s ifconfig.me; echo", "یک خط: IP سرور، مثل `203.0.113.10`."))
    w("۲. برای `DEPLOY_PORT`:")
    w(cmd("sudo sshd -T | awk '/^port /{print $2; exit}'", "یک خط: یک عدد، معمولاً `22`."))
    w("۳. برای `DEPLOY_USER`:")
    w(cmd("whoami", "یک خط: نام کاربر، مثل `root`."))
    w("۴. برای `DEPLOY_KNOWN_HOSTS`:")
    w(cmd("ssh-keyscan -t ed25519 -p \"$(sudo sshd -T | awk '/^port /{print $2; exit}')\" \"$(curl -4 -s ifconfig.me)\" 2>/dev/null", "یک خط که با IP سرور (یا اگر پورت ۲۲ نیست با `[IP]:پورت`) شروع و با `ssh-ed25519 AAAA...` ادامه پیدا می‌کند. اگر هیچ چیزی چاپ نکرد، SSH سرور از بیرون جواب نمی‌دهد (فایروال)؛ روش ۲ را ببینید. اگر می‌خواهید GitHub با دامنه وصل شود، به‌جای `$(curl -4 -s ifconfig.me)` همان دامنه را بگذارید و همان دامنه را در `DEPLOY_HOST` بنویسید."))
    w("۵. برای `DEPLOY_SSH_KEY`:")
    w(cmd(f"base64 -w0 {c.gha_key}; echo", "یک خط طولانی از حروف و عدد، بدون فاصله، که معمولاً با `LS0tLS1CRUdJTi` شروع می‌شود."))
    w(f"**ت) ثبت در GitHub:** این صفحه را باز کنید: {G}/settings/secrets/actions/new\n")
    w("برای هر ردیف یک بار: در **Name** نام را دقیقاً همین‌طور (حروف بزرگ، بدون فاصله) و در **Secret** خروجیِ یک‌خطیِ همان دستور را بچسبانید و **Add secret** بزنید. اگر Secretی با **دقیقاً** همین نام از قبل هست (مثلاً `DEPLOY_HOST` روش قدیمی)، به‌جای ساختن، روی مداد کنارش (Update) بزنید و مقدار تازه را بگذارید. ⚠️ `DEPLOY_SSH_KEY` یک Secret **تازه** است: کلید را در Secret قدیمیِ `DEPLOY_SSH_KEY_B64` نگذارید (اسمش شبیه است ولی خوانده نمی‌شود و خطای `old auto-deploy setup found` می‌دهد)؛ دکمه‌ی سبز **New repository secret** را بزنید.\n")
    w("| Name | مقدار | از کجا |\n|---|---|---|")
    w("| `DEPLOY_HOST` | IP یا دامنه‌ی سرور | دستور ۱ در «پ» |\n| `DEPLOY_PORT` | پورت SSH | دستور ۲ در «پ» |\n| `DEPLOY_USER` | نام کاربر سرور | دستور ۳ در «پ» |\n| `DEPLOY_KNOWN_HOSTS` | کلید شناسایی سرور (یک خط) | دستور ۴ در «پ» |\n| `DEPLOY_SSH_KEY` | کلید خصوصی به شکل یک‌خطی | دستور ۵ در «پ» |\n")
    w(f"نتیجه‌ی درست: در {G}/settings/secrets/actions زیر **Repository secrets** دقیقاً همین پنج نام دیده می‌شود. GitHub مقدار را دوباره نشان نمی‌دهد و این عادی است؛ برای اصلاح، روی مداد کنارش (Update) بزنید.\n")
    w(f"این نام‌ها فقط داخل همین مخزن معنی دارند؛ مخزن‌های دیگر Secretهای جدای خودشان را دارند. متغیر دیگری لازم نیست.\n")
    w(f"**ث) آزمایش:** این صفحه را باز کنید: {G}/actions/workflows/{c.workflow_file}\n")
    w(f"دکمه‌ی **Run workflow** ← Branch: `{B}` ← دکمه‌ی سبز **Run workflow**. چند ثانیه بعد صفحه را تازه کنید و روی اجرای جدید بزنید.\n")
    w(f"نتیجه‌ی درست: job تست و بعد `deploy` هر دو سبز (✓) می‌شوند و در `deploy` ← مرحله‌ی `Deploy to server over SSH` خط آخر `{S} deployed <شناسه>` یا `{S} is already at <شناسه>; nothing to deploy` است. هر دو یعنی موفق. هشدارِ زردِ `Node.js ... deprecated` بی‌خطر است. اگر قرمز شد، خطِ `::error::` یا خطِ `ERROR:` را در جدول خطاها پیدا کنید.\n")
    w("**ج) پاک کردن کلید خصوصی از سرور** (فقط **بعد از** سبز شدنِ «ث»؛ نسخه‌ی GitHub کافی است و کلید عمومی و خط `authorized_keys` می‌مانند):")
    w(cmd(f"rm {c.gha_key}", "هیچ چیزی چاپ نمی‌شود."))

    # method 2
    w("## روش ۲ — تایمر روی خودِ سرور (بدون کلید در GitHub)\n")
    w(f"سرور هر ۲ دقیقه `git fetch` می‌زند و فقط اگر commit جدیدی روی `{B}` بود، مستقر می‌کند. ⚠️ این روش منتظر تست‌های GitHub **نمی‌ماند**. این‌ها را با **همان کاربرِ صاحبِ پروژه** (نه بعد از `sudo -i`) و عیناً بزنید؛ `$USER` و `$HOME` خودکار پر می‌شوند.\n")
    w("**۱. فایل سرویس:**")
    w(heredoc(f"sudo tee /etc/systemd/system/deploy-{S}.service >/dev/null <<EOF\n[Unit]\nDescription=Auto-deploy {S} from GitHub {B}\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nType=oneshot\nUser=$USER\nExecStart=$HOME/bin/deploy-{S}.sh\nTimeoutStartSec=1800\nEOF"))
    w("**۲. فایل تایمر:**")
    w(heredoc(f"sudo tee /etc/systemd/system/deploy-{S}.timer >/dev/null <<'EOF'\n[Unit]\nDescription=Check GitHub for new {S} commits every 2 minutes\n\n[Timer]\nOnBootSec=2min\nOnUnitInactiveSec=2min\n\n[Install]\nWantedBy=timers.target\nEOF"))
    w("**۳.**")
    w(cmd("sudo systemctl daemon-reload", "هیچ چیزی چاپ نمی‌شود."))
    w("**۴.**")
    w(cmd(f"sudo systemctl enable --now deploy-{S}.timer", f"یک خط `Created symlink ... deploy-{S}.timer ...` (بار دوم چیزی چاپ نمی‌کند)."))
    w("**۵. بررسی:**")
    w(cmd(f"grep -E '^(User|ExecStart)=' /etc/systemd/system/deploy-{S}.service", f"دو خط: `User=` با نام کاربر شما (نه خالی) و `ExecStart=` با مسیر `.../bin/deploy-{S}.sh` (برای `root`: `/root/bin/...`)."))
    w(cmd(f"systemctl list-timers deploy-{S}.timer --no-pager", f"یک ردیف با `deploy-{S}.timer` و زمان اجرای بعدی (`NEXT`)."))
    w(cmd(f"sudo journalctl -u deploy-{S} -n 20 --no-pager", "بعد از حداکثر ۲ دقیقه، خط `nothing to deploy` یا `deployed <شناسه>`."))

    # final verification
    w("## تأیید نهایی\n")
    w(f"بعد از یک پوش آزمایشی به `{B}` (یا Run workflow)، روی سرور این دستورها را جدا بزنید:\n")
    w(cmd(f"git -C {D} log --oneline -1", f"یک خط که شناسه‌ی اولش با آخرین commit در {G}/commits/{B} یکی است."))
    w(cmd(f"cat {D}/.git/deployed-{S}", "شناسه‌ی کامل همان commit (یعنی اسکریپت آن را کامل مستقر کرده)."))
    for i, v in enumerate(c.variants):
        for item in v.get("verify", []):
            pre = f"(فقط نمونه‌ی {letters[i]}) " if multi else ""
            w(cmd(item["cmd"], pre + item["expect"]))
    if c.d.get("real_check"):
        w(f"{c.d['real_check']}\n")

    # pause / rollback
    w("## خاموش کردن موقت و برگشت به نسخه‌ی قبل\n")
    w("| کار | روش ۱ | روش ۲ |\n|---|---|---|")
    w(f"| خاموش موقت | {G}/settings/variables/actions/new ← Name: `DEPLOY_ENABLED`، Value: `false` | `sudo systemctl disable --now deploy-{S}.timer` |")
    w(f"| روشن دوباره | Variable `DEPLOY_ENABLED` را حذف کنید | `sudo systemctl enable --now deploy-{S}.timer` |\n")
    w(f"**برگشت به نسخه‌ی قبل:** راه درست این است که تغییرِ خراب را در GitHub برگردانید (دکمه‌ی **Revert** در صفحه‌ی Pull Request، یا `git revert <شناسه>` و پوش)؛ همان برگشت هم خودکار مستقر می‌شود. اگر روی سرور دستی برمی‌گردید{(' (' + c.link('update') + ')') if c.pages.get('update') else ''}، **اول** استقرار خودکار را خاموش کنید؛ وگرنه اسکریپت با `checked-out branch is 'HEAD'` متوقف می‌شود (عمداً). بعد از درست شدن برنچ در GitHub، روی سرور `git checkout {B}` بزنید و دوباره روشنش کنید.\n")

    legacy(c, w)

    # other projects
    w("## اضافه کردن پروژه‌ی دیگری به همین سرور\n")
    w("- برای آن پروژه صفحه‌ی استقرار خودکارِ **خودِ آن مخزن** را دنبال کنید؛ همه‌ی نام‌های آن (alias، کلیدها، اسکریپت، sudoers، تایمر) با این پروژه فرق دارد.")
    w("- `git remote set-url` را فقط در پوشه‌ی **همان** پروژه بزنید (اول `pwd`).")
    w("- کلید عمومیِ این پروژه را به مخزن دیگری ندهید (GitHub قبول نمی‌کند: `Key is already in use`).")
    w("- بعد از راه‌اندازیِ پروژه‌ی جدید، این پروژه را هم یک بار بیازمایید:\n")
    w(cmd(f"ssh -T git@{c.alias}", hi))

    errors(c, w, multi)
    if c.pages.get("next"):
        w(f"بعدی: {c.link('next')}\n")
    return "\n".join(out).rstrip() + "\n"


def legacy(c: Cfg, w) -> None:
    lg = c.d.get("legacy")
    if not lg:
        return
    S, G = c.slug, c.gh
    w("## برچیدن راه‌اندازی قدیمی\n")
    w(f"این پروژه قبلاً روش دیگری برای استقرار خودکار داشت ({lg['summary']}). آن روش با workflow جدید دیگر اجرا نمی‌شود. **فقط بعد از** اینکه «تأیید نهایی» درست بود، باقی‌مانده‌هایش را پاک کنید:\n")
    for item in lg.get("server", []):
        w(f"{item['why']}")
        w(cmd(item["cmd"], item["expect"]))
    if lg.get("key_comment"):
        k = lg["key_comment"]
        w(f"کلید قدیمیِ ورود GitHub به سرور (توضیح `{k}`) دسترسیِ کامل به سرور داشت. اول ببینید چند خط از آن هست:")
        w(cmd(f"grep -c '{k}$' ~/.ssh/authorized_keys", f"یک عدد. ⚠️ این کلید ممکن است برای پروژه‌های دیگرِ همین سرور هم استفاده شده باشد؛ فقط وقتی پاکش کنید که **همه‌ی** پروژه‌های این سرور به روش جدید آمده باشند. آن وقت: `sed -i '/{k}$/d' ~/.ssh/authorized_keys`."))
    if lg.get("secrets"):
        names = "، ".join(f"`{s}`" for s in lg["secrets"])
        w(f"در GitHub: {G}/settings/secrets/actions را باز کنید و این Secretهای قدیمی را با آیکون سطل زباله پاک کنید: {names}.\n")
        w("نتیجه‌ی درست: زیر **Repository secrets** فقط پنج Secret جدیدِ `DEPLOY_*` (و Secretهای دیگری که این صفحه نام نبرده) می‌ماند.\n")
    for note in lg.get("notes", []):
        w(f"- {note}")
    if lg.get("notes"):
        w("")


def errors(c: Cfg, w, multi: bool) -> None:
    S, G, R = c.slug, c.gh, c.repo
    acc = c.link("github_access", "—")
    logs = c.link("logs", "—")
    w("## جدول خطاها\n")
    w(f"خطا را کجا ببینید: روش ۱ ← {G}/actions ← آخرین اجرا ← job `deploy` ← مرحله‌ی `Deploy to server over SSH`؛ روش ۲ ← `sudo journalctl -u deploy-{S} -n 50 --no-pager`؛ همیشه ← `tail -n 50 {c.log}`.\n")
    T = "| نشانه | علت محتمل | راه‌حل | صفحه |\n|---|---|---|---|"
    w("### هنگام راه‌اندازی روی سرور (گام ۱ تا ۵)\n")
    w(T)
    rows = [
        ("`cd: too many arguments`، `command not found` یا `syntax error` عجیب", "متن فارسی یا کامنت وارد خط کد شده، بخشی از بلوک کپی شده، یا چند بلوک با هم کپی شده", f"قانون‌های طلایی ۱ و ۳؛ اگر اسکریپت ساخته شده: `rm {c.script}` و گام ۳ از اول", "—"),
        (f"`Permission denied (publickey)` هنگام `ssh -T`، `git fetch` یا اجرای اسکریپت", "کلید عمومیِ ۲-۴ در Deploy keys **همین** مخزن نیست (یا در مخزن دیگری است، یا ناقص کپی شده)", f"{G}/settings/keys ؛ ۲-۴ و ۲-۵ دوباره؛ تا ۲-۸ «Hi ...» نگفته جلو نروید", acc),
        ("`Key is already in use` هنگام Add key", "همین کلید قبلاً به مخزن دیگری داده شده", "کلید را پاک و تازه بسازید (۲-۳)", "—"),
        (f"`Could not resolve hostname {c.alias}`", "بلوک alias در `~/.ssh/config` نیست یا با کاربر دیگری ساخته شده", "۲-۶ و ۲-۷ با همان کاربر", "—"),
        ("`Bad owner or permissions on ~/.ssh/config`", "سطح دسترسی فایل باز است", "`chmod 600 ~/.ssh/config`", "—"),
        ("`Repository not found` هنگام `git fetch`", "remote به مخزن دیگری اشاره می‌کند یا یک بلوک عمومیِ `Host github.com` کلیدِ پروژه‌ی دیگری را می‌دهد", f"`git remote get-url origin` و `grep -A4 '^Host {c.alias}' ~/.ssh/config` را با گام ۲ مقایسه کنید", acc),
        (f"`ERROR: origin is '...' but {S} expects '...'`", "remote هنوز آدرس قدیمیِ `git@github.com:` یا `https://` است، یا هنگام راه‌اندازی پروژه‌ی دیگری عوض شده", "۲-۹ و ۲-۱۰", acc),
        ("`fatal: detected dubious ownership in repository`", "پوشه‌ی پروژه مالِ کاربر دیگری است", f"همه‌ی گام‌ها را با صاحبِ پوشه بزنید (`stat -c %U {c.dir}` نامش را نشان می‌دهد)", "—"),
        (f"`ERROR: checked-out branch is 'HEAD', expected '{c.branch}'`", "برای برگشت دستی `git checkout <شناسه>` زده‌اید", f"بخش «خاموش کردن موقت و برگشت»؛ بعد `git checkout {c.branch}`", "—"),
        ("`ERROR: tracked files were changed on the server`", "فایلی از پروژه روی سرور دستی ویرایش شده (اسکریپت عمداً چیزی را پاک نمی‌کند)", "`git status` و `git diff`؛ اگر تغییر لازم نیست `git checkout -- <فایل>`؛ اگر لازم است، آن را در GitHub commit کنید", "—"),
        ("`fatal: Not possible to fast-forward, aborting.`", "تاریخچه‌ی برنچ در GitHub بازنویسی شده (force-push) یا روی سرور commit محلی زده‌اید", f"`git status` و `git log --oneline -5 origin/{c.branch}`؛ فقط اگر مطمئنید نسخه‌ی سرور چیز لازمی ندارد: `git reset --hard origin/{c.branch}`", "—"),
        ("`sudo: a password is required`", "فایل sudoers ساخته نشده، با کاربر دیگری ساخته شده، پوشه‌ی پروژه جابه‌جا شده، یا دستورِ اسکریپت با sudoers یکی نیست", "گام ۴ را در پوشه‌ی فعلی پروژه و با همان کاربر دوباره بزنید", "—"),
        (f"`ERROR: another deploy of {S} is still running`", "استقرار قبلی بیش از ۱۵ دقیقه طول کشیده (pip یا Docker گیر کرده)", f"`tail -n 50 {c.log}` و لاگ سرویس", logs),
        ("`Process exited with status 127` یا `command not found` برای `pip`/`alembic` در لاگ", "برنامه در مسیری نصب شده که در اتصال غیرتعاملی پیدا نمی‌شود", "اسکریپت استاندارد `~/.local/bin` را خودش به PATH اضافه می‌کند؛ اگر اسکریپت قدیمی است، گام ۳ را از نو بزنید", "—"),
        ("`ERROR: service ... is not active after deploy` یا `ERROR: container ... is not running` یا `health check failed`", "کد جدید هنگام شروع خطا داد", "لاگ سرویس یا کانتینر (دستورِ داخلِ همان پیام)؛ برگشت: بخش «خاموش کردن موقت و برگشت»", logs),
        (f"`No such file or directory` برای `deploy-{S}.sh`", "اسکریپت ساخته نشده، یا `DEPLOY_USER` با کاربرِ سازنده‌ی اسکریپت فرق دارد", f"`ls -l {c.script}` با همان کاربر `DEPLOY_USER`", "—"),
    ]
    for r in rows:
        w("| " + " | ".join(r) + " |")
    w("")
    w("### در GitHub Actions (روش ۱)\n")
    w(T)
    rows = [
        ("job `deploy` خاکستری/Skipped است", f"تست‌ها قرمز شده‌اند، پوش یا Run workflow روی برنچی غیر از `{c.branch}` بوده، یا Variable `DEPLOY_ENABLED` مقدار `false` دارد", f"اول تست‌ها را درست کنید؛ Branch را `{c.branch}` بگذارید؛ Variable را حذف کنید", "—"),
        ("job `deploy` سبز با هشدار زرد `auto-deploy is not configured` و سرور به‌روز نشد", "هیچ Secretِ `DEPLOY_*` دیده نمی‌شود: در تب Variables یا Environment ساخته شده‌اند، یا در مخزن دیگری", "روش ۱ ← «ت» در **Repository secrets**", "—"),
        ("در لاگ `appleboy/ssh-action`، `getKeyFile error: ssh: no key found` یا مسیر یک اسکریپت قدیمی (مثل `deploy.sh`) دیده می‌شود", f"workflowِ برنچ `{c.branch}` هنوز نسخه‌ی قدیمی است: PRِ این صفحه هنوز در `{c.branch}` merge نشده، یا یک اجرای قدیمی را با Re-run دوباره اجرا کرده‌اید (Re-run همان workflow قدیمی را اجرا می‌کند)", f"اول PR را در `{c.branch}` merge کنید؛ بعد از روش ۱ ← «ث» یک اجرای **تازه** با Run workflow بزنید، نه Re-run", "—"),
        ("`::error::old auto-deploy setup found (secret DEPLOY_SSH_KEY_B64)`", "Secret قدیمی `DEPLOY_SSH_KEY_B64` هست ولی Secret جدید `DEPLOY_SSH_KEY` نیست (یا نساخته‌اید، یا کلید جدید را اشتباهی در همان `DEPLOY_SSH_KEY_B64` گذاشته‌اید). معمولاً بعد از عوض کردن برنچ استقرار هم اولین بار همین دیده می‌شود", "از اول شروع نکنید: در صفحه‌ی Secrets ببینید پنج نام روش ۱ ← «ت» هست؛ هر کدام نیست با **New repository secret** بسازید (اگر کلید خصوصی را از سرور پاک کرده‌اید، روش ۱ ← «الف» را دوباره بزنید)؛ بعد `DEPLOY_SSH_KEY_B64` را پاک کنید و Run workflow", "—"),
        ("`::error::missing repository secrets: ...`", "فقط بعضی Secretها ساخته شده یا نامشان اشتباه است", "Secretهای نام‌برده را دقیقاً با همان نام بسازید", "—"),
        ("`secret DEPLOY_HOST must be only the server IP or domain` یا `hostname contains invalid characters`", "در `DEPLOY_HOST` چیزی غیر از IP/دامنه هست (`http://`، `user@`، `:22`، خطِ `root@...#`)", "فقط خروجیِ دستور ۱ «پ»", "—"),
        ("`secret DEPLOY_PORT must be only a number`", "در `DEPLOY_PORT` چیزی غیر از عدد هست", "فقط خروجیِ دستور ۲ «پ»", "—"),
        ("`secret DEPLOY_SSH_KEY holds a PUBLIC key`", "محتوای `.pub` به‌جای کلید خصوصی گذاشته شده", "فقط خروجیِ دستور ۵ «پ»", "—"),
        ("`DEPLOY_SSH_KEY is not a valid private key`، `error in libcrypto`، `ssh: no key found` یا `base64: invalid input`", "Secret ناقص کپی شده یا چیز دیگری (مثلاً خطِ `root@...#`) همراهش کپی شده", f"Secret را با خروجیِ یک‌خطیِ دستور ۵ «پ» به‌روز کنید؛ اگر کلید را از سرور پاک کرده‌اید: `sed -i '/gha-{S}$/d' ~/.ssh/authorized_keys` و روش ۱ «الف» تا «ت» از نو", "—"),
        ("`secret DEPLOY_KNOWN_HOSTS has no line for ...` یا `Host key verification failed`", "`DEPLOY_KNOWN_HOSTS` با `DEPLOY_HOST`/`DEPLOY_PORT` نمی‌خواند (یکی IP و دیگری دامنه، پورت متفاوت) یا سرور دوباره نصب شده", "دستور ۴ «پ» را با همان IP/دامنه و پورت دوباره بزنید و Secret را به‌روز کنید", c.link("move_server", "—")),
        ("`Permission denied (publickey)` برای کاربرِ سرور (مثلاً `root@...`)", "خط `authorized_keys` ثبت نشده، `DEPLOY_USER` با کاربرِ «الف» فرق دارد، `PermitRootLogin no` است، یا `DEPLOY_SSH_KEY` مالِ کلید دیگری است", "روش ۱ ← «الف» و «ب» باید روی سرور جواب درست بدهند", "—"),
        ("`git@github.com: Permission denied (publickey)` و `exit code 128`", "اتصال GitHub به سرور درست است ولی خودِ سرور نمی‌تواند کد را بگیرد: گام ۲ کامل نشده", "گام ۲ تا ۲-۸ «Hi ...» بگوید و گام ۵ بی‌خطا شود؛ بعد دوباره Run workflow", acc),
        ("`Connection timed out` یا `Connection refused`", "پورت SSH از اینترنت بسته است، فایروال فقط IPهای خاص را راه می‌دهد، یا `DEPLOY_PORT` اشتباه است", "پورت را باز کنید یا روش ۲", c.link("security", "—")),
        ("مرحله‌ی SSH مدت طولانی زرد می‌ماند و بعد با timeout تمام می‌شود", "اسکریپتِ قدیمی خروجی را مستقیم به SSH می‌فرستاد یا کانتینر کانال را باز نگه می‌داشت", f"گام ۳ را با اسکریپت استاندارد از نو بزنید (خروجی به `{c.log}` می‌رود)؛ اجرای گیرکرده را در Actions با **Cancel workflow** ببندید", "—"),
        ("اجرا موفق است ولی رفتار برنامه عوض نشده یا هر پیام دو بار جواب داده می‌شود", "یک نسخه‌ی قدیمی (سرویس یا کانتینر دیگری با همان توکن) هنوز روشن است، یا سرویس ری‌استارت نشده", "بخش «برچیدن راه‌اندازی قدیمی» و «تأیید نهایی»", logs),
    ]
    for r in rows:
        w("| " + " | ".join(r) + " |")
    w("")
    w("### در تایمر (روش ۲)\n")
    w(T)
    rows = [
        ("تایمر در `list-timers` نیست", "`enable --now` زده نشده یا فایل‌ها ساخته نشده‌اند", "روش ۲ را دوباره بزنید", "—"),
        ("`status=217/USER` در لاگ", "خط `User=` خالی است (فایل با `sudo -i` یا کاربر دیگری ساخته شده)", "روش ۲ را با همان کاربرِ صاحبِ پروژه دوباره بزنید", "—"),
        ("`status=203/EXEC` در لاگ", "مسیر `ExecStart` با جای واقعیِ اسکریپت نمی‌خواند", f"`grep ExecStart /etc/systemd/system/deploy-{S}.service` و `ls -l {c.script}`", "—"),
    ]
    for r in rows:
        w("| " + " | ".join(r) + " |")
    w("")


# ---------------------------------------------------------------- main
def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        sys.exit(__doc__)
    cfg_path = pathlib.Path(args[0])
    c = Cfg(json.loads(cfg_path.read_text(encoding="utf-8")), pathlib.Path.cwd())
    text = page(c)
    if "--stdout" in sys.argv:
        sys.stdout.write(text)
        return
    out = c.root / c.d["help_page"]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding="utf-8")
    write_workflow(c)
    print(f"wrote {out} and the deploy job in {c.d['workflow']}")


if __name__ == "__main__":
    main()
