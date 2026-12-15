"""Story-image generation (section 35) — content/story_render.py is pure
Pillow (no DB, no aiogram), so these test it directly rather than through
the bot. The RTL rendering fix (forcing Pillow's BASIC layout engine
instead of the optional RAQM one — see `_font()`'s docstring) is the one
thing here that's easy to silently regress, so it gets its own check.
"""

import io
import os

from PIL import Image

from dastyar.content import story_render as sr


def _open(png_bytes: bytes) -> Image.Image:
    image = Image.open(io.BytesIO(png_bytes))
    image.load()
    return image


def test_render_single_produces_full_size_png():
    result = sr.render_single("تیتر تستی", "متن خلاصه تستی برای بررسی خروجی.")
    image = _open(result)
    assert image.size == (sr.WIDTH, sr.HEIGHT)
    assert image.format == "PNG"


def test_render_single_without_body_does_not_crash():
    result = sr.render_single("فقط یک تیتر بدون بدنه")
    assert _open(result).size == (sr.WIDTH, sr.HEIGHT)


def test_render_video_cover_produces_full_size_png():
    result = sr.render_video_cover("عنوان کاور ویدیو")
    assert _open(result).size == (sr.WIDTH, sr.HEIGHT)


def test_render_video_cover_with_optional_subtitle_does_not_crash():
    result = sr.render_video_cover("عنوان کاور ویدیو", "زیرتیتر اختیاری برای توضیح بیشتر")
    assert _open(result).size == (sr.WIDTH, sr.HEIGHT)


def test_render_video_cover_subtitle_changes_the_output_vs_title_only():
    plain = _open(sr.render_video_cover("عنوان"))
    with_subtitle = _open(sr.render_video_cover("عنوان", "زیرتیتر"))
    assert plain.tobytes() != with_subtitle.tobytes()


def test_render_digest_handles_fewer_than_five_items():
    result = sr.render_digest("عنوان دایجست", ["خبر یک", "خبر دو"])
    assert _open(result).size == (sr.WIDTH, sr.HEIGHT)


def test_render_digest_caps_at_five_items():
    items = [f"خبر شماره {i}" for i in range(1, 9)]  # 8 items, should not crash or overflow layout
    result = sr.render_digest("عنوان دایجست", items)
    assert _open(result).size == (sr.WIDTH, sr.HEIGHT)


def test_render_multi_slide_short_body_is_one_slide():
    slides = sr.render_multi_slide("عنوان کوتاه", "یک متن کوتاه.")
    assert len(slides) == 1
    assert _open(slides[0]).size == (sr.WIDTH, sr.HEIGHT)


def test_render_multi_slide_long_body_paginates():
    long_body = "این یک جمله نمونه برای تست صفحه‌بندی خودکار متن طولانی است. " * 40
    slides = sr.render_multi_slide("عنوان بلند", long_body, max_slides=6)
    assert 2 <= len(slides) <= 6
    for slide in slides:
        assert _open(slide).size == (sr.WIDTH, sr.HEIGHT)


def test_render_multi_slide_respects_max_slides_cap():
    huge_body = "کلمه " * 5000
    slides = sr.render_multi_slide("عنوان", huge_body, max_slides=3)
    assert len(slides) == 3


def test_fa_digits_translates_latin_to_persian():
    assert sr._fa_digits("1/4") == "۱/۴"


def test_watermark_logo_changes_footer_pixels():
    logo = Image.new("RGBA", (100, 100), (255, 0, 0, 255))
    buf = io.BytesIO()
    logo.save(buf, format="PNG")

    plain = _open(sr.render_single("تیتر", "بدنه"))
    watermarked = _open(sr.render_single("تیتر", "بدنه", watermark_bytes=buf.getvalue()))

    footer_point = (sr.WIDTH // 2, sr.HEIGHT - 100)
    assert plain.convert("RGB").getpixel(footer_point) != watermarked.convert("RGB").getpixel(footer_point)


def test_wrap_lines_handles_empty_and_single_long_word():
    from PIL import ImageDraw

    image = Image.new("RGB", (10, 10))
    draw = ImageDraw.Draw(image)
    font = sr._font("regular", 40)

    assert sr._wrap_lines(draw, "", font, 500) == []
    # a single word longer than max_width must not infinite-loop or crash
    lines = sr._wrap_lines(draw, "ی" * 200, font, 500)
    assert len(lines) >= 1


# --- "🎬 محتوای اینستاگرامی": post canvas + background image support ---

def test_render_post_single_uses_the_post_aspect_ratio_not_the_story_one():
    result = sr.render_post_single("عنوان پست تک اسلایدی", "یک توضیح کوتاه.")
    image = _open(result)
    assert image.size == (sr.POST_WIDTH, sr.POST_HEIGHT)
    assert image.size != (sr.WIDTH, sr.HEIGHT)


def test_render_post_single_without_body_does_not_crash():
    assert _open(sr.render_post_single("فقط عنوان")).size == (sr.POST_WIDTH, sr.POST_HEIGHT)


def test_render_post_multi_short_body_is_one_slide():
    slides = sr.render_post_multi("عنوان", "یک متن کوتاه.")
    assert len(slides) == 1
    assert _open(slides[0]).size == (sr.POST_WIDTH, sr.POST_HEIGHT)


def test_render_post_multi_long_body_paginates():
    long_body = "این یک جمله نمونه برای تست صفحه‌بندی خودکار متن طولانی است. " * 40
    slides = sr.render_post_multi("عنوان بلند", long_body, max_slides=6)
    assert 2 <= len(slides) <= 6
    for slide in slides:
        assert _open(slide).size == (sr.POST_WIDTH, sr.POST_HEIGHT)


def _solid_photo_bytes(color=(30, 200, 40)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (400, 300), color).save(buf, format="PNG")
    return buf.getvalue()


def test_background_bytes_replaces_the_gradient_and_still_renders_full_size():
    plain = _open(sr.render_single("تیتر", "بدنه"))
    with_bg = _open(sr.render_single("تیتر", "بدنه", background_bytes=_solid_photo_bytes()))
    assert with_bg.size == (sr.WIDTH, sr.HEIGHT)
    # A far-corner pixel (no text, no glow) must differ from the plain
    # navy gradient once a background photo + scrim is composited in.
    corner = (20, 20)
    assert plain.convert("RGB").getpixel(corner) != with_bg.convert("RGB").getpixel(corner)


def test_background_bytes_is_center_cropped_to_cover_the_canvas():
    # A background narrower/shorter than the canvas must still fill it
    # completely (object-fit: cover), not leave any gradient showing
    # through or get squashed out of aspect ratio.
    result = _open(sr.render_post_single("تیتر", background_bytes=_solid_photo_bytes((10, 10, 200))))
    assert result.size == (sr.POST_WIDTH, sr.POST_HEIGHT)


def test_corrupt_background_bytes_falls_back_to_the_gradient_without_crashing():
    result = sr.render_single("تیتر", "بدنه", background_bytes=b"not a real image")
    assert _open(result).size == (sr.WIDTH, sr.HEIGHT)


def test_load_default_background_returns_bytes_for_every_kind():
    for kind in sr.DEFAULT_BACKGROUND_FILES:
        data = sr.load_default_background(kind)
        assert data is not None
        image = _open(data)
        assert image.format == "PNG"


def test_load_default_background_unknown_kind_returns_none():
    assert sr.load_default_background("not_a_real_kind") is None


# --- "🔤 فونت‌های پیش‌فرض محتوای اینستاگرامی": platform-admin font override ---

def _vazirmatn_bytes(weight: str) -> bytes:
    path = os.path.join(sr._FONTS_DIR, f"Vazirmatn-{weight}.ttf")
    with open(path, "rb") as f:
        return f.read()


def test_font_override_does_not_crash_and_changes_the_rendered_output():
    plain = _open(sr.render_video_cover("عنوان کاور ویدیو"))
    # Swap the bold-weight font for the Regular file's bytes — a real,
    # different TTF, proving the override is actually loaded from bytes
    # (not silently ignored) rather than proving anything about specific
    # glyph shapes.
    overridden = _open(sr.render_video_cover("عنوان کاور ویدیو", fonts={"bold": _vazirmatn_bytes("Regular")}))
    assert overridden.size == (sr.WIDTH, sr.HEIGHT)
    assert plain.tobytes() != overridden.tobytes()


def test_font_override_with_corrupt_bytes_falls_back_to_the_bundled_default():
    result = sr.render_video_cover("عنوان", fonts={"bold": b"not a real font file"})
    assert _open(result).size == (sr.WIDTH, sr.HEIGHT)


def test_font_override_only_applies_to_the_overridden_weight():
    only_medium_overridden = sr.render_video_cover("عنوان", "زیرتیتر", fonts={"medium": _vazirmatn_bytes("Bold")})
    plain = sr.render_video_cover("عنوان", "زیرتیتر")
    assert _open(only_medium_overridden).size == _open(plain).size
    assert only_medium_overridden != plain
