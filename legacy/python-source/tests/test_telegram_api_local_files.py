"""A Local Bot API Server running in --local mode (needed for the 2000MB
cap — see settings.py) stops serving files over HTTP entirely: `getFile`
returns an absolute path inside the server's *own* filesystem, and its
`/file/...` endpoint 404s on that path (confirmed against a real running
instance). `_local_file_path`/`_read_file_bytes` let telegram_api.py read
the file directly from wherever that directory is actually reachable from
this process instead, translating the server's own path prefix into a
locally-reachable one.
"""

import io

import pytest

import dastyar.integrations.telegram_api as telegram_api


def test_local_file_path_returns_none_when_not_configured(monkeypatch):
    settings = telegram_api.get_settings()
    monkeypatch.setattr(settings, "telegram_local_files_dir", "")

    assert telegram_api._local_file_path("/var/lib/telegram-bot-api/tok/videos/file_0") is None


def test_local_file_path_translates_container_prefix(monkeypatch, tmp_path):
    settings = telegram_api.get_settings()
    monkeypatch.setattr(settings, "telegram_local_files_dir", str(tmp_path))
    monkeypatch.setattr(settings, "telegram_local_files_container_dir", "/var/lib/telegram-bot-api")

    result = telegram_api._local_file_path("/var/lib/telegram-bot-api/8915366546:tok/videos/file_0")

    assert result == str(tmp_path / "8915366546:tok" / "videos" / "file_0")


def test_local_file_path_returns_none_for_unrelated_path(monkeypatch, tmp_path):
    settings = telegram_api.get_settings()
    monkeypatch.setattr(settings, "telegram_local_files_dir", str(tmp_path))
    monkeypatch.setattr(settings, "telegram_local_files_container_dir", "/var/lib/telegram-bot-api")

    assert telegram_api._local_file_path("/etc/passwd") is None


async def test_download_file_bytes_reads_from_local_disk_when_configured(monkeypatch, tmp_path):
    settings = telegram_api.get_settings()
    monkeypatch.setattr(settings, "telegram_local_files_dir", str(tmp_path))
    monkeypatch.setattr(settings, "telegram_local_files_container_dir", "/var/lib/telegram-bot-api")

    file_dir = tmp_path / "tok" / "videos"
    file_dir.mkdir(parents=True)
    (file_dir / "file_0").write_bytes(b"real video bytes from disk")

    async def fake_call(method, params):
        assert method == "getFile"
        return {"file_path": "/var/lib/telegram-bot-api/tok/videos/file_0"}

    monkeypatch.setattr(telegram_api, "_call", fake_call)

    data = await telegram_api.download_file_bytes("some-file-id")
    assert data == b"real video bytes from disk"


async def test_open_file_stream_yields_bytesio_from_local_disk_when_configured(monkeypatch, tmp_path):
    settings = telegram_api.get_settings()
    monkeypatch.setattr(settings, "telegram_local_files_dir", str(tmp_path))
    monkeypatch.setattr(settings, "telegram_local_files_container_dir", "/var/lib/telegram-bot-api")

    file_dir = tmp_path / "tok" / "photos"
    file_dir.mkdir(parents=True)
    (file_dir / "file_1").write_bytes(b"photo bytes")

    async def fake_call(method, params):
        return {"file_path": "/var/lib/telegram-bot-api/tok/photos/file_1"}

    monkeypatch.setattr(telegram_api, "_call", fake_call)

    async with telegram_api.open_file_stream("some-file-id") as stream:
        assert isinstance(stream, io.BytesIO)
        assert stream.read() == b"photo bytes"


async def test_download_file_bytes_raises_telegram_error_on_missing_local_file(monkeypatch, tmp_path):
    settings = telegram_api.get_settings()
    monkeypatch.setattr(settings, "telegram_local_files_dir", str(tmp_path))
    monkeypatch.setattr(settings, "telegram_local_files_container_dir", "/var/lib/telegram-bot-api")

    async def fake_call(method, params):
        return {"file_path": "/var/lib/telegram-bot-api/tok/videos/does_not_exist"}

    monkeypatch.setattr(telegram_api, "_call", fake_call)

    with pytest.raises(telegram_api.TelegramAPIError):
        await telegram_api.download_file_bytes("some-file-id")
