# SECURITY

## Critical Controls

### Secrets
- `.env` is never committed.
- Secrets are injected through environment/secret manager.
- Tokens are never written to logs/audit metadata.
- Rubika `bot_token_ref` must resolve through a secret store in production.

### Tenant Isolation
- All workspace access starts from `TenantContext`.
- Never accept raw workspace IDs as the sole authorization source.
- Add cross-tenant negative tests for every repository/service.

### RBAC
Separate:
- Platform roles
- Workspace roles

Permission strings are granular (`resource.action`).

### 2FA
Bot-side TOTP exists. API-side sensitive actions must not assume that a valid JWT equals a verified second factor. Add a short-lived step-up claim/session.

### Webhook
- HTTPS
- Telegram secret header
- rate limiting
- bounded body handling
- no expensive work in request handler

### Rate Limiting
Rate limits must be:
- tenant-aware
- user-aware
- operation-aware
- distributed in production

### Destructive Operations
Workspace purge, admin removal, subscription cancellation and credential changes require:
- permission
- audit
- idempotency
- explicit state transition
- concurrency protection

### Logging
Do log:
- request/job ID
- workspace ID where safe
- operation
- duration
- outcome

Do not log:
- bot tokens
- API secrets
- passwords
- TOTP secrets
- authorization headers
