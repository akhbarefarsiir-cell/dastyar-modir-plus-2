# Security
Inspect as relevant: authentication · authorization · secrets · input validation · injection · unsafe file/network operations · dependency vulnerabilities · sensitive logging · excessive privileges · webhook validation · admin access.
Never implement credential theft, unauthorized access, stealth, malicious persistence or safety bypasses.

Rules while implementing:
- Authorization is enforced in the handler/route and tested for the denied case.
- Admin/superadmin checks use server-side identity, never client-supplied fields.
- Parameterized queries only; no shell strings from user input (use argument lists).
- Validate + normalize file paths; guard against SSRF for user-supplied URLs.
- Webhooks: verify secret/signature (Telegram webhooks: secret-token header).
- Secrets come from env/secret stores, are masked in output, and stay out of git, logs and third-party backups.
- Run dependency vulnerability check + secret scan when tools exist (`prod-safety`); personal data → `privacy`.
