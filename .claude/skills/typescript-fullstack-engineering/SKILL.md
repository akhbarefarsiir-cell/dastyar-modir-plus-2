---
name: typescript-fullstack-engineering
description: Conventions for writing TypeScript, Express, React, storage adapters, security safeguards, and Node 22 tests in Dastyar Modir Plus.
---

# TypeScript Full-Stack Engineering Conventions

## Runtime & Module Format
- Node.js 22 with `"type": "module"` (ESM). Use `.js` extensions in relative imports inside `src/`.
- Server build: `tsc -p tsconfig.server.json` -> `dist/server/`.
- Client build: `vite build`.
- Type-check: `npm run lint` (`tsc -p tsconfig.json --noEmit`).
- Tests: `npm test` (`node --test tests/*.test.mjs` against compiled `dist/server/`).

## Security Baseline
- Never store plaintext API tokens or bot tokens in JSON files on disk; use `encryptSecret` / `decryptSecret` from `src/core/crypto.ts` with a versioned prefix (`enc:v1:`).
- Use `checkRateLimit` from `src/core/rateLimit.ts` instead of process-local `Map` structures for abuse-sensitive routes.
- Use `validateSafeHttpUrl` and `validateProxyUrl` from `src/core/network.ts` for any user-supplied URL or proxy endpoint.
- Use `safeEqual` for secret/token comparison and `sha256Hex` for one-time codes and recovery codes.
- Redact secrets in backups via `exportSanitizedSnapshot` from `src/core/persistence.ts`.

## Storage Portability
- Modules read/write via `readNamespace`, `writeNamespace`, and `deleteNamespace` in `src/core/persistence.ts`.
- Never hardcode `fs.writeFileSync` directly inside new feature modules; use the adapter layer (`STORAGE_DRIVER=file|memory`).
