"""Import every table module so Base.metadata is complete (Alembic and tests rely on this)."""
from shipcycle.store import tables_code, tables_core, tables_knowledge, tables_runs, tables_specs  # noqa: F401
from shipcycle.store.db import Base

__all__ = ["Base"]
