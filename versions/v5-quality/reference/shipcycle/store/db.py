"""Engine and session factory. Schema is owned by Alembic migrations, not by code."""
from collections.abc import Iterator
from datetime import UTC, datetime

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from shipcycle.config import get_settings


class Base(DeclarativeBase):
    pass


def utcnow() -> datetime:
    return datetime.now(UTC)


_engine = None
_factory: sessionmaker[Session] | None = None


def engine():
    global _engine, _factory
    if _engine is None:
        url = get_settings().sqlalchemy_url()
        kwargs = {"connect_args": {"check_same_thread": False}} if str(url).startswith("sqlite") else {}
        _engine = create_engine(url, pool_pre_ping=True, **kwargs)
        _factory = sessionmaker(bind=_engine, expire_on_commit=False)
    return _engine


def new_session() -> Session:
    engine()
    assert _factory is not None
    return _factory()


def get_session() -> Iterator[Session]:
    """FastAPI dependency: one session per request, commit on success."""
    s = new_session()
    try:
        yield s
        s.commit()
    except Exception:
        s.rollback()
        raise
    finally:
        s.close()


def reset_engine() -> None:
    """Tests only: drop the cached engine so a new DATABASE_URL takes effect."""
    global _engine, _factory
    if _engine is not None:
        _engine.dispose()
    _engine, _factory = None, None
