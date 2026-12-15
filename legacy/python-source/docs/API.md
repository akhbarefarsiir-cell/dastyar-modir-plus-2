# API Contract

## Surfaces

- `/platform/*` — Platform Admin
- `/workspace/*` — Workspace-scoped API
- `/bot/*` — Telegram webhook/internal bot surface
- `/worker/*` — worker/control surface

## Authentication

Workspace API:
```text
Authorization: Bearer <JWT>
scope=workspace
sub=user_id
workspace_id=<authorized workspace>
```

Platform API:
```text
Authorization: Bearer <JWT>
scope=platform
sub=platform_admin_id
```

## Rules

1. Never trust `workspace_id` from a request as authorization.
2. Resolve user/admin from verified token.
3. Check active membership/admin state.
4. Check permission.
5. For sensitive Platform Admin operations, enforce 2FA step-up.
6. Never return secrets.
7. Use structured error responses.

## Error Shape

```json
{
  "error": {
    "code": "PERMISSION_DENIED",
    "message": "Access denied",
    "request_id": "..."
  }
}
```

## Webhook

Telegram webhook must require the configured secret token and HTTPS in production. The webhook handler should be thin: validate → feed update → return.

Polling and webhook are deployment modes; production must select one deliberately rather than running both.
