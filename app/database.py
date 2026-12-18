"""PostgreSQL bağlantı havuzu ve şema başlatma yardımcıları."""

import logging
import time
from contextlib import contextmanager
from typing import Iterator

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import settings

logger = logging.getLogger(__name__)

_pool: ConnectionPool | None = None


def init_pool(max_retries: int = 15, retry_delay: float = 1.5) -> ConnectionPool:
    """PostgreSQL bağlantı havuzunu başlatır ve veritabanı hazır olana kadar bekler."""
    global _pool
    if _pool is not None:
        return _pool

    last_error: Exception | None = None
    for attempt in range(1, max_retries + 1):
        try:
            pool = ConnectionPool(
                conninfo=settings.DATABASE_URL,
                min_size=1,
                max_size=10,
                kwargs={"row_factory": dict_row},
                open=True,
            )
            with pool.connection() as conn:
                conn.execute("SELECT 1")
            _pool = pool
            logger.info("PostgreSQL bağlantı havuzu başarıyla açıldı.")
            return _pool
        except Exception as exc:
            last_error = exc
            logger.warning(
                "PostgreSQL bağlantısı bekleniyor (%d/%d): %s",
                attempt,
                max_retries,
                exc,
            )
            time.sleep(retry_delay)

    raise RuntimeError(f"PostgreSQL veritabanına bağlanılamadı: {last_error}")


def close_pool() -> None:
    """Açık bağlantı havuzunu güvenle kapatır."""
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def get_conn() -> Iterator[psycopg.Connection]:
    """Bağlantı havuzundan bir PostgreSQL bağlantısı döndürür."""
    pool = init_pool()
    with pool.connection() as conn:
        yield conn


def run_migrations() -> None:
    """db/init.sql dosyasını çalıştırarak tabloların ve indekslerin hazır olmasını sağlar."""
    sql_path = settings.INIT_SQL_PATH
    if not sql_path.exists():
        logger.warning("init.sql bulunamadı: %s", sql_path)
        return

    sql_text = sql_path.read_text(encoding="utf-8")
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql_text)
        conn.commit()
    logger.info("PostgreSQL şema doğrulaması tamamlandı.")
