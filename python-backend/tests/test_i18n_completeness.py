"""Guards against regressing translation coverage: the deep wizard/admin
prompts (Telegram->Rubika setup+management, Platform Admin) used to be
Persian-only strings hardcoded straight into handler files, never going
through `t()` at all. Now that every one of them is a TRANSLATIONS entry,
this locks in that every entry actually has all three supported languages
filled in with real (non-empty) text, so a future addition can't quietly
ship fa-only again.
"""

from dastyar.i18n import SUPPORTED_LANGUAGES
from dastyar.i18n.translations import TRANSLATIONS


def test_every_translation_key_has_all_supported_languages():
    missing = {
        key: sorted(set(SUPPORTED_LANGUAGES) - variants.keys())
        for key, variants in TRANSLATIONS.items()
        if set(SUPPORTED_LANGUAGES) - variants.keys()
    }
    assert missing == {}, f"keys missing languages: {missing}"


def test_no_translation_value_is_blank():
    blank = [
        f"{key}.{lang}"
        for key, variants in TRANSLATIONS.items()
        for lang in SUPPORTED_LANGUAGES
        if not variants.get(lang, "").strip()
    ]
    assert blank == []


def test_no_translation_key_has_extra_unsupported_languages():
    extra = {
        key: sorted(variants.keys() - set(SUPPORTED_LANGUAGES))
        for key, variants in TRANSLATIONS.items()
        if variants.keys() - set(SUPPORTED_LANGUAGES)
    }
    assert extra == {}, f"keys with unsupported language codes: {extra}"
