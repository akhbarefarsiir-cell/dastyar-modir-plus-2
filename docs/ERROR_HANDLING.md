# ERROR HANDLING

## Error Classes

| Class | Example | Retry |
|---|---|---|
| Validation | invalid media | No |
| Auth | invalid membership | No |
| Permission | missing permission | No |
| Not Found | missing channel | No |
| Rate Limit | Telegram 429 | Yes, delayed |
| Network | timeout/DNS | Yes |
| External Permanent | bot removed from channel | No / alert |
| Conflict | duplicate job | Idempotent handling |
| Internal | unexpected exception | Retry cautiously + alert |

## Job State

```text
PENDING
  ↓
PROCESSING
  ├── PUBLISHED/DONE
  ├── RETRYING → PROCESSING
  └── DEAD
```

The transition must be atomic enough that two workers cannot both execute the same logical side effect.

## Rule

Never catch `Exception` and silently continue.

Every unexpected error must have:
- structured log
- job/request identifier
- safe user-facing message
- retry classification
- alert/audit where appropriate

## Transaction Rule

Database transaction boundaries must be explicit. External side effects cannot be rolled back by PostgreSQL.

Therefore:
- persist intent first
- use idempotency
- use outbox where appropriate
- record external result
