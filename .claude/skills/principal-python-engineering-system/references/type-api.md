# Project type: Web API (endpoints, REST/GraphQL, webhooks)
Inspect only what exists: framework (FastAPI, Flask, Django, aiohttp…), entry point, routers/views, auth, models/migrations, settings, background jobs, Dockerfile/compose, tests.

Must have: input validation · auth on protected routes · consistent errors · health endpoint · structured logs with request id · timeouts on outgoing calls · migrations for schema changes · explicit CORS/host settings · OpenAPI when the framework provides it.

API design:
- Resource-oriented names, consistent casing; correct verbs + status codes (201 create, 204 empty, 400 validation, 401/403 auth, 404, 409 conflict, 422, 429).
- Validate every input with a schema; reject unknown/oversized input; one error format (code, message, details, request id).
- Pagination + limits on every list endpoint; stable ordering.
- Idempotency for retried writes (idempotency key or natural key).
- Auth on every route, tested for the denied case.
- Versioning + backward compatibility: never break clients silently; document deprecations.
- Webhooks: verify signature/secret, respond quickly, process asynchronously, deduplicate deliveries.
- Keep generated docs (OpenAPI) in sync; add the endpoint list to the help pages and the UI/interface-structure page (API consumers are the "users").

Verify: start the app; call health + each changed route with success, invalid-input, unauthorized and not-found cases; run tests; read logs; show the responses.
