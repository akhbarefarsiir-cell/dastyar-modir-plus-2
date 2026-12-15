"""Recurrence calculation for scheduled/recurring publishing (section 38).

`recurrence` is a small JSON spec, not a full cron grammar, kept
deliberately simple because the UI (Bot inline keyboards) can only offer a
few structured choices anyway:

    {
      "interval_minutes": 1440,       # gap between occurrences (e.g. daily)
      "days_of_week": [0,1,2,3,4],    # 0=Monday ... 6=Sunday; omitted = every day
      "allowed_hours": [8, 9, 10],    # restrict publish hour-of-day; omitted = any hour
      "minute": 30,                   # minute-of-hour to publish at; omitted = :00
    }
"""

import datetime


def compute_next_run(recurrence: dict, after: datetime.datetime) -> datetime.datetime:
    interval = datetime.timedelta(minutes=recurrence.get("interval_minutes", 1440))
    days_of_week = recurrence.get("days_of_week")
    allowed_hours = recurrence.get("allowed_hours")
    minute = recurrence.get("minute", 0)

    # Pin the minute-of-hour once, up front — every candidate step below
    # only ever adds whole hours, so this minute stays fixed throughout the
    # search instead of drifting with whatever minute `after` happened to
    # have. If snapping to `minute` lands at or before `after` (e.g. `after`
    # is 14:45 and minute=10 snaps back to 14:10), push forward an hour so
    # the result is always strictly after `after`.
    candidate = (after + interval).replace(minute=minute, second=0, microsecond=0)
    if candidate <= after:
        candidate += datetime.timedelta(hours=1)

    for _ in range(24 * 7):  # bounded search, at most a week of hourly steps
        if days_of_week and candidate.weekday() not in days_of_week:
            candidate += datetime.timedelta(hours=1)
            continue
        if allowed_hours and candidate.hour not in allowed_hours:
            candidate += datetime.timedelta(hours=1)
            continue
        return candidate
    return candidate
