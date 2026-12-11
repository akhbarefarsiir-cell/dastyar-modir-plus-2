# Architecture Decisions

## ADR-001 — Shared DB / Shared Schema / Tenant Key

Chosen for operational simplicity and expected many small workspaces.

Defense in depth should later include PostgreSQL RLS for high-risk deployments.

## ADR-002 — PostgreSQL as Source of Truth

Redis is execution infrastructure, not durable business state.

## ADR-003 — Outbox for Reliable Queueing

A DB transaction must not depend on a Redis enqueue succeeding before commit. Use transactional outbox + dispatcher.

## ADR-004 — Decimal Money

Financial amounts must not use binary floating point.

## ADR-005 — Relational Destination Links

JSON ID arrays are acceptable as a short MVP shortcut, but production integrity requires association tables.

## ADR-006 — Optional Modules

Telegram→Rubika stays behind a module boundary so Core does not depend on it.

## ADR-007 — No AI in MVP

AI remains an extension point only until product requirements justify operational cost and risk.

## ADR-008 — Destructive Purge Requires Lifecycle State

Deletion must be a state machine, not an incidental scheduled function.

## ADR-009 — Onboarding Gate Precedes Every Menu

`/start` must resolve the Force-Subscription Gate (WF-000) before any menu, including the
Pre-Subscription Menu, is rendered. The required-channel/group list is admin-configured and
owned by Platform Admin → Force Subscription; the Gate itself is a workspace-agnostic,
per-user check and must not be bypassable by a cached or forged "already passed" state.

## ADR-010 — Channel Configuration Is Per-Channel, Not Global

Signature/template, watermark, caption cleanup, internal-messenger (Rubika) linkage and
publish-queue mode are configured independently per workspace channel, not as a single
workspace-wide default. This supersedes any earlier design that treated these as global
Templates/Formatting Rules/Queue settings (see MENU_STRUCTURE.md, REQ-CHCFG-001..005).
