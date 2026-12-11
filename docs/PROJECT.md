# PROJECT — دستیار مدیر / Dastyar Manager Platform

## 1. Product Definition

دستیار مدیر یک پلتفرم SaaS چندمستأجری است که رابط اصلی آن یک ربات Telegram است و برای مدیریت، پردازش، زمان‌بندی، انتشار و انتقال محتوا طراحی شده است.

## 2. Core Product

### Core
- User identity
- Workspace / Tenant
- Workspace members and RBAC
- Subscription and plan gating
- Telegram channel management
- Direct content intake
- Preview / approval
- Publishing
- Scheduling
- Formatting rules
- Templates
- Audit and error logging
- Queue/worker infrastructure
- Monitoring

### Optional Module
- Telegram → Rubika bridge

### Future Extension
- AI processing through an interface/extension point; no AI dependency in MVP.

## 3. Actors

| Actor | Scope | Responsibility |
|---|---|---|
| User | Platform | identity and personal settings |
| Workspace Owner | Workspace | manages a tenant |
| Workspace Admin/Editor | Workspace | content and configuration |
| Platform Admin | Platform | plans, users, modules, support |
| Worker | System | background jobs |
| External Provider | Integration | Telegram/Rubika/payment |

## 4. Product Boundary

The bot is the primary UI. FastAPI is the service/API boundary. PostgreSQL is the system of record. Redis/arq is the asynchronous execution layer.

## 5. Non-Goals for MVP

- AI-generated content
- Full arbitrary cron grammar
- Automatic deletion without retention/safety controls
- Treating Redis as the source of truth
- Storing secrets in ordinary logs
- Hard-coded tenant/channel configuration

## 6. Success Criteria

A feature is considered production-ready only when:
1. Its workflow is documented.
2. Its tenant/security boundary is explicit.
3. Its DB/API effects are known.
4. Failure and retry behavior are defined.
5. Automated tests exist.
6. Observability exists.
7. Deployment impact is documented.
8. No unrelated behavior regresses.
