# Deployment — Docker, systemd, CI/CD, release, rollback
Before: tests green · `git status` clean for a release · backup of data/config/session taken · rollback path written down · stop conditions checked (`stop`: production changes need explicit approval).
Deploy with the project's own method (inspect it; do not invent): Docker + systemd/NSSM (`runtime`), CI/CD (GitHub Actions + SSH, or a timer on the server). Every server-deployed project gets its own project-specific auto-deploy, generated with `deploy-cicd` (same format in every project; never hand-written).
Verify for real: service status, logs read, health check, one real user-level action (for a bot, a real reply). A successful build or "service started" is NOT proof.
Rollback plan ready, with exact commands.
Docs: update deployment instructions, required env vars, health/verification and rollback guidance, README/help (`docs-contract`).
