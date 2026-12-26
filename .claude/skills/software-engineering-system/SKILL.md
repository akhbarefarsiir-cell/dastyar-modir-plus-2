---
name: software-engineering-system
description: Workflow and architectural discipline for making safe, modular, verified changes to Dastyar Modir Plus (TypeScript / Node.js / React).
---

# Software Engineering System (Dastyar Modir Plus)

## Core Principles
1. **Verify Before Assuming**: Measure real files, check real exports, and never rely on stale docs from the legacy Python version.
2. **Modular Boundaries**:
   - Shared platform utilities belong in `src/core/`.
   - Feature modules belong in `src/modules/<feature>/` and register via `src/modules/index.ts`.
   - Storage access MUST go through `src/core/persistence.ts` (`storageAdapter`) so the backend remains portable across file, memory, PostgreSQL, MySQL, or SQLite.
3. **Incremental Refactoring**: Never rewrite giant runtime/UI files in one turn. Plan small, testable extractions and document them in `docs/ENGINEERING_AUDIT.md`.
4. **Honest Verification**: Always run `npm run lint`, `npm run build`, and `npm test` after substantive changes. Never claim tests passed unless actually executed with exit code `0`.
5. **Preserve Legacy Assets**: Do not delete legacy Python files or old skills unless explicitly requested by the user.

## Feature Change Checklist
- [ ] Add concise Persian JSDoc header to new files in `src/core/` or `src/modules/`.
- [ ] Keep secrets out of source code and logs; encrypt secrets persisted to disk with `src/core/crypto.ts`.
- [ ] Validate untrusted URLs/proxies with `src/core/network.ts`.
- [ ] Update corresponding guide under `help/modules/` when changing a module's contract.
- [ ] Add unit tests in `tests/*.test.mjs` for new pure logic or security guards.
