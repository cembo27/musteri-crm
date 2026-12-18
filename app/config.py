"""Uygulama yapılandırma ayarları (.env ve ortam değişkenleri)."""

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        "postgresql://crm_user:crm_pass@localhost:5432/musteri_crm",
    )
    SECRET_KEY: str = os.getenv(
        "SECRET_KEY",
        "gelistirme-icin-gecici-anahtar-uretimde-mutlaka-degistirin-32bytes",
    )
    TOKEN_EXPIRE_HOURS: int = int(os.getenv("TOKEN_EXPIRE_HOURS", "72"))
    COOKIE_SECURE: bool = os.getenv("COOKIE_SECURE", "false").lower() in ("1", "true", "yes")
    COOKIE_NAME: str = "crm_session"

    ADMIN_NAME: str = os.getenv("ADMIN_NAME", "Yönetici")
    ADMIN_EMAIL: str = os.getenv("ADMIN_EMAIL", "admin@ornek.com")
    ADMIN_PASSWORD: str = os.getenv("ADMIN_PASSWORD", "Degistirin123!")

    INIT_SQL_PATH: Path = BASE_DIR / "db" / "init.sql"


settings = Settings()
