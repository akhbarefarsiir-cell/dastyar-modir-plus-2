"""Converts Telegram-style HTML (as produced by aiogram's
`Message.html_text` — `<b>`, `<i>`, `<code>`, `<pre>`, `<a href>`, plus a
few newer tags this codebase never emits into captions) into eitaayar.ir's
own text-formatting syntax, for the Eitaa relay (`workers/tasks.py`).

Bale needs no such conversion — its Bot API is Telegram-Bot-API-compatible
and accepts the same HTML directly with `parse_mode="HTML"`
(`telegram_bale/bale_client.py`).

eitaayar.ir's exact formatting spec isn't documented in enough public
detail to verify byte-for-byte (its docs site wasn't reachable to confirm
against), so this covers the well-attested common cases — bold, italic,
inline code, and links — and degrades to plain text (tags stripped, not
leaked) for anything else, rather than guessing at unconfirmed syntax.
"""

import html
import re

_LINK_RE = re.compile(r'<a href="([^"]*)">(.*?)</a>', re.S)
_BOLD_RE = re.compile(r"<(?:b|strong)>(.*?)</(?:b|strong)>", re.S)
_ITALIC_RE = re.compile(r"<(?:i|em)>(.*?)</(?:i|em)>", re.S)
_PRE_RE = re.compile(r"<pre(?:\s[^>]*)?>(.*?)</pre>", re.S)
_CODE_RE = re.compile(r"<code(?:\s[^>]*)?>(.*?)</code>", re.S)
# Tags this codebase's captions never intentionally use for formatting
# that eitaayar has no equivalent for — dropped, keeping their inner text.
_STRIP_TAG_RE = re.compile(r"</?(?:u|s|tg-spoiler|tg-emoji[^>]*|tg-time[^>]*|blockquote[^>]*)>")


def html_to_eitaa_markdown(html_text: str) -> str:
    result = html_text
    for _ in range(2):  # a second pass unwinds simple one-level nesting (e.g. bold wrapping a link)
        result = _LINK_RE.sub(lambda m: f"[{m.group(2)}]({m.group(1)})", result)
        result = _BOLD_RE.sub(r"**\1**", result)
        result = _ITALIC_RE.sub(r"__\1__", result)
        result = _PRE_RE.sub(r"```\1```", result)
        result = _CODE_RE.sub(r"`\1`", result)
    result = _STRIP_TAG_RE.sub("", result)
    return html.unescape(result)
