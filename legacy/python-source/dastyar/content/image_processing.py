"""Non-AI image processing (section 36) — watermark logic ported almost
unchanged from Bot B's `logo_utils.py` (EXIF-orientation fix, relative
sizing, four corner positions), plus resize/crop/text-overlay helpers so a
`Template.config` can describe a full non-AI pipeline. Nothing in this
module calls any external AI/ML service — it is pure PIL.
"""

import os

from PIL import Image, ImageDraw, ImageFile, ImageFont

ImageFile.LOAD_TRUNCATED_IMAGES = True

Position = str  # one of "tl", "tr", "bl", "br", "center"


def _fix_orientation(image: Image.Image) -> Image.Image:
    try:
        exif = image.getexif()
        orientation = exif.get(0x0112)
        if orientation == 3:
            return image.rotate(180, expand=True)
        if orientation == 6:
            return image.rotate(270, expand=True)
        if orientation == 8:
            return image.rotate(90, expand=True)
    except Exception:
        pass
    return image


def _corner_xy(base_size: tuple[int, int], overlay_size: tuple[int, int], position: Position, margin: int) -> tuple[int, int]:
    base_w, base_h = base_size
    ov_w, ov_h = overlay_size
    h_margin = int(margin * 1.5)
    v_margin = int(margin * 1.5)
    if position == "bl":
        return h_margin, base_h - ov_h - v_margin
    if position == "tl":
        return h_margin, v_margin
    if position == "tr":
        return base_w - ov_w - h_margin, v_margin
    if position == "center":
        return (base_w - ov_w) // 2, (base_h - ov_h) // 2
    return base_w - ov_w - h_margin, base_h - ov_h - v_margin  # "br" default


def add_watermark(input_path: str, output_path: str, logo_path: str, *, margin: int = 10, position: Position = "br", max_relative_size: float = 0.2) -> None:
    base = _fix_orientation(Image.open(input_path))
    logo = Image.open(logo_path)
    if logo.mode != "RGBA":
        logo = logo.convert("RGBA")

    max_w = int(base.width * max_relative_size)
    max_h = int(base.height * max_relative_size)
    logo.thumbnail((max_w, max_h), resample=Image.BILINEAR)

    xy = _corner_xy(base.size, logo.size, position, margin)
    if base.mode != "RGBA":
        base = base.convert("RGBA")
    base = base.copy()
    base.paste(logo, xy, logo)

    ext = os.path.splitext(output_path)[1].lower()
    if ext in (".jpg", ".jpeg"):
        base = base.convert("RGB")
        base.save(output_path, format="JPEG", quality=95)
    else:
        base.save(output_path, format="PNG")


def resize_image(input_path: str, output_path: str, *, width: int | None = None, height: int | None = None, keep_aspect: bool = True) -> None:
    image = _fix_orientation(Image.open(input_path))
    if keep_aspect:
        target_w = width or image.width
        target_h = height or image.height
        image.thumbnail((target_w, target_h), resample=Image.LANCZOS)
    else:
        image = image.resize((width or image.width, height or image.height), resample=Image.LANCZOS)
    image.save(output_path)


def crop_image(input_path: str, output_path: str, *, box: tuple[int, int, int, int]) -> None:
    """box = (left, top, right, bottom), same convention as PIL.Image.crop."""
    image = _fix_orientation(Image.open(input_path))
    image.crop(box).save(output_path)


def crop_to_aspect_ratio(input_path: str, output_path: str, *, ratio_w: int, ratio_h: int) -> None:
    image = _fix_orientation(Image.open(input_path))
    target_ratio = ratio_w / ratio_h
    current_ratio = image.width / image.height
    if current_ratio > target_ratio:
        new_width = int(image.height * target_ratio)
        left = (image.width - new_width) // 2
        box = (left, 0, left + new_width, image.height)
    else:
        new_height = int(image.width / target_ratio)
        top = (image.height - new_height) // 2
        box = (0, top, image.width, top + new_height)
    image.crop(box).save(output_path)


def add_text_overlay(
    input_path: str,
    output_path: str,
    text: str,
    *,
    font_path: str | None = None,
    font_size: int = 32,
    color: str = "#FFFFFF",
    background: str | None = None,
    position: Position = "bl",
    margin: int = 16,
) -> None:
    image = _fix_orientation(Image.open(input_path)).convert("RGBA")
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(font_path, font_size) if font_path else ImageFont.load_default()

    bbox = draw.textbbox((0, 0), text, font=font)
    text_size = (bbox[2] - bbox[0], bbox[3] - bbox[1])
    xy = _corner_xy(image.size, text_size, position, margin)

    if background:
        pad = 8
        draw.rectangle([xy[0] - pad, xy[1] - pad, xy[0] + text_size[0] + pad, xy[1] + text_size[1] + pad], fill=background)
    draw.text(xy, text, font=font, fill=color)

    ext = os.path.splitext(output_path)[1].lower()
    if ext in (".jpg", ".jpeg"):
        image = image.convert("RGB")
    image.save(output_path)
