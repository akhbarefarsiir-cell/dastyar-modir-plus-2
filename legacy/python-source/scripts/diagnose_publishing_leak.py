"""One-shot diagnostic for "my message went to my channel AND other users'
channels" reports.

Connects to the REAL database (dastyar.config.get_settings().database_url,
i.e. whatever is in .env) and prints two things needed to tell apart a real
cross-tenant leak from two more mundane (and much more likely, given two
worker bugs were JUST fixed back-to-back — see git log around this script's
commit) explanations:

1. Every Channel row (workspace_id, name, chat_id, is_default_destination)
   sorted by chat_id — a shared chat_id across two different workspace_ids
   means two different tenants both configured the SAME real Telegram
   channel as their own destination (common during manual QA on one shared
   test channel). That is not a leak: each tenant's own job still only
   ever targets ITS OWN Channel row, which merely happens to point at the
   same chat_id, so both tenants' content lands in the one channel by
   configuration, not by a bug.

2. Every PublishingJob from the last `--minutes` (default 120), each
   annotated with the actual (workspace_id, chat_id) pairs its own
   channel_ids resolve to. Flags in bold whether that job's channel_ids
   ever mix channels from more than one workspace_id — THAT specific
   pattern would be the real smoking gun for a tenant-isolation bug in
   channel_ids being built; anything else here is jobs that were sitting
   PENDING in Redis before the queue_name fix (see commit
   "Fix the deployed worker never actually processing publishing jobs")
   finally being drained all at once, which explains multiple channels
   receiving old messages around the same real timestamp without any
   cross-tenant leak at all.

Usage (on the server, as the dastyar user, inside the project directory):
    python3 scripts/diagnose_publishing_leak.py
    python3 scripts/diagnose_publishing_leak.py --minutes 30
"""

import argparse
import asyncio
import sys

sys.path.insert(0, ".")

from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
import datetime

from dastyar.config import get_settings
from dastyar.models.content import Content, PublishingJob
from dastyar.models.workspace import Channel


def _content_preview(content: Content) -> str:
    text = (content.raw_payload or {}).get("text") or (content.raw_payload or {}).get("caption") or ""
    return (text[:60] + "…") if len(text) > 60 else text or "(بدون متن/فقط رسانه)"


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--minutes", type=int, default=120)
    args = parser.parse_args()

    settings = get_settings()
    print(f"database_url host: {settings.database_url.split('@')[-1] if '@' in settings.database_url else settings.database_url}")

    engine = create_async_engine(settings.database_url)
    Session = async_sessionmaker(bind=engine, expire_on_commit=False)

    async with Session() as session:
        channels = list((await session.execute(select(Channel))).scalars().all())
        by_chat_id: dict[str, list[Channel]] = {}
        for c in channels:
            by_chat_id.setdefault(c.chat_id, []).append(c)

        print(f"\n=== {len(channels)} Channel row(s), grouped by chat_id ===")
        shared_any = False
        for chat_id, group in sorted(by_chat_id.items(), key=lambda kv: -len(kv[1])):
            marker = ""
            if len({c.workspace_id for c in group}) > 1:
                marker = "  <-- SHARED across multiple workspace_ids (not a bug — same real channel configured by more than one tenant)"
                shared_any = True
            print(f"  chat_id={chat_id!r} -> {len(group)} channel row(s){marker}")
            for c in group:
                print(f"      workspace_id={c.workspace_id[:8]} name={c.name!r} is_default_destination={c.is_default_destination} is_active={c.is_active}")
        if not shared_any:
            print("  (no chat_id is shared across more than one workspace_id)")

        cutoff = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=args.minutes)
        jobs = list((await session.execute(
            select(PublishingJob).where(PublishingJob.created_at >= cutoff).order_by(PublishingJob.created_at)
        )).scalars().all())
        print(f"\n=== {len(jobs)} PublishingJob row(s) created in the last {args.minutes} minute(s) ===")

        channels_by_id = {c.id: c for c in channels}
        any_real_leak = False
        for job in jobs:
            content = (await session.execute(select(Content).where(Content.id == job.content_id))).scalar_one_or_none()
            targets = [channels_by_id.get(cid) for cid in job.channel_ids]
            workspace_ids_touched = {t.workspace_id for t in targets if t is not None}
            leak = len(workspace_ids_touched) > 1 or (workspace_ids_touched and job.workspace_id not in workspace_ids_touched)
            if leak:
                any_real_leak = True
            flag = "  !!! REAL CROSS-TENANT MISMATCH !!!" if leak else ""
            print(f"\n  job={job.id[:8]} workspace_id={job.workspace_id[:8]} status={job.status} mode={job.schedule_mode} created_at={job.created_at}{flag}")
            print(f"    content: {_content_preview(content) if content else '(content row missing)'}")
            for t in targets:
                if t is None:
                    print("    -> (channel row no longer exists)")
                else:
                    same = "OK, same workspace" if t.workspace_id == job.workspace_id else "!!! DIFFERENT WORKSPACE !!!"
                    print(f"    -> chat_id={t.chat_id!r} channel_workspace_id={t.workspace_id[:8]} ({same})")

        print("\n=== Verdict ===")
        if any_real_leak:
            print("Found at least one job whose channel_ids include a channel from a DIFFERENT workspace_id than the job's own workspace_id.")
            print("This is a real tenant-isolation bug — send this full output back for a code fix.")
        else:
            print("No job's channel_ids ever crossed into another workspace_id. Every job only ever targeted its own tenant's channels.")
            print("If several different channels received messages around the same time, check the 'SHARED across multiple workspace_ids'")
            print("section above, and whether these jobs' created_at timestamps are old (from before the queue_name fix) all finishing")
            print("around the same recent time — that's a one-time backlog drain, not a leak.")

    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
