"""arq job bodies. Each function's first argument is the arq job Context
(unused here beyond typing); the rest are plain JSON-serializable args —
we only ever pass the `QueueJobRecord.id` and re-fetch everything else from
the DB so a job survives a worker restart with the freshest state
(section 39: heavy work must never block the Bot process itself).
"""

import logging
import traceback

from sqlalchemy import select

from dastyar.content import caption_rules
from dastyar.content.messenger_formatting import html_to_eitaa_markdown
from dastyar.db.session import session_scope
from dastyar.integrations.telegram_api import TelegramAPIError, download_file_bytes, open_file_stream, send_document, send_message, send_photo, send_photo_bytes, send_video, send_voice
from dastyar.models.content import Content, FormattingRule, PublishingJob, Template
from dastyar.models.enums import AuditScope, ContentType, JobStatus, PaymentMethod, PaymentStatus
from dastyar.models.platform import User, Workspace
from dastyar.models.queue import QueueJobRecord
from dastyar.models.subscription import Payment
from dastyar.models.telegram_bale import BaleDestination
from dastyar.models.telegram_eitaa import EitaaDestination
from dastyar.models.telegram_igap import IgapDestination
from dastyar.models.telegram_rubika import RubikaDestination
from dastyar.models.telegram_soroush import SoroushDestination
from dastyar.models.workspace import Channel
from dastyar.services import audit_service, published_messages_service, publishing_service, subscription_service, template_service, transfer_service, watermark_service, workspace_service

logger = logging.getLogger(__name__)

_SENDERS_BY_CONTENT_TYPE = {
    ContentType.PHOTO: send_photo,
    ContentType.VIDEO: send_video,
    ContentType.FILE: send_document,
    ContentType.VOICE: send_voice,
}

# Bale/Eitaa media relay: a plausible filename per content type (neither
# API needs the original name, just a sane extension for the file it's
# receiving) — shared by both relay functions below.
_RELAY_FILENAME_BY_CONTENT_TYPE = {
    ContentType.PHOTO: "photo.jpg",
    ContentType.VIDEO: "video.mp4",
    ContentType.FILE: "document",
    ContentType.VOICE: "voice.ogg",
}


async def _load_record(session, record_id: str) -> QueueJobRecord | None:
    return (await session.execute(select(QueueJobRecord).where(QueueJobRecord.id == record_id))).scalar_one_or_none()


async def _resolve_signature(session, template_id: str | None, signature_override: str | None) -> str | None:
    if signature_override is not None:
        return signature_override
    if template_id:
        template = (await session.execute(select(Template).where(Template.id == template_id))).scalar_one_or_none()
        if template:
            return template.config.get("signature")
    return None


async def _build_caption(session, content: Content, rules: list[FormattingRule], template_id: str | None, *, signature_override: str | None = None) -> str:
    text = content.raw_payload.get("text") or content.raw_payload.get("caption") or ""
    rule_dicts = [{"kind": r.kind, "payload": r.payload} for r in rules]
    signature = await _resolve_signature(session, template_id, signature_override)
    return caption_rules.apply_rules(text, rule_dicts, add_signature=signature)


async def _build_channel_caption(session, content: Content, channel: Channel, job: PublishingJob, *, prefer_html: bool = False) -> str:
    """Per-channel caption (redesign spec: هر کانال تنظیمات مستقل خودش را
    دارد): workspace-wide FormattingRules always apply, plus this
    channel's own extra rules (`FormattingRule.channel_id`) on top. The
    signature is resolved in priority order: this channel's own plain text
    (`Channel.signature_text`, set directly from channel_settings.py's
    امضا screen); otherwise the job's explicit Template choice (the old
    direct_content.py picker flow); otherwise this channel's own
    Template-based default (`Channel.signature_template_id`, kept for
    backward compatibility); and only once none of those produced anything
    does the platform-wide default signature apply, unless this channel
    disabled it (`Channel.signature_default_disabled`).

    `prefer_html=True` (the Bale/Eitaa relay's own caption, built
    separately — see `_publish_job_content`) sources `text_html`/
    `caption_html` instead of the plain `text`/`caption` so bold/italic/
    link formatting survives; the caption_rules cleanup rules apply
    identically either way (Telegram's own auto-detected bare-URL/mention
    entities are never HTML-wrapped, only explicit formatting is, so the
    line-based regex rules match the same lines in both variants).
    `Channel.signature_text` is itself already HTML — every publish
    already round-trips through `message.html_text` when it was captured.
    """
    rules = list((await session.execute(
        select(FormattingRule).where(
            FormattingRule.workspace_id == job.workspace_id,
            FormattingRule.is_active.is_(True),
            (FormattingRule.channel_id.is_(None)) | (FormattingRule.channel_id == channel.id),
        )
    )).scalars().all())
    template_id = job.template_id or channel.signature_template_id
    signature = await _resolve_signature(session, template_id, channel.signature_text)
    if signature is None and not channel.signature_default_disabled:
        signature = workspace_service.default_channel_signature()

    if prefer_html:
        text = content.raw_payload.get("text_html") or content.raw_payload.get("caption_html") or content.raw_payload.get("text") or content.raw_payload.get("caption") or ""
    else:
        text = content.raw_payload.get("text") or content.raw_payload.get("caption") or ""
    rule_dicts = [{"kind": r.kind, "payload": r.payload} for r in rules]
    # "قواعد و پاکسازی کپشن" defaults (section: general rules ported from
    # the base bot) — applied first, underneath whatever the workspace
    # configured itself, so a workspace's own explicit rule always wins if
    # the two ever overlap (apply_rules just folds all of them in order;
    # a removed line stays removed regardless of which list removed it).
    default_rules = await template_service.get_effective_default_rules(session, job.workspace_id)
    # "🧹 پاکسازی پیش‌فرض متن" — the separate ID/hashtag/link/hyperlink
    # bundle (section: same channel-override-over-platform-default layer
    # as watermark/font/instagram-content), independent of the bundle
    # above.
    cleanup_rules_config = await template_service.get_effective_cleanup_rules_config(session, channel)
    return caption_rules.apply_rules(text, default_rules + rule_dicts, add_signature=signature, cleanup_rules_config=cleanup_rules_config)


async def _send_content(session, channel: Channel, content: Content, caption: str) -> dict:
    """Dispatches by `content.content_type` instead of always sending plain
    text — a PHOTO/VIDEO/FILE/VOICE submission previously lost its media
    entirely and published only the caption as a text message.

    A PHOTO also goes through `watermark_service` first — this Channel's
    own watermark if it has one configured, otherwise the Workspace-wide
    one (section 36); a no-op unless either has a logo configured+enabled.

    Returns Telegram's own `Message` result (carries `message_id`) so the
    caller can record a `PublishedMessage` for it — every branch below
    goes through `_call`/`send_photo_bytes`, both of which already return
    that dict, so this never needs its own extra API round trip.
    """
    file_id = content.raw_payload.get("file_id")
    chat_id = channel.chat_id

    if content.content_type == ContentType.PHOTO and file_id:
        watermarked = await watermark_service.apply_for_channel(session, channel, file_id)
        if watermarked is not None:
            return await send_photo_bytes(chat_id, watermarked, caption=caption)

    sender = _SENDERS_BY_CONTENT_TYPE.get(content.content_type)
    if sender and file_id:
        return await sender(chat_id, file_id, caption)
    return await send_message(chat_id, caption or "(بدون متن)")


_RUBIKA_FILE_TYPE_BY_CONTENT_TYPE = {
    ContentType.PHOTO: "Image",
    ContentType.VIDEO: "Video",
    ContentType.FILE: "File",
    ContentType.VOICE: "Voice",
}


async def _relay_to_rubika_if_linked(session, channel: Channel, content: Content, caption_html: str) -> None:
    """This Channel's own linked Rubika mirror (redesign spec: اتصال به
    پیام‌رسان‌های داخلی) — independent of the Telegram->Rubika
    *source-monitoring* module (`modules/telegram_rubika`). Real media
    (photo/video/document/voice) IS relayed, same shape as the Bale/Eitaa/
    Soroush relays; formatting (bold/italic/underline/strike/links) on the
    text/caption IS preserved via `text_metadata.py`'s HTML->Metadata
    conversion (Rubika's own span-based representation, confirmed from
    rubika.ir/botapi/models — see `rubika_client.py`'s module docstring),
    except that a media *caption* specifically can't carry that formatting
    since `sendFile` doesn't document accepting `metadata` at all. A relay
    failure must never fail the Telegram publish itself — it's logged and
    swallowed.
    """
    if not channel.rubika_destination_id:
        return
    destination = (await session.execute(select(RubikaDestination).where(RubikaDestination.id == channel.rubika_destination_id))).scalar_one_or_none()
    if destination is None:
        return

    from dastyar.modules.telegram_rubika.rubika_client import RubikaAPIError, RubikaClient, RubikaTransportError
    from dastyar.modules.telegram_rubika.text_metadata import html_to_rubika_metadata

    plain_text, spans = html_to_rubika_metadata(caption_html or "")
    file_id = content.raw_payload.get("file_id")
    file_type = _RUBIKA_FILE_TYPE_BY_CONTENT_TYPE.get(content.content_type)
    try:
        async with RubikaClient(destination.bot_token_ref, "https://botapi.rubika.ir/v3", http_proxy=destination.proxy_url) as client:
            if file_type and file_id:
                async with open_file_stream(file_id) as stream:
                    await client.send_file_stream(destination.rubika_chat_id, file_type, stream, _RELAY_FILENAME_BY_CONTENT_TYPE[content.content_type], caption=plain_text)
            else:
                await client.send_message(destination.rubika_chat_id, plain_text or "(بدون متن)", metadata=spans)
    except (RubikaAPIError, RubikaTransportError) as exc:
        logger.warning("Rubika relay failed for channel=%s destination=%s: %s", channel.id, destination.id, exc)


async def _relay_to_bale_if_linked(session, channel: Channel, content: Content, caption_html: str) -> None:
    """Same trigger as `_relay_to_rubika_if_linked` (this Channel's own
    linked mirror), but with real media (photo/video/document/voice, not
    just text) and Telegram-style HTML formatting preserved as-is — Bale's
    Bot API is Bot-API-compatible and accepts the same HTML this codebase
    already publishes to Telegram with. A relay failure must never fail
    the Telegram publish itself — it's logged and swallowed.
    """
    if not channel.bale_destination_id:
        return
    destination = (await session.execute(select(BaleDestination).where(BaleDestination.id == channel.bale_destination_id))).scalar_one_or_none()
    if destination is None:
        return

    from dastyar.modules.telegram_bale.bale_client import BaleAPIError, BaleClient, BaleTransportError

    file_id = content.raw_payload.get("file_id")
    try:
        async with BaleClient(destination.bot_token_ref, http_proxy=destination.proxy_url) as client:
            if content.content_type in _RELAY_FILENAME_BY_CONTENT_TYPE and file_id:
                async with open_file_stream(file_id) as stream:
                    await client.send_file_stream(
                        destination.bale_chat_id, content.content_type.value, stream,
                        _RELAY_FILENAME_BY_CONTENT_TYPE[content.content_type], caption=caption_html,
                    )
            else:
                await client.send_message(destination.bale_chat_id, caption_html or "(بدون متن)")
    except (BaleAPIError, BaleTransportError) as exc:
        logger.warning("Bale relay failed for channel=%s destination=%s: %s", channel.id, destination.id, exc)


async def _relay_to_eitaa_if_linked(session, channel: Channel, content: Content, caption_html: str) -> None:
    """Same trigger/shape as `_relay_to_bale_if_linked`, for the Eitaa
    link — text is converted to eitaayar's own formatting syntax first
    (`content/messenger_formatting.html_to_eitaa_markdown`) since it isn't
    Bot-API-compatible.
    """
    if not channel.eitaa_destination_id:
        return
    destination = (await session.execute(select(EitaaDestination).where(EitaaDestination.id == channel.eitaa_destination_id))).scalar_one_or_none()
    if destination is None:
        return

    from dastyar.modules.telegram_eitaa.eitaa_client import EitaaClient, EitaaTransportError

    caption = html_to_eitaa_markdown(caption_html) if caption_html else ""
    file_id = content.raw_payload.get("file_id")
    try:
        async with EitaaClient(destination.bot_token_ref, http_proxy=destination.proxy_url) as client:
            if content.content_type in _RELAY_FILENAME_BY_CONTENT_TYPE and file_id:
                async with open_file_stream(file_id) as stream:
                    await client.send_file_stream(destination.eitaa_chat_id, stream, _RELAY_FILENAME_BY_CONTENT_TYPE[content.content_type], caption=caption)
            else:
                await client.send_message(destination.eitaa_chat_id, caption or "(بدون متن)")
    except EitaaTransportError as exc:
        logger.warning("Eitaa relay failed for channel=%s destination=%s: %s", channel.id, destination.id, exc)


async def _relay_to_soroush_if_linked(session, channel: Channel, content: Content, caption_html: str) -> None:
    """Same trigger/shape as `_relay_to_bale_if_linked` (this Channel's own
    linked Soroush Plus mirror), with real media (photo/video/document/
    voice) and Telegram-style HTML formatting preserved as-is — Soroush
    Plus's Bot API is Bot-API-compatible (confirmed via the `aiosplus` SDK's
    source, since soroushplus.com/p/documents itself was unreachable; see
    the client's own module docstring) and accepts the same HTML this
    codebase already publishes to Telegram with. A relay failure must never
    fail the Telegram publish itself — it's logged and swallowed.
    """
    if not channel.soroush_destination_id:
        return
    destination = (await session.execute(select(SoroushDestination).where(SoroushDestination.id == channel.soroush_destination_id))).scalar_one_or_none()
    if destination is None:
        return

    from dastyar.modules.telegram_soroush.soroush_client import SoroushAPIError, SoroushClient, SoroushTransportError

    file_id = content.raw_payload.get("file_id")
    try:
        async with SoroushClient(destination.bot_token_ref, http_proxy=destination.proxy_url) as client:
            if content.content_type in _RELAY_FILENAME_BY_CONTENT_TYPE and file_id:
                async with open_file_stream(file_id) as stream:
                    await client.send_file_stream(
                        destination.soroush_chat_id, content.content_type.value, stream,
                        _RELAY_FILENAME_BY_CONTENT_TYPE[content.content_type], caption=caption_html,
                    )
            else:
                await client.send_message(destination.soroush_chat_id, caption_html or "(بدون متن)")
    except (SoroushAPIError, SoroushTransportError) as exc:
        logger.warning("Soroush Plus relay failed for channel=%s destination=%s: %s", channel.id, destination.id, exc)


_IGAP_MEDIA_SENDER_BY_CONTENT_TYPE = {
    ContentType.PHOTO: ("send_channel_photo", "photo.jpg"),
    ContentType.VIDEO: ("send_channel_video", "video.mp4"),
}


async def _relay_to_igap_if_linked(session, channel: Channel, content: Content, caption_html: str) -> None:
    """This Channel's own linked iGap mirror. Photo/video ARE relayed (see
    `igap_client.py`'s module docstring for exactly what is and isn't
    independently confirmed about that upload flow) — anything else
    (file/voice) falls back to text-only, same documented limitation as
    the Rubika relay. Formatting (bold/italic/underline/strike/links) IS
    preserved on the caption, via `text_signs.py`'s HTML->TextSigns
    conversion rather than inline markup — iGap has no Bot-API-style
    HTML/parse_mode. A relay failure must never fail the Telegram publish
    itself — it's logged and swallowed.
    """
    if not channel.igap_destination_id:
        return
    destination = (await session.execute(select(IgapDestination).where(IgapDestination.id == channel.igap_destination_id))).scalar_one_or_none()
    if destination is None:
        return

    from dastyar.modules.telegram_igap.igap_client import IgapAPIError, IgapClient, IgapTransportError
    from dastyar.modules.telegram_igap.text_signs import html_to_igap_text_signs

    plain_text, spans = html_to_igap_text_signs(caption_html or "")
    file_id = content.raw_payload.get("file_id")
    media = _IGAP_MEDIA_SENDER_BY_CONTENT_TYPE.get(content.content_type)
    try:
        async with IgapClient(destination.bot_token_ref, http_proxy=destination.proxy_url) as client:
            if media and file_id:
                method_name, file_name = media
                data = await download_file_bytes(file_id)
                await getattr(client, method_name)(destination.igap_room_id, data, file_name, caption=plain_text, text_signs=spans)
            else:
                await client.send_channel_message(destination.igap_room_id, plain_text or "(بدون متن)", text_signs=spans)
    except (IgapAPIError, IgapTransportError) as exc:
        logger.warning("iGap relay failed for channel=%s destination=%s: %s", channel.id, destination.id, exc)


async def _publish_job_content(session, job: PublishingJob) -> None:
    """The actual "render caption, send to every destination channel" work,
    factored out of `process_publishing_job` so the same logic can run
    either from a real arq worker or (see `run_publishing_job_inline`)
    inline in the Bot process when Redis isn't available to dispatch a
    worker job at all.

    Each destination Channel applies its OWN configuration independently
    (caption rules, signature, watermark, Rubika relay) — not one caption
    rendered once for the whole job, per the per-channel redesign.
    """
    content = (await session.execute(select(Content).where(Content.id == job.content_id))).scalar_one()
    channels = list((await session.execute(select(Channel).where(Channel.id.in_(job.channel_ids)))).scalars().all())
    for channel in channels:
        caption = await _build_channel_caption(session, content, channel, job)
        result = await _send_content(session, channel, content, caption)
        await published_messages_service.record_published_message(
            session, workspace_id=job.workspace_id, channel_id=channel.id, job_id=job.id, sender_user_id=content.created_by,
            content_type=content.content_type, chat_id=channel.chat_id, message_id=result["message_id"], caption=caption,
        )
        caption_html = None
        if channel.rubika_destination_id or channel.bale_destination_id or channel.eitaa_destination_id or channel.soroush_destination_id or channel.igap_destination_id:
            caption_html = await _build_channel_caption(session, content, channel, job, prefer_html=True)
            await _relay_to_rubika_if_linked(session, channel, content, caption_html)
            await _relay_to_bale_if_linked(session, channel, content, caption_html)
            await _relay_to_eitaa_if_linked(session, channel, content, caption_html)
            await _relay_to_soroush_if_linked(session, channel, content, caption_html)
            await _relay_to_igap_if_linked(session, channel, content, caption_html)
        if await transfer_service.channel_has_links(session, channel.id):
            if caption_html is None:
                caption_html = await _build_channel_caption(session, content, channel, job, prefer_html=True)
            try:
                await transfer_service.relay_published_content(session, channel, content, caption_html, job_id=job.id)
            except Exception:  # noqa: BLE001 — a transfer-bot relay must never fail the Telegram publish
                logger.exception("Transfer relay crashed for channel=%s job=%s", channel.id, job.id)


async def run_publishing_job_inline(session, job: PublishingJob) -> None:
    """Dev/local fallback used when Redis (and therefore the real arq
    worker) is unreachable — see `dastyar.queue.client.enqueue_job`'s
    `inline_fallback`. Without this, a Workspace with no Redis running had
    every "immediate publish" job created as PENDING and then never
    actually sent, silently.
    """
    await publishing_service.mark_processing(session, job)
    try:
        await _publish_job_content(session, job)
        await publishing_service.mark_published(session, job)
    except TelegramAPIError as exc:
        await publishing_service.mark_failed(session, job, str(exc))
        await audit_service.log_error(
            session, scope=AuditScope.WORKSPACE, source="run_publishing_job_inline",
            message=str(exc), workspace_id=job.workspace_id, traceback_summary=traceback.format_exc()[-4000:],
        )


async def process_publishing_job(ctx, record_id: str) -> None:
    async with session_scope() as session:
        record = await _load_record(session, record_id)
        if record is None:
            return

        # Atomic claim, not a plain SELECT + unconditional mark_processing:
        # the same PublishingJob can legitimately be dispatched more than
        # once (scheduling_tick re-enqueues any still-due job every
        # minute; a worker backlog can leave a job PENDING across several
        # of those ticks) — without a real compare-and-swap here, two
        # concurrent dispatches for the same job_id could both read
        # PENDING and both actually send to Telegram. See
        # publishing_service.claim_job_for_processing's docstring for the
        # real incident this fixes.
        job = await publishing_service.claim_job_for_processing(session, record.payload["job_id"])
        if job is None:
            record.status = JobStatus.DEAD
            return

        try:
            await _publish_job_content(session, job)
            await publishing_service.mark_published(session, job)
            record.status = JobStatus.PUBLISHED
        except TelegramAPIError as exc:
            await publishing_service.mark_failed(session, job, str(exc))
            record.status = job.status
            record.attempts += 1
            await audit_service.log_error(
                session, scope=AuditScope.WORKSPACE, source="process_publishing_job",
                message=str(exc), workspace_id=job.workspace_id, traceback_summary=traceback.format_exc()[-4000:],
            )


async def scheduling_tick(ctx) -> None:
    """Runs every minute (see `workers/settings.py` cron). Enqueues every
    `PublishingJob` whose `next_run_at` is due — the only place recurring/
    scheduled jobs actually get pushed onto the real queue (section 38-39).
    """
    from dastyar.queue import PUBLISHING_QUEUE, enqueue_job

    async with session_scope() as session:
        jobs = await publishing_service.due_jobs(session)
        for job in jobs:
            await enqueue_job(session, queue_name=PUBLISHING_QUEUE, job_type="process_publishing_job", payload={"job_id": job.id}, workspace_id=job.workspace_id)

        from dastyar.services import workspace_lifecycle_service
        from dastyar.services.subscription_service import expire_due_subscriptions

        just_expired_workspace_ids = await expire_due_subscriptions(session)
        for workspace_id in just_expired_workspace_ids:
            await workspace_lifecycle_service.refresh_grace_period(session, workspace_id)

        await workspace_lifecycle_service.purge_overdue_workspaces(session)


async def check_pending_gateway_payments(ctx) -> None:
    """Polling fallback for AbanGateway's automatic card-to-card
    confirmation (`services/payment_gateway.py::AbanGatewayAdapter`).
    Works with no public webhook at all — the default deployment uses
    Telegram polling (`docs/DEPLOYMENT.md` section 7), not a domain+SSL
    setup, so `api/payments_api.py`'s callback endpoint may simply be
    unreachable from the internet. Runs every minute (see `workers/
    settings.py` cron) and safely no-ops when no AbanGateway token is
    configured anywhere (Platform-Admin-set or `.env`).
    """
    from dastyar.services.payment_gateway import is_gateway_configured

    async with session_scope() as session:
        if not await is_gateway_configured(session):
            return

        payments = list((await session.execute(
            select(Payment).where(Payment.method == PaymentMethod.GATEWAY, Payment.status == PaymentStatus.PENDING_REVIEW)
        )).scalars().all())
        for payment in payments:
            try:
                await _poll_one_gateway_payment(session, payment)
            except Exception:
                logger.exception("gateway payment poll failed for payment_id=%s", payment.id)


async def _poll_one_gateway_payment(session, payment: Payment) -> None:
    from dastyar.integrations import abangateway
    from dastyar.services.payment_gateway import get_effective_abangateway_token

    invoice_id = abangateway.invoice_id_from_payment_url(payment.gateway_reference or "")
    if not invoice_id:
        return

    token = await get_effective_abangateway_token(session)
    try:
        invoice = await abangateway.get_invoice(invoice_id, token=token)
    except abangateway.AbanGatewayError:
        return  # transient (network/API hiccup) — try again next tick

    invoice_status = invoice.get("status")
    if invoice_status == "paid":
        completed = await subscription_service.confirm_gateway_payment(session, payment)
        if completed:
            await _notify_gateway_payment_completed(session, payment)
    elif invoice_status in ("expired", "cancelled"):
        payment.status = PaymentStatus.REJECTED
        await session.flush()


async def _notify_gateway_payment_completed(session, payment: Payment) -> None:
    """Best-effort DM to the Workspace owner — this activation happens
    asynchronously (a poll tick, not a live button press), so nothing else
    would ever tell the user their payment actually went through.
    """
    workspace = (await session.execute(select(Workspace).where(Workspace.id == payment.workspace_id))).scalar_one_or_none()
    if workspace is None:
        return
    owner = (await session.execute(select(User).where(User.id == workspace.owner_user_id))).scalar_one_or_none()
    if owner is None:
        return
    try:
        await send_message(owner.telegram_user_id, "✅ پرداخت کارت‌به‌کارت شما تایید و اشتراک فعال شد.")
    except TelegramAPIError:
        pass  # the owner may have blocked the bot — the subscription is already active regardless


async def cleanup_generated_content_previews(ctx) -> None:
    """"🎬 محتوای اینستاگرامی" 24-hour retention (section: "حذف فایل‌ها
    پس از ۲۴ ساعت", replicated from the base bot). Runs hourly (see
    `workers/settings.py` cron) — see `instagram_content_service.
    cleanup_expired_previews` and `GeneratedContentFile`'s own docstring
    for why this deletes a Telegram message rather than a local file.
    """
    from dastyar.services import instagram_content_service

    async with session_scope() as session:
        await instagram_content_service.cleanup_expired_previews(session)
