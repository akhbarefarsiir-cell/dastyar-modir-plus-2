"""Converts Telegram-style HTML (as produced by aiogram's `Message.html_text`
— the same subset `content/messenger_formatting.py` handles for Eitaa:
`<b>`/`<strong>`, `<i>`/`<em>`, `<u>`, `<s>`/`<strike>`/`<del>`, `<code>`,
`<pre>`, `<a href>`) into iGap's own formatting representation: a plain
text string plus a separate list of "text signs" — (type, start, end,
link) spans over that plain text — matching `Global.proto`'s `TextSigns`/
`TextSign` message (`type`, `start_index`, `end_index`, `link`), which is
how iGap represents bold/italic/etc. instead of inline markup.

Offsets are plain Python string (Unicode codepoint) indices into the
returned plain text. iGap's docs never confirmed whether `start_index`/
`end_index` are codepoint or UTF-16-code-unit offsets (a well-known gotcha
with Telegram's own near-identical `MessageEntity.offset`) — codepoint
offsets are what could actually be verified without a live account to
test against; if formatting lands on the wrong characters for text
containing astral-plane characters (rare emoji, some symbols), this is
the first place to check.
"""

from __future__ import annotations

import dataclasses
from html.parser import HTMLParser

_TAG_TO_SIGN_TYPE = {
    "b": "BOLD",
    "strong": "BOLD",
    "i": "ITALIC",
    "em": "ITALIC",
    "u": "UNDERLINE",
    "s": "STRIKE",
    "strike": "STRIKE",
    "del": "STRIKE",
    "code": "CODE",
    "pre": "CODE",
    "a": "TEXT_URL",
}


@dataclasses.dataclass
class TextSignSpan:
    type: str  # one of Global_pb2.TextSigns.TextSign's enum names
    start_index: int
    end_index: int
    link: str = ""


class _HTMLToTextSigns(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.plain_text: list[str] = []
        self.spans: list[TextSignSpan] = []
        self._open_stack: list[tuple[str, int, str]] = []  # (sign_type, start_index, link)

    @property
    def _cursor(self) -> int:
        return sum(len(chunk) for chunk in self.plain_text)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        sign_type = _TAG_TO_SIGN_TYPE.get(tag)
        if sign_type is None:
            return
        link = ""
        if sign_type == "TEXT_URL":
            link = next((v for k, v in attrs if k == "href" and v), "")
        self._open_stack.append((sign_type, self._cursor, link))

    def handle_endtag(self, tag: str) -> None:
        sign_type = _TAG_TO_SIGN_TYPE.get(tag)
        if sign_type is None:
            return
        for i in range(len(self._open_stack) - 1, -1, -1):
            if self._open_stack[i][0] == sign_type:
                open_type, start_index, link = self._open_stack.pop(i)
                end_index = self._cursor
                if end_index > start_index:
                    self.spans.append(TextSignSpan(type=open_type, start_index=start_index, end_index=end_index, link=link))
                break

    def handle_data(self, data: str) -> None:
        self.plain_text.append(data)


def html_to_igap_text_signs(html_text: str) -> tuple[str, list[TextSignSpan]]:
    """Never raises on malformed/unexpected HTML — worst case, tags leak
    into the plain text or formatting is lost, same "degrade, don't
    break the relay" stance as `html_to_eitaa_markdown`.
    """
    parser = _HTMLToTextSigns()
    try:
        parser.feed(html_text)
        parser.close()
    except Exception:
        return html_text, []
    return "".join(parser.plain_text), parser.spans
