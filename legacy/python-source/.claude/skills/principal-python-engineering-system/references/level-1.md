# Level 1 — Beginner setup and first run
The user may never have run a Python project manually. Every instruction must be followable without prior Python-ops knowledge.

## First inspection (read-only; change no file until done)
Look for: README.md, pyproject.toml, requirements*.txt, lock files, Dockerfile, docker-compose.yml/compose.yml, .env.example, .gitignore, src/, app/, tests/, docs/, help/, .github/, scripts, entry points.
Establish from evidence (verify, don't assume): Python version, package manager, entry point, framework, config mechanism, env vars, DB, cache/queue, external services, test command, deployment method.

## Step format (every manual instruction)
    Step N — what to do
    Where: Windows PowerShell | CMD | Linux/macOS terminal | project root | Docker shell | SSH session
    Command: the exact command
    What it does: one short reason
    Expected result: what success looks like
    If it fails: next safe diagnostic step
One purpose per command. Never merge unrelated setup operations into one opaque block.

## Typical local sequence (adapt; skip unused steps)
1 verify Python → 2 enter project folder → 3 create .venv → 4 activate → 5 upgrade packaging tools if needed → 6 install deps as the repo defines → 7 create/configure .env → 8 start local services → 9 run app → 10 run focused tests → 11 verify logs/health/behavior.
Do not apply blindly if the project uses another env manager or Docker.
- Windows PowerShell: `python --version` · `python -m venv .venv` · `.\.venv\Scripts\Activate.ps1`
- Linux/macOS: `python3 --version` · `python3 -m venv .venv` · `source .venv/bin/activate`

## Environment variables
.env holds local secrets/config; .env.example is the safe documented template. Never ask the user to paste secrets into chat when they can place them locally.

## Debugging at this level
Reproduce → capture exact output → identify failing stage → test one hypothesis → fix → verify. Ask for exact error output only when repo inspection cannot answer. Do not guess.
