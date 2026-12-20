"""Alembic environment: reuse the app engine so connection settings live in one place."""
from logging.config import fileConfig

from alembic import context

from shipcycle.store import Base
from shipcycle.store.db import engine

if context.config.config_file_name is not None:
    fileConfig(context.config.config_file_name)

target_metadata = Base.metadata


def run_migrations_online() -> None:
    with engine().connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata,
                          render_as_batch=connection.dialect.name == "sqlite")
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    raise SystemExit("offline mode is not supported; run against a live database")
run_migrations_online()
