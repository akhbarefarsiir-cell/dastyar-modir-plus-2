"""Generic caption/formatting rule engine — ported from Bot B's
`clean_caption.py` + `content_rules_manager.py`, generalized from a
hard-coded, single-tenant JSON file into rules that operate on a list of
`FormattingRule` rows scoped to a workspace/template (section 29).

Each `FormattingRuleKind` maps to one pure function here; `apply_rules`
just folds them over the caption in a fixed, predictable order so the
result never depends on row insertion order in the DB.
"""

import regex

from dastyar.models.enums import FormattingRuleKind

# "قواعد و پاکسازی کپشن" defaults (section: brought over from the base
# bot's clean-caption rules, general/important ones only — per the
# explicit "نیاز نیست همه اون‌ها رو بیاری" scope-down, not a full port).
# Pure data, `{"kind": FormattingRuleKind, "payload": {...}}` — the exact
# shape a `FormattingRule` row's own (kind, payload) pair has, so this
# list can be fed straight into `apply_rules` (a workspace with the
# toggle on) or copied into real `FormattingRule` rows if ever needed.
# Deliberately generic/tenant-agnostic patterns only — nothing here
# assumes a particular channel's own branding or wording:
DEFAULT_GENERAL_RULES: list[dict] = [
    # A trailing line that's only a bare URL — the common "ادامه در سایت"
    # / "لینک خبر" raw-link footer left over from forwarded content.
    {"kind": FormattingRuleKind.REGEX_LINE_REMOVAL, "payload": {"pattern": r"^\s*https?://\S+\s*$"}},
    # A trailing line that's only a single @username mention — a
    # forwarded post's own channel-promo footer, distinct from the
    # workspace's own signature (added separately, after cleanup).
    {"kind": FormattingRuleKind.REGEX_LINE_REMOVAL, "payload": {"pattern": r"^\s*@\w+\s*$"}},
    # "ادامه مطلب"/"مشاهده کامل خبر" style continuation-link phrases.
    {"kind": FormattingRuleKind.CONTINUATION_LINK_REMOVAL, "payload": {"phrase": "ادامه مطلب"}},
    {"kind": FormattingRuleKind.CONTINUATION_LINK_REMOVAL, "payload": {"phrase": "مشاهده کامل خبر"}},
    {"kind": FormattingRuleKind.CONTINUATION_LINK_REMOVAL, "payload": {"phrase": "ادامه در سایت"}},
    # "منبع: ..." attribution lines — near-universal on forwarded news
    # content, and near-always noise once it's republished elsewhere.
    {"kind": FormattingRuleKind.MEDIA_SOURCE_LINE, "payload": {"phrase": "منبع:", "match": "contains"}},
    {"kind": FormattingRuleKind.MEDIA_SOURCE_LINE, "payload": {"phrase": "🔗 منبع", "match": "contains"}},
]


def _line_matches(line: str, phrase: str, match_type: str) -> bool:
    stripped = line.strip()
    if match_type == "exact":
        return stripped == phrase
    return phrase in stripped


def remove_caption_lines(text: str, rules: list[dict]) -> str:
    """kind=CAPTION_LINE_REMOVAL / SIGNATURE_FOOTER_REMOVAL / MEDIA_SOURCE_LINE:
    payload = {"phrase": str, "match": "exact"|"contains"}.
    """
    lines = text.splitlines()
    kept = [line for line in lines if not any(_line_matches(line, r["phrase"], r.get("match", "contains")) for r in rules)]
    return "\n".join(kept)


def remove_regex_lines(text: str, patterns: list[str]) -> str:
    """kind=REGEX_LINE_REMOVAL: payload = {"pattern": str}."""
    compiled = [regex.compile(p, regex.IGNORECASE) for p in patterns]
    kept = [line for line in text.splitlines() if not any(p.search(line) for p in compiled)]
    return "\n".join(kept)


def strip_title_phrases(text: str, phrases: list[str]) -> str:
    """kind=TITLE_PHRASE_STRIP: removes a phrase from inside the first
    non-empty line (the title) only, leaving the rest of the title intact.
    """
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if line.strip():
            for phrase in phrases:
                line = line.replace(phrase, "")
            lines[i] = line.strip()
            break
    return "\n".join(lines)


def remove_continuation_link_lines(text: str, keywords: list[str]) -> str:
    """kind=CONTINUATION_LINK_REMOVAL: drops any line containing one of the
    "read more on our site" style keywords.
    """
    kept = [line for line in text.splitlines() if not any(k in line for k in keywords)]
    return "\n".join(kept)


def pick_title_emoji(title: str, rules: list[dict]) -> str | None:
    """kind=TITLE_EMOJI_RULE: payload = {"phrase","emoji","priority","match":"contains"|"starts_with"}.
    Highest-priority matching rule wins (section: title emoji rules).
    """
    best: tuple[int, str] | None = None
    for rule in rules:
        phrase, emoji, priority = rule["phrase"], rule["emoji"], rule.get("priority", 0)
        match_type = rule.get("match", "contains")
        matched = title.startswith(phrase) if match_type == "starts_with" else phrase in title
        if matched and (best is None or priority > best[0]):
            best = (priority, emoji)
    return best[1] if best else None


def apply_rules(text: str, rules: list[dict], *, add_signature: str | None = None, cleanup_rules_config: dict | None = None) -> str:
    """`rules` items look like `{"kind": FormattingRuleKind, "payload": {...}}`,
    mirroring rows in the `formatting_rules` table for a workspace/template.

    `cleanup_rules_config` (optional) is the separate "🆔 حذف آیدی‌های
    تلگرامی / #️⃣ حذف هشتگ / 🔗 حذف لینک‌ها و هایپرلینک‌های داخلی و
    خارجی" bundle (see `DEFAULT_CLEANUP_RULE_KEYS`/`apply_default_cleanup_
    rules` below) — independent of, and applied on top of, the `rules`
    list above.
    """
    by_kind: dict[FormattingRuleKind, list[dict]] = {}
    for rule in rules:
        by_kind.setdefault(rule["kind"], []).append(rule["payload"])

    result = text
    for kind in (FormattingRuleKind.CAPTION_LINE_REMOVAL, FormattingRuleKind.SIGNATURE_FOOTER_REMOVAL, FormattingRuleKind.MEDIA_SOURCE_LINE):
        if kind in by_kind:
            result = remove_caption_lines(result, by_kind[kind])

    if FormattingRuleKind.REGEX_LINE_REMOVAL in by_kind:
        result = remove_regex_lines(result, [r["pattern"] for r in by_kind[FormattingRuleKind.REGEX_LINE_REMOVAL]])

    if FormattingRuleKind.TITLE_PHRASE_STRIP in by_kind:
        result = strip_title_phrases(result, [r["phrase"] for r in by_kind[FormattingRuleKind.TITLE_PHRASE_STRIP]])

    if FormattingRuleKind.CONTINUATION_LINK_REMOVAL in by_kind:
        result = remove_continuation_link_lines(result, [r["phrase"] for r in by_kind[FormattingRuleKind.CONTINUATION_LINK_REMOVAL]])

    if FormattingRuleKind.TITLE_EMOJI_RULE in by_kind:
        title_line = next((l for l in result.splitlines() if l.strip()), "")
        emoji = pick_title_emoji(title_line, by_kind[FormattingRuleKind.TITLE_EMOJI_RULE])
        if emoji and not title_line.startswith(emoji):
            result = result.replace(title_line, f"{emoji} {title_line}", 1)

    if cleanup_rules_config:
        result = apply_default_cleanup_rules(result, cleanup_rules_config)

    result = "\n".join(line for line in result.splitlines() if line.strip() or line == "")
    if add_signature:
        result = f"{result}\n\n{add_signature}" if result.strip() else add_signature
    return result.strip()


# --- 🆔 حذف آیدی / #️⃣ حذف هشتگ / 🔗 حذف لینک و هایپرلینک داخلی و خارجی ---
# A second, independent default-rule bundle (section: ported from Bot B's
# `content_rules_manager.py` reference screenshots) — six named, fixed
# rule kinds, each individually toggleable with its own "scope" (whole
# line vs. just the matched substring), layered platform-default →
# per-channel-override same as watermark/font/instagram-content
# (`services/template_service.py`'s `get_effective_cleanup_rules_config`).
# Deliberately separate from the free-form `FormattingRule` CRUD above —
# these are fixed, named rules a user just flips on/off, not custom rules
# they author themselves.

DEFAULT_CLEANUP_RULE_KEYS = (
    "telegram_id",
    "hashtag",
    "external_link",
    "internal_link",
    "external_hyperlink",
    "internal_hyperlink",
)

CLEANUP_SCOPE_LINE = "line"  # کل خط — drop the whole line the match was found on
CLEANUP_SCOPE_MATCH = "match"  # فقط لینک/آیدی/هشتگ — strip just the matched text, keep the rest of the line

_MENTION_PATTERN = regex.compile(r"@\w+")
_HASHTAG_PATTERN = regex.compile(r"#[^\s#]+")
# Bare/auto-linkified URLs typed directly in the text — Telegram never
# HTML-wraps these on its own, so this matches identically whether `text`
# is plain or the HTML variant (see workers/tasks.py::_build_channel_caption).
# `[^\s<>"']+` (not the greedier `\S+`) stops at the closing quote/angle
# bracket of an HTML attribute instead of swallowing the rest of the tag;
# `(?<!href=["'])` skips a URL that only exists as an <a href="..."> — an
# actual hyperlink, handled by `_HYPERLINK_PATTERN` below, not a "bare
# link the user typed directly into the text".
_URL_PATTERN = regex.compile(r'(?<!href=["\'])(?:https?://|www\.)[^\s<>"\']+|(?<![\w./])(?<!href=["\'])(?:t\.me|telegram\.me)/[^\s<>"\']+', regex.IGNORECASE)
# An explicit anchor-text hyperlink — only ever present in the HTML
# variant of the caption (`<a href="...">visible text</a>`); a no-op on
# plain text, same as any other rule here finding no match.
_HYPERLINK_PATTERN = regex.compile(r'<a\s+[^>]*href="([^"]*)"[^>]*>(.*?)</a>', regex.IGNORECASE | regex.DOTALL)

_INTERNAL_LINK_HOSTS = ("t.me", "telegram.me")


def _is_internal_url(url: str) -> bool:
    lowered = url.lower()
    return any(host in lowered for host in _INTERNAL_LINK_HOSTS)


def _strip_matches(text: str, pattern, *, whole_line: bool, predicate=None) -> str:
    kept_lines = []
    for line in text.splitlines():
        matches = list(pattern.finditer(line))
        if predicate:
            matches = [m for m in matches if predicate(m)]
        if not matches:
            kept_lines.append(line)
            continue
        if whole_line:
            continue
        new_line = line
        for m in reversed(matches):
            new_line = new_line[: m.start()] + new_line[m.end() :]
        kept_lines.append(new_line.strip())
    return "\n".join(kept_lines)


def _strip_hyperlinks(text: str, *, whole_line: bool, predicate) -> str:
    """Same shape as `_strip_matches`, but a "match only" scope unwraps
    the tag down to its own visible anchor text instead of deleting it —
    the natural reading of "remove just the *link*" for a hyperlink (the
    text stays, only the link-ness goes), unlike a bare URL where there's
    nothing left to keep once the link itself is gone.
    """
    kept_lines = []
    for line in text.splitlines():
        matches = [m for m in _HYPERLINK_PATTERN.finditer(line) if predicate(m.group(1))]
        if not matches:
            kept_lines.append(line)
            continue
        if whole_line:
            continue
        new_line = line
        for m in reversed(matches):
            new_line = new_line[: m.start()] + m.group(2) + new_line[m.end() :]
        kept_lines.append(new_line.strip())
    return "\n".join(kept_lines)


def _apply_cleanup_rule(text: str, key: str, scope: str) -> str:
    whole_line = scope != CLEANUP_SCOPE_MATCH
    if key == "telegram_id":
        return _strip_matches(text, _MENTION_PATTERN, whole_line=whole_line)
    if key == "hashtag":
        return _strip_matches(text, _HASHTAG_PATTERN, whole_line=whole_line)
    if key == "external_link":
        return _strip_matches(text, _URL_PATTERN, whole_line=whole_line, predicate=lambda m: not _is_internal_url(m.group(0)))
    if key == "internal_link":
        return _strip_matches(text, _URL_PATTERN, whole_line=whole_line, predicate=lambda m: _is_internal_url(m.group(0)))
    if key == "external_hyperlink":
        return _strip_hyperlinks(text, whole_line=whole_line, predicate=lambda url: not _is_internal_url(url))
    if key == "internal_hyperlink":
        return _strip_hyperlinks(text, whole_line=whole_line, predicate=_is_internal_url)
    return text


def apply_default_cleanup_rules(text: str, config: dict) -> str:
    """`config` is `{key: {"enabled": bool, "scope": "line"|"match"}}` for
    (a subset of) `DEFAULT_CLEANUP_RULE_KEYS` — a missing key or a falsy
    `enabled` just skips that rule.
    """
    result = text
    for key in DEFAULT_CLEANUP_RULE_KEYS:
        rule = config.get(key) or {}
        if not rule.get("enabled"):
            continue
        result = _apply_cleanup_rule(result, key, rule.get("scope", CLEANUP_SCOPE_LINE))
    return result
