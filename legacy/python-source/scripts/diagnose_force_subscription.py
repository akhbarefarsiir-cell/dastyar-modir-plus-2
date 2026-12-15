"""One-shot diagnostic for "Force Subscription doesn't gate anyone" reports.

Connects to the REAL database (dastyar.config.get_settings().database_url,
i.e. whatever is in .env) and prints, in order, every fact that decides
whether enforce() in bot/handlers/force_subscription.py will show the
Gate for a brand-new user: the feature flag, every MandatoryMembership row
with its scope/is_active, and (only if a real telegram_user_id already
known to the bot is passed as argv[1]) what
force_subscription_service.check_all() actually returns for that user —
this needs a real, existing users.id to satisfy the FK on
membership_verifications, so it's optional and skipped without an arg.

Usage (on the server, as the dastyar user, inside the project directory):
    python3 scripts/diagnose_force_subscription.py
    python3 scripts/diagnose_force_subscription.py 123456789   # a real telegram_user_id that has /start'd before
"""

import asyncio
import sys

sys.path.insert(0, ".")

from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

from dastyar.config import get_settings
from dastyar.models.module import Feature
from dastyar.models.platform import User
from dastyar.models.force_subscription import MandatoryMembership
from dastyar.services import feature_flag_service, force_subscription_service


async def main() -> None:
    settings = get_settings()
    print(f"database_url host: {settings.database_url.split('@')[-1] if '@' in settings.database_url else settings.database_url}")

    engine = create_async_engine(settings.database_url)
    Session = async_sessionmaker(bind=engine, expire_on_commit=False)

    async with Session() as session:
        enabled = await feature_flag_service.is_feature_enabled(session, "force_subscription_enabled")
        print(f"\nforce_subscription_enabled feature flag: {enabled}")

        feature_row = (await session.execute(select(Feature).where(Feature.key == "force_subscription_enabled"))).scalar_one_or_none()
        print(f"  DB row: {feature_row.enabled if feature_row else '(no row — using code default)'}")

        memberships = list((await session.execute(select(MandatoryMembership))).scalars().all())
        print(f"\nMandatoryMembership rows: {len(memberships)}")
        for m in memberships:
            print(f"  id={m.id[:8]} title={m.display_title!r} chat_id={m.chat_id!r} scope={m.scope!r} is_active={m.is_active} kind={m.kind}")

        scopes_new = force_subscription_service.required_scopes(is_new_user=True)
        scopes_existing = force_subscription_service.required_scopes(is_new_user=False)
        print(f"\nrequired_scopes(is_new_user=True)  = {scopes_new}")
        print(f"required_scopes(is_new_user=False) = {scopes_existing}")

        for label, scopes in (("new user", scopes_new), ("existing user", scopes_existing)):
            active_for_scope = await force_subscription_service.get_active_memberships(session, scopes)
            print(f"get_active_memberships for a {label}: {len(active_for_scope)} row(s) -> {[m.display_title for m in active_for_scope]}")

        if len(sys.argv) > 1:
            telegram_user_id = int(sys.argv[1])
            user = (await session.execute(select(User).where(User.telegram_user_id == telegram_user_id))).scalar_one_or_none()
            if user is None:
                print(f"\nNo User row found for telegram_user_id={telegram_user_id} — can't run check_all() against it.")
            else:
                is_new = True  # doesn't matter much here; pass explicitly if needed
                print(f"\nRunning check_all() for telegram_user_id={telegram_user_id} (user.id={user.id[:8]})...")
                pending = await force_subscription_service.check_all(session, user.id, telegram_user_id, scopes_new)
                print(f"pending (not-yet-verified) memberships: {len(pending)} -> {[m.display_title for m in pending]}")
                print("=> Gate SHOULD show." if pending else "=> Gate will NOT show (bypassed) for this user right now.")
        else:
            print("\n(pass a real telegram_user_id as argv[1] to also run check_all() end-to-end for that user)")

    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
