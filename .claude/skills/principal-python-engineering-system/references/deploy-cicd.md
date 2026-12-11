# Auto-deploy (push → pull + restart) — the one fixed standard
Mandatory for every project deployed to a server. Several projects share one server, so every name is project-specific; and every project's page and workflow have the SAME format, because each hand-written variant ended in bugs. Never hand-write or hand-edit the CI/CD help page or the deploy job: generate them.

## 1 How (the only allowed way)
1. Inspect the project (install method: `install.sh`/systemd units/venv or `--user` pip/Docker compose files; service names; health endpoint; default branch; existing help page name; test job). Never invent a path or unit name — take it from the repo's own install docs/scripts.
2. Write `deploy/cicd.json` in the project (schema: `assets/deploy-cicd/example-cicd.json`).
3. From the project root: `python .claude/skills/principal-python-engineering-system/assets/deploy-cicd/render.py deploy/cicd.json` — writes the whole help page and the deploy job between `# >>> deploy-cicd` / `# <<< deploy-cicd` in the workflow (appended if no markers; whole file from `workflow_header` if the file does not exist).
4. `python …/assets/deploy-cicd/check.py deploy/cicd.json` must print `OK`. It enforces the user's three rules (below), the section order, `bash -n` of every script the page creates, and the workflow job.
5. Update the help index/README row in the same change (`help-rules`). If the page number changes, add the old→new row.
6. Give the user a review guide in Persian shaped like `assets/deploy-cicd/reference/review-guide.md` (three rules + check.py output, step-by-step table of what to look for, what changed vs the old page).
**Approved reference (user-confirmed 2026-10-07):** `assets/deploy-cicd/reference/` — `page.md` (full page), `cicd.json`, `deploy-job.yml`, `review-guide.md`. Every project's page, job and report must match it in sections, order, wording style and format; only names, paths and install steps differ. Open `page.md` when unsure how something is written.
To change the standard itself: edit render.py/check.py in the skill repository only, re-render `reference/page.md` (validate.py fails if it drifts) and show the user the new reference, then re-render every project.

## 2 The user's three rules (non-negotiable, checked by check.py)
- **Own addresses only**: every URL is `https://github.com/<owner>/<repo>/…` of THIS repo; alias `github.com-<slug>`; key, script, log, sudoers, timer, lock and marker all carry `<slug>`. No `<username>`/`your-server-ip` placeholders; the only placeholder is `/path/to/<repo>`, replaced by the page's own `sed` step.
- **One command per code block**: no `&&`, `||` or `;` (except a trailing `; echo`); heredoc blocks that create a file are the only multi-line blocks. No Persian text on code lines.
- **Result right after each block**: the next line starts with `نتیجه‌ی درست:` and states the exact output ("هیچ چیزی چاپ نمی‌شود" counts) and what to do if it differs.

## 3 What the standard contains (do not re-decide)
Fixed page sections: overview table → golden rules → project names table → prerequisites → which method → step 1 folder/branch → step 2 deploy key + alias FIRST (`ssh -T` must print `Hi <owner>/<repo>!`) → step 3 script → step 4 sudoers (exact commands only, `visudo -cf`) → step 5 run twice (`deployed <sha>`, then `nothing to deploy`) → method 1 GitHub Actions (restricted `command=` key, five Repository secrets each from a one-line command, Run workflow, then delete the private key) → method 2 systemd timer → final verification → pause/rollback → removal of the old setup (when `legacy` is set) → adding another project → error tables (server, Actions, timer).
Deploy script: lock (`flock`, fd closed for child steps), remote guard, branch guard, refuses dirty tracked files, `fetch` + `merge --ff-only` only, marker so a failed install retries, `~/.local/bin` on PATH, all output to `~/deploy-<slug>.log` and only one summary line back (stdin/stdout/stderr detached so no child can hold the SSH channel), per-variant checks (units active, compose services running, health URL with port read from `.env`).
Workflow job: `needs: <test job>`, push or `workflow_dispatch` on the project's deploy branch, `DEPLOY_ENABLED=false` pauses, `concurrency: deploy-<slug>`, `timeout-minutes: 30`, secret validation with precise `::error::`, old `DEPLOY_SSH_KEY_B64` setup reported as an error (never silent), plain `ssh` with `StrictHostKeyChecking=yes`.

## 4 Forbidden (each caused a real failure in one of the user's repositories)
- `appleboy/ssh-action` and the key file `chmod 644` it needs; `DEPLOY_SSH_KEY_B64` + no `known_hosts` (no host verification).
- A deploy key or alias shared between projects, or a global `Host github.com` block (`Repository not found`, wrong repo pulled).
- `git reset --hard`, `git stash` or `git clean` in a deploy (silently destroys server edits); cloning with `GITHUB_TOKEN` over HTTPS.
- Fixed script paths outside home chosen per project (`/home/<x>/deploy.sh`), placeholders the user must edit by hand (`cd /path/to/...` left unreplaced → `No such file or directory`, text on the `cd` line → `too many arguments`).
- Full `NOPASSWD: ALL` sudo; an unrestricted key in `authorized_keys`.
- Streaming build/log output through the SSH session (Actions stuck yellow for 30 min); children inheriting the SSH fds or the lock fd.
- Slow optional steps (model warm-up, swap creation, installing Docker) inside the deploy; they belong in the install page.
- App secrets (bot token, API keys) passed through the deploy workflow; they live in the server `.env` or the UI (`config-ui`).
- A webhook listener or cron job as the auto-deploy method (use method 1, or the timer of method 2).
- Two running instances after a method change (old systemd unit + new container → every message answered twice): the page's legacy section disables the old ones.
- Real setup lessons: `git checkout <branch>` before the deploy key exists (old branch + https remote → `pathspec did not match`; switch in step 2-11); a new key pasted into the old `DEPLOY_SSH_KEY_B64` instead of a new `DEPLOY_SSH_KEY`; Ctrl+C on the silent manual deploy (`exit 130`); several units in one `systemctl disable` (a missing one aborts the rest; `check.py` rejects it).

## 5 Writing rules for anything else about deploy
Same three rules apply to every other server command in help pages (`level-1` step format). Values the user copies come from commands that print exactly ONE line; say "copy that line only". Never ask for a private key in chat; if one is pasted, tell the user to discard it and make a new one. Give direct GitHub URLs (deploy keys, secrets, workflow page); note that `~` is `/root` for root.
