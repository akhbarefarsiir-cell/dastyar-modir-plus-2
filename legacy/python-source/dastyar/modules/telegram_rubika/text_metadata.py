"""Converts Telegram-style HTML (as produced by aiogram's `Message.html_text`
— the same subset `content/messenger_formatting.py` handles for Eitaa,
`text_signs.py` for iGap: `<b>`/`<strong>`, `<i>`/`<em>`, `<u>`, `<s>`/
`<strike>`/`<del>`, `<code>`, `<pre>`, `<a href>`) into Rubika's own
formatting representation: a plain text string plus a separate list of
`MetadataPart` spans — matching rubika.ir/botapi/models's `Metadata`/
`MetadataPart` (`type`, `from_index`, `length`, `link_url`), which is how
Rubika represents bold/italic/etc. instead of inline markup, the same
general shape as iGap's `TextSigns` but with a `length` field instead of
`end_index` and — confirmed, unlike iGap's docs — explicitly UTF-16
code-unit offsets ("Index calculations use UTF-16 encoding, and emoji
characters count as length 2", rubika.ir/botapi/models), the same
convention as Telegram's own `MessageEntity.offset`/`.length`. This is
why `_cursor`/`_utf16_len` below count UTF-16 code units rather than
Python string length (codepoints) — a plain `len()` would misplace every
span after an astral-plane character (most emoji).
"""

from __future__ import annotations

import dataclasses
from html.parser import HTMLParser

_TAG_TO_METADATA_TYPE = {
    "b": "Bold",
    "strong": "Bold",
    "i": "Italic",
    "em": "Italic",
    "u": "Underline",
    "s": "Strike",
    "strike": "Strike",
    "del": "Strike",
    "code": "Mono",
    "pre": "Pre",
    "a": "Link",
}


def _utf16_len(text: str) -> int:
    # A surrogate pair (astral-plane character, e.g. most emoji) encodes to
    # 4 bytes = 2 UTF-16 code units; every other character encodes to 2
    # bytes = 1 code unit. Dividing the byte count by 2 gives the code-unit
    # count directly, without manually classifying each character.
    return len(text.encode("utf-16-le")) // 2


@dataclasses.dataclass
class MetadataSpan:
    type: str  # one of Rubika's MetadataTypeEnum string values
    from_index: int
    length: int
    link_url: str = ""


class _HTMLToMetadata(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.plain_text: list[str] = []
        self.spans: list[MetadataSpan] = []
        self._cursor = 0  # UTF-16 code units emitted so far
        self._open_stack: list[tuple[str, int, str]] = []  # (metadata_type, from_index, link_url)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        metadata_type = _TAG_TO_METADATA_TYPE.get(tag)
        if metadata_type is None:
            return
        link_url = ""
        if metadata_type == "Link":
            link_url = next((v for k, v in attrs if k == "href" and v), "")
        self._open_stack.append((metadata_type, self._cursor, link_url))

    def handle_endtag(self, tag: str) -> None:
        metadata_type = _TAG_TO_METADATA_TYPE.get(tag)
        if metadata_type is None:
            return
        for i in range(len(self._open_stack) - 1, -1, -1):
            if self._open_stack[i][0] == metadata_type:
                _, from_index, link_url = self._open_stack.pop(i)
                length = self._cursor - from_index
                if length > 0:
                    self.spans.append(MetadataSpan(type=metadata_type, from_index=from_index, length=length, link_url=link_url))
                break

    def handle_data(self, data: str) -> None:
        self.plain_text.append(data)
        self._cursor += _utf16_len(data)


def html_to_rubika_metadata(html_text: str) -> tuple[str, list[MetadataSpan]]:
    """Never raises on malformed/unexpected HTML — worst case, tags leak
    into the plain text or formatting is lost, same "degrade, don't break
    the relay" stance as `html_to_eitaa_markdown`/`html_to_igap_text_signs`.
    """
    parser = _HTMLToMetadata()
    try:
        parser.feed(html_text)
        parser.close()
    except Exception:
        return html_text, []
    return "".join(parser.plain_text), parser.spans
