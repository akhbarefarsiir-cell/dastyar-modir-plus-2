"""`content/messenger_formatting.html_to_eitaa_markdown` — converts the
Telegram-style HTML this codebase already captures (aiogram's
`Message.html_text`) into eitaayar.ir's own bold/italic/link syntax for
the Eitaa relay. Bale needs no such conversion (its Bot API accepts the
same HTML directly), so there's nothing to test there beyond passthrough.
"""

from dastyar.content.messenger_formatting import html_to_eitaa_markdown


def test_bold_becomes_double_asterisks():
    assert html_to_eitaa_markdown("<b>خبر مهم</b>") == "**خبر مهم**"


def test_italic_becomes_double_underscores():
    assert html_to_eitaa_markdown("<i>توضیح</i>") == "__توضیح__"


def test_link_becomes_markdown_link():
    assert html_to_eitaa_markdown('<a href="https://example.com">اینجا</a>') == "[اینجا](https://example.com)"


def test_code_becomes_backticks():
    assert html_to_eitaa_markdown("<code>x = 1</code>") == "`x = 1`"


def test_bold_wrapping_a_link_converts_both_levels():
    result = html_to_eitaa_markdown('<b><a href="https://example.com">اینجا</a></b>')
    assert result == "**[اینجا](https://example.com)**"


def test_unsupported_tags_are_stripped_not_leaked():
    result = html_to_eitaa_markdown("<u>زیرخط</u> و <s>خط‌خورده</s>")
    assert "<" not in result and ">" not in result
    assert "زیرخط" in result and "خط‌خورده" in result


def test_html_entities_are_unescaped():
    assert html_to_eitaa_markdown("A &amp; B &lt;تست&gt;") == "A & B <تست>"


def test_plain_text_passes_through_unchanged():
    assert html_to_eitaa_markdown("یک متن ساده بدون فرمت") == "یک متن ساده بدون فرمت"
