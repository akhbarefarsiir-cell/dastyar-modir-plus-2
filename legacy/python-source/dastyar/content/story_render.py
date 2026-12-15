"""Instagram-style content generation (section 35 + the later "بخش تولید
محتوای اینستاگرامی" per-channel addition), ported from Bot B's
`story_generator.py` — pure Pillow, no AI/ML service involved anywhere in
this module (`FEATURE_INVENTORY.md` row 9: "بدون AI, مطابق نیازمندی").

Persian/Arabic script needs glyph shaping (letters join differently by
position) and right-to-left reordering before Pillow can draw it
correctly — `ImageDraw.text()` alone just draws isolated, unjoined,
left-to-right glyphs, which reads as garbled. `arabic_reshaper` +
`python-bidi` fix that; every string that reaches Pillow's drawing calls
in this module goes through `_shaped()` first.

Six content kinds across two canvas shapes:
 - Story canvas (1080×1920, 9:16) — `render_single`, `render_digest`,
   `render_video_cover`, `render_multi_slide`.
 - Post canvas (1080×1350, 4:5 — the standard Instagram feed portrait) —
   `render_post_single`, `render_post_multi`.

Every renderer accepts an optional `background_bytes` (a default sample
image or a channel's own custom upload — see
`services/instagram_content_service.py`) in place of the built-in
gradient. A background *photo* — unlike the flat gradient, which is
already contrast-tuned — can be light or busy anywhere in-frame, so
`_new_slide_canvas` always composites a uniform semi-transparent dark
scrim over a photo background before any text is drawn, independent of
which kind's layout ends up placing text where.
"""

import io
import os
from functools import lru_cache

import arabic_reshaper
from bidi.algorithm import get_display
from PIL import Image, ImageDraw, ImageFont

WIDTH, HEIGHT = 1080, 1920
POST_WIDTH, POST_HEIGHT = 1080, 1350
_MARGIN = 90
# Applied over a photo background (default sample or custom upload) so
# light/busy text-primary/text-secondary colors stay readable regardless
# of what's underneath — the built-in gradient doesn't need this, it's
# already tuned for contrast on its own.
_PHOTO_SCRIM_ALPHA = 100

_PALETTE = {
    "bg_top": (13, 20, 33),
    "bg_bottom": (26, 38, 58),
    "accent": (242, 177, 52),
    "text_primary": (247, 247, 245),
    "text_secondary": (191, 199, 214),
}

_FONTS_DIR = os.path.join(os.path.dirname(__file__), "assets", "fonts")
_FONT_PATHS = {
    "bold": os.path.join(_FONTS_DIR, "Vazirmatn-Bold.ttf"),
    "medium": os.path.join(_FONTS_DIR, "Vazirmatn-Medium.ttf"),
    "regular": os.path.join(_FONTS_DIR, "Vazirmatn-Regular.ttf"),
}


def default_font_path(weight: str) -> str:
    """The bundled font file for one weight — public so
    `content/font_preview.py` can load the exact same file this renderer
    falls back to, without reaching into `_FONT_PATHS` directly.
    """
    return _FONT_PATHS[weight]

BACKGROUNDS_DIR = os.path.join(os.path.dirname(__file__), "assets", "backgrounds")
# One default sample background per content kind (section: "چند تصویر
# نمونه جذاب و زیبا با رنگ‌های مناسب نه خیلی تیره") — kept distinct from
# `_PALETTE`'s deep-navy gradient, which stays the fallback whenever a
# kind's default is removed and no custom image has been set either.
DEFAULT_BACKGROUND_FILES = {
    "story_single": "story_single.png",
    "story_digest": "story_digest.png",
    "video_cover": "video_cover.png",
    "post_single": "post_single.png",
    "post_multi": "post_multi.png",
}

_PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")

_reshaper = arabic_reshaper.ArabicReshaper(configuration={"delete_harakat": False, "support_ligatures": True})


def _shaped(text: str) -> str:
    return get_display(_reshaper.reshape(text))


def _fa_digits(text: str) -> str:
    return text.translate(_PERSIAN_DIGITS)


@lru_cache(maxsize=16)
def _default_font(weight: str, size: int) -> ImageFont.FreeTypeFont:
    """`layout_engine=BASIC` is deliberate, not a default: `_shaped()`
    already does reshaping + bidi reordering by hand, and Pillow's other
    engine (RAQM) would redundantly reshape/reorder that output again,
    scrambling it (letters end up mirrored). RAQM is also an optional
    system library Pillow may or may not have been built with — pinning
    to BASIC makes rendering identical everywhere instead of depending on
    how the deployment's Pillow wheel happens to be built.
    """
    return ImageFont.truetype(_FONT_PATHS[weight], size, layout_engine=ImageFont.Layout.BASIC)


def _font(weight: str, size: int, fonts: dict[str, bytes] | None = None) -> ImageFont.FreeTypeFont:
    """`fonts` (keys: "bold"/"medium"/"regular") carries a Platform Admin's
    uploaded replacement for that weight (پنل مدیریت → تنظیمات پیش‌فرض
    کاربران → 🔤 فونت‌های پیش‌فرض محتوای اینستاگرامی,
    `services/content_font_service.py`) — resolved once per render call
    by the caller, not cached module-wide, so a font change takes effect
    on the very next generation with no restart. Not `lru_cache`d like
    `_default_font` (arbitrary uploaded bytes aren't a stable cache key,
    and this only runs a handful of times per single image render); a
    corrupt/invalid upload falls back to the bundled default rather than
    crashing the render.
    """
    custom = fonts.get(weight) if fonts else None
    if custom:
        try:
            return ImageFont.truetype(io.BytesIO(custom), size, layout_engine=ImageFont.Layout.BASIC)
        except Exception:
            pass
    return _default_font(weight, size)


def _gradient_background(width: int, height: int) -> Image.Image:
    image = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(image)
    top, bottom = _PALETTE["bg_top"], _PALETTE["bg_bottom"]
    for y in range(height):
        t = y / (height - 1)
        color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        draw.line([(0, y), (width, y)], fill=color)
    return image


def _cover_resize(image: Image.Image, width: int, height: int) -> Image.Image:
    """Resize+center-crop `image` to exactly fill (width, height) —
    `object-fit: cover` — so a user's own upload of any aspect ratio still
    fills the whole slide with no letterboxing."""
    src_ratio = image.width / image.height
    dst_ratio = width / height
    if src_ratio > dst_ratio:
        new_height = height
        new_width = int(height * src_ratio)
    else:
        new_width = width
        new_height = int(width / src_ratio)
    resized = image.resize((new_width, new_height), resample=Image.LANCZOS)
    left = (new_width - width) // 2
    top = (new_height - height) // 2
    return resized.crop((left, top, left + width, top + height))


def _photo_background(background_bytes: bytes, width: int, height: int) -> Image.Image | None:
    try:
        photo = Image.open(io.BytesIO(background_bytes)).convert("RGB")
    except Exception:
        return None
    photo = _cover_resize(photo, width, height)
    scrim = Image.new("RGBA", (width, height), (0, 0, 0, _PHOTO_SCRIM_ALPHA))
    return Image.alpha_composite(photo.convert("RGBA"), scrim).convert("RGB")


def _wrap_lines(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_width: int) -> list[str]:
    """Wraps on the *raw* text's whitespace (word boundaries don't change
    under RTL reordering), measuring each candidate line's shaped width so
    wrapping matches what will actually be drawn.
    """
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        width = draw.textlength(_shaped(candidate), font=font)
        if width <= max_width or not current:
            current = candidate
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def _truncate_lines(lines: list[str], max_lines: int) -> list[str]:
    if len(lines) <= max_lines:
        return lines
    kept = lines[: max_lines - 1]
    last = lines[max_lines - 1].rstrip()
    kept.append(f"{last}…")
    return kept


def _draw_right_aligned(draw: ImageDraw.ImageDraw, lines: list[str], *, font: ImageFont.FreeTypeFont, y: int, line_height: int, color: tuple, right_edge: int) -> int:
    for line in lines:
        shaped = _shaped(line)
        width = draw.textlength(shaped, font=font)
        draw.text((right_edge - width, y), shaped, font=font, fill=color)
        y += line_height
    return y


def _draw_accent_rule(draw: ImageDraw.ImageDraw, y: int, *, right_edge: int, width: int = 120, height: int = 6) -> None:
    draw.rectangle([right_edge - width, y, right_edge, y + height], fill=_PALETTE["accent"])


def _paste_footer_logo(image: Image.Image, watermark_bytes: bytes | None) -> None:
    if not watermark_bytes:
        return
    try:
        logo = Image.open(io.BytesIO(watermark_bytes)).convert("RGBA")
    except Exception:
        return
    max_h = 70
    ratio = max_h / logo.height
    logo = logo.resize((max(1, int(logo.width * ratio)), max_h), resample=Image.BILINEAR)
    x = (image.width - logo.width) // 2
    y = image.height - 130
    image.paste(logo, (x, y), logo)


def _draw_page_indicator(draw: ImageDraw.ImageDraw, page: int, total: int, *, width: int, height: int, fonts: dict[str, bytes] | None = None) -> None:
    if total <= 1:
        return
    text = _shaped(_fa_digits(f"{page}/{total}"))
    font = _font("regular", 28, fonts)
    text_width = draw.textlength(text, font=font)
    draw.text((width - _MARGIN - text_width, height - 70), text, font=font, fill=_PALETTE["text_secondary"])


def _new_slide_canvas(width: int, height: int, background_bytes: bytes | None) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    image = None
    if background_bytes:
        image = _photo_background(background_bytes, width, height)
    if image is None:
        image = _gradient_background(width, height)
    return image, ImageDraw.Draw(image)


def _to_png_bytes(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.convert("RGB").save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def render_single(title: str, body: str | None = None, *, background_bytes: bytes | None = None, watermark_bytes: bytes | None = None, fonts: dict[str, bytes] | None = None, page: int = 1, total_pages: int = 1) -> bytes:
    image, draw = _new_slide_canvas(WIDTH, HEIGHT, background_bytes)
    right_edge = WIDTH - _MARGIN
    title_font = _font("bold", 68, fonts)
    title_lines = _truncate_lines(_wrap_lines(draw, title, title_font, WIDTH - 2 * _MARGIN), max_lines=5)

    y = 560
    _draw_accent_rule(draw, y - 40, right_edge=right_edge)
    y = _draw_right_aligned(draw, title_lines, font=title_font, y=y, line_height=86, color=_PALETTE["text_primary"], right_edge=right_edge)

    if body:
        body_font = _font("medium", 40, fonts)
        body_lines = _truncate_lines(_wrap_lines(draw, body, body_font, WIDTH - 2 * _MARGIN), max_lines=6)
        _draw_right_aligned(draw, body_lines, font=body_font, y=y + 40, line_height=58, color=_PALETTE["text_secondary"], right_edge=right_edge)

    _paste_footer_logo(image, watermark_bytes)
    _draw_page_indicator(draw, page, total_pages, width=WIDTH, height=HEIGHT, fonts=fonts)
    return _to_png_bytes(image)


def render_video_cover(title: str, subtitle: str | None = None, *, background_bytes: bytes | None = None, watermark_bytes: bytes | None = None, fonts: dict[str, bytes] | None = None) -> bytes:
    image, draw = _new_slide_canvas(WIDTH, HEIGHT, background_bytes)
    right_edge = WIDTH - _MARGIN
    title_font = _font("bold", 84, fonts)
    title_lines = _truncate_lines(_wrap_lines(draw, title, title_font, WIDTH - 2 * _MARGIN), max_lines=4)

    subtitle_font = _font("medium", 42, fonts)
    subtitle_lines = _truncate_lines(_wrap_lines(draw, subtitle, subtitle_font, WIDTH - 2 * _MARGIN), max_lines=3) if subtitle else []

    total_height = len(title_lines) * 100 + (len(subtitle_lines) * 56 + 30 if subtitle_lines else 0)
    y = (HEIGHT - total_height) // 2
    _draw_accent_rule(draw, y - 50, right_edge=right_edge, width=160, height=8)
    y = _draw_right_aligned(draw, title_lines, font=title_font, y=y, line_height=100, color=_PALETTE["text_primary"], right_edge=right_edge)
    if subtitle_lines:
        _draw_right_aligned(draw, subtitle_lines, font=subtitle_font, y=y + 20, line_height=56, color=_PALETTE["text_secondary"], right_edge=right_edge)

    _paste_footer_logo(image, watermark_bytes)
    return _to_png_bytes(image)


def render_digest(headline: str, items: list[str], *, background_bytes: bytes | None = None, watermark_bytes: bytes | None = None, fonts: dict[str, bytes] | None = None) -> bytes:
    """`items`: up to 5 short headlines, numbered with Persian digits."""
    image, draw = _new_slide_canvas(WIDTH, HEIGHT, background_bytes)
    right_edge = WIDTH - _MARGIN
    headline_font = _font("bold", 58, fonts)
    headline_lines = _truncate_lines(_wrap_lines(draw, headline, headline_font, WIDTH - 2 * _MARGIN), max_lines=2)

    y = 200
    _draw_accent_rule(draw, y - 36, right_edge=right_edge, width=140, height=6)
    y = _draw_right_aligned(draw, headline_lines, font=headline_font, y=y, line_height=72, color=_PALETTE["text_primary"], right_edge=right_edge)

    number_font = _font("bold", 44, fonts)
    item_font = _font("medium", 38, fonts)
    row_top = y + 60
    row_gap = 230
    items = items[:5]

    for i, item in enumerate(items):
        row_y = row_top + i * row_gap
        number_text = _shaped(_fa_digits(str(i + 1)))
        number_width = draw.textlength(number_text, font=number_font)
        draw.text((right_edge - number_width, row_y), number_text, font=number_font, fill=_PALETTE["accent"])

        item_lines = _truncate_lines(_wrap_lines(draw, item, item_font, WIDTH - 2 * _MARGIN - 70), max_lines=3)
        _draw_right_aligned(draw, item_lines, font=item_font, y=row_y + 4, line_height=48, color=_PALETTE["text_primary"], right_edge=right_edge - 70)

        if i < len(items) - 1:
            divider_y = row_y + row_gap - 40
            draw.line([(_MARGIN, divider_y), (WIDTH - _MARGIN, divider_y)], fill=(52, 63, 84), width=1)

    _paste_footer_logo(image, watermark_bytes)
    return _to_png_bytes(image)


def _paginate_body(body: str, *, max_chars: int = 320) -> list[str]:
    """Splits a long body into chunks that fit one slide, breaking on
    whitespace rather than mid-word."""
    words = body.split()
    chunks: list[str] = []
    current: list[str] = []
    current_len = 0
    for word in words:
        added_len = len(word) + (1 if current else 0)
        if current_len + added_len > max_chars and current:
            chunks.append(" ".join(current))
            current = [word]
            current_len = len(word)
        else:
            current.append(word)
            current_len += added_len
    if current:
        chunks.append(" ".join(current))
    return chunks or [""]


def render_multi_slide(title: str, body: str, *, background_bytes: bytes | None = None, watermark_bytes: bytes | None = None, fonts: dict[str, bytes] | None = None, max_slides: int = 6) -> list[bytes]:
    """Slide 1 carries the title + the first chunk of body; every
    following slide is body-only, all sharing the same page indicator."""
    chunks = _paginate_body(body)[:max_slides]
    total = len(chunks)
    slides = []
    for i, chunk in enumerate(chunks, start=1):
        if i == 1:
            slides.append(render_single(title, chunk, background_bytes=background_bytes, watermark_bytes=watermark_bytes, fonts=fonts, page=i, total_pages=total))
        else:
            image, draw = _new_slide_canvas(WIDTH, HEIGHT, background_bytes)
            body_font = _font("medium", 44, fonts)
            body_lines = _truncate_lines(_wrap_lines(draw, chunk, body_font, WIDTH - 2 * _MARGIN), max_lines=12)
            total_height = len(body_lines) * 62
            y = (HEIGHT - total_height) // 2
            _draw_right_aligned(draw, body_lines, font=body_font, y=y, line_height=62, color=_PALETTE["text_secondary"], right_edge=WIDTH - _MARGIN)
            _paste_footer_logo(image, watermark_bytes)
            _draw_page_indicator(draw, i, total, width=WIDTH, height=HEIGHT, fonts=fonts)
            slides.append(_to_png_bytes(image))
    return slides


# --- Post canvas (1080×1350, 4:5) — "پست تک اسلایدی" / "پست چند اسلایدی" ---

def render_post_single(title: str, body: str | None = None, *, background_bytes: bytes | None = None, watermark_bytes: bytes | None = None, fonts: dict[str, bytes] | None = None, page: int = 1, total_pages: int = 1) -> bytes:
    image, draw = _new_slide_canvas(POST_WIDTH, POST_HEIGHT, background_bytes)
    right_edge = POST_WIDTH - _MARGIN
    title_font = _font("bold", 60, fonts)
    title_lines = _truncate_lines(_wrap_lines(draw, title, title_font, POST_WIDTH - 2 * _MARGIN), max_lines=4)

    y = 360
    _draw_accent_rule(draw, y - 36, right_edge=right_edge)
    y = _draw_right_aligned(draw, title_lines, font=title_font, y=y, line_height=76, color=_PALETTE["text_primary"], right_edge=right_edge)

    if body:
        body_font = _font("medium", 36, fonts)
        body_lines = _truncate_lines(_wrap_lines(draw, body, body_font, POST_WIDTH - 2 * _MARGIN), max_lines=8)
        _draw_right_aligned(draw, body_lines, font=body_font, y=y + 36, line_height=52, color=_PALETTE["text_secondary"], right_edge=right_edge)

    _paste_footer_logo(image, watermark_bytes)
    _draw_page_indicator(draw, page, total_pages, width=POST_WIDTH, height=POST_HEIGHT, fonts=fonts)
    return _to_png_bytes(image)


def render_post_multi(title: str, body: str, *, background_bytes: bytes | None = None, watermark_bytes: bytes | None = None, fonts: dict[str, bytes] | None = None, max_slides: int = 6) -> list[bytes]:
    """Same carousel-pagination idea as `render_multi_slide`, on the post
    (4:5) canvas instead of the story (9:16) one."""
    chunks = _paginate_body(body, max_chars=260)[:max_slides]
    total = len(chunks)
    slides = []
    for i, chunk in enumerate(chunks, start=1):
        if i == 1:
            slides.append(render_post_single(title, chunk, background_bytes=background_bytes, watermark_bytes=watermark_bytes, fonts=fonts, page=i, total_pages=total))
        else:
            image, draw = _new_slide_canvas(POST_WIDTH, POST_HEIGHT, background_bytes)
            body_font = _font("medium", 40, fonts)
            body_lines = _truncate_lines(_wrap_lines(draw, chunk, body_font, POST_WIDTH - 2 * _MARGIN), max_lines=10)
            total_height = len(body_lines) * 56
            y = (POST_HEIGHT - total_height) // 2
            _draw_right_aligned(draw, body_lines, font=body_font, y=y, line_height=56, color=_PALETTE["text_secondary"], right_edge=POST_WIDTH - _MARGIN)
            _paste_footer_logo(image, watermark_bytes)
            _draw_page_indicator(draw, i, total, width=POST_WIDTH, height=POST_HEIGHT, fonts=fonts)
            slides.append(_to_png_bytes(image))
    return slides


def load_default_background(kind: str) -> bytes | None:
    """Reads the shipped default sample image for `kind` (see
    `DEFAULT_BACKGROUND_FILES`) — never raises; a missing/corrupt file just
    means that kind renders on the plain gradient instead, exactly like a
    workspace that removed its default.
    """
    filename = DEFAULT_BACKGROUND_FILES.get(kind)
    if not filename:
        return None
    path = os.path.join(BACKGROUNDS_DIR, filename)
    try:
        with open(path, "rb") as f:
            return f.read()
    except OSError:
        return None
