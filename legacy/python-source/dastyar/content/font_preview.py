"""Renders a small "what's currently configured" sample image for one of
the three Instagram-content font weights (`content_font_service.py`) —
shown to a Platform Admin before they replace a font, so they can see
what it actually looks like and its real name first (per the redesign
ask: "باید یه تصویر خروجی تست از فونت رو به همراه اسم فونت فعلی نشون
بده"). The name is read straight from the font file's own embedded
metadata (`ImageFont.getname()`), not a separately stored value — a
custom upload never had its filename recorded anywhere, and a font file
always carries its real family/style name internally, which is more
trustworthy than a filename anyway.
"""

import io

import arabic_reshaper
from bidi.algorithm import get_display
from PIL import Image, ImageDraw, ImageFont

from dastyar.content.story_render import default_font_path

_SAMPLE_FA = "این یک متن نمونه برای نمایش فونت است"
_SAMPLE_EN = "Sample ABC abc 123"
_WIDTH = 900
_HEIGHT = 260
_BG = (255, 255, 255)
_NAME_COLOR = (110, 110, 110)
_SAMPLE_COLOR = (20, 20, 20)


def _load_font(weight: str, custom_bytes: bytes | None, size: int) -> ImageFont.FreeTypeFont:
    if custom_bytes:
        return ImageFont.truetype(io.BytesIO(custom_bytes), size)
    return ImageFont.truetype(default_font_path(weight), size)


def font_display_name(weight: str, custom_bytes: bytes | None) -> str:
    font = _load_font(weight, custom_bytes, 40)
    family, style = font.getname()
    return f"{family} {style}".strip()


def render_font_sample(weight: str, custom_bytes: bytes | None) -> bytes:
    name_font = _load_font(weight, custom_bytes, 28)
    sample_font = _load_font(weight, custom_bytes, 46)

    image = Image.new("RGB", (_WIDTH, _HEIGHT), _BG)
    draw = ImageDraw.Draw(image)

    name = font_display_name(weight, custom_bytes)
    draw.text((30, 20), name, font=name_font, fill=_NAME_COLOR)

    reshaped = get_display(arabic_reshaper.reshape(_SAMPLE_FA))
    fa_width = draw.textlength(reshaped, font=sample_font)
    draw.text((_WIDTH - 30 - fa_width, 90), reshaped, font=sample_font, fill=_SAMPLE_COLOR)

    draw.text((30, 180), _SAMPLE_EN, font=sample_font, fill=_SAMPLE_COLOR)

    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()
