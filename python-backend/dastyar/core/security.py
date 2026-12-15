import datetime

import pyotp
from jose import JWTError, jwt

from dastyar.config import get_settings


def create_platform_api_token(platform_admin_id: str) -> str:
    settings = get_settings()
    expire = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=settings.api_jwt_expire_minutes)
    payload = {"sub": platform_admin_id, "exp": expire, "scope": "platform"}
    return jwt.encode(payload, settings.secret_key, algorithm=settings.api_jwt_algorithm)


def create_workspace_api_token(user_id: str, workspace_id: str) -> str:
    settings = get_settings()
    expire = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=settings.api_jwt_expire_minutes)
    payload = {"sub": user_id, "workspace_id": workspace_id, "exp": expire, "scope": "workspace"}
    return jwt.encode(payload, settings.secret_key, algorithm=settings.api_jwt_algorithm)


def decode_token(token: str) -> dict | None:
    settings = get_settings()
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[settings.api_jwt_algorithm])
    except JWTError:
        return None


class TwoFactorPort:
    """2FA for Super Admins (section 45). TOTP-based; a `PlatformAdmin` with
    `two_factor_secret` set must pass `verify` before any sensitive action
    proceeds. Kept as a small, swappable surface (Port) so a stronger factor
    (WebAuthn, SMS) could replace TOTP later without touching call sites.
    """

    @staticmethod
    def generate_secret() -> str:
        return pyotp.random_base32()

    @staticmethod
    def provisioning_uri(secret: str, account_name: str) -> str:
        return pyotp.totp.TOTP(secret).provisioning_uri(name=account_name, issuer_name="Dastyar Platform")

    @staticmethod
    def verify(secret: str, code: str) -> bool:
        return pyotp.totp.TOTP(secret).verify(code, valid_window=1)
