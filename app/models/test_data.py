from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.test_case import TestCase


class TestData(Base):
    __tablename__ = "test_data"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    test_case_id: Mapped[int] = mapped_column(
        ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False, index=True
    )
    dataset_name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Stored as a JSON string; serialised/deserialised in the schema layer
    payload: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Many TestData → One TestCase
    test_case: Mapped[TestCase] = relationship("TestCase", back_populates="test_data")
