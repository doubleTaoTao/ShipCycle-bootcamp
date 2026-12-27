"""CodeChange table — tracks per-cycle git commits produced during a run."""
from datetime import datetime

from sqlalchemy import JSON, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from shipcycle.store.db import Base


class CodeChange(Base):
    __tablename__ = "code_changes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    cycle_seq: Mapped[int] = mapped_column(Integer)
    branch: Mapped[str] = mapped_column(String(128))
    commit_hash: Mapped[str] = mapped_column(String(64))
    files_changed: Mapped[list] = mapped_column(JSON)
    patch: Mapped[str] = mapped_column(Text)
    diff_url: Mapped[str] = mapped_column(String(512))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
