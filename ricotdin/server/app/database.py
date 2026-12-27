from collections.abc import Iterator
from datetime import UTC, datetime

from sqlalchemy import MetaData, create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

_is_sqlite = settings.database_url.startswith("sqlite")

engine = create_engine(
    settings.database_url,
    # SQLite connections are used from FastAPI's thread pool
    connect_args={"check_same_thread": False} if _is_sqlite else {},
    pool_pre_ping=not _is_sqlite,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    # PostgreSQL: tables live in their own schema (like server_a / server_b on Supabase)
    metadata = MetaData(schema=None if _is_sqlite else settings.db_schema)


def utcnow() -> datetime:
    """Naive UTC: SQLite drops tz info, so store and compare everything as naive UTC."""
    return datetime.now(UTC).replace(tzinfo=None)


def init_db() -> None:
    from . import models  # noqa: F401  (registers the tables)

    if not _is_sqlite:
        with engine.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{settings.db_schema}"'))
    Base.metadata.create_all(engine)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
