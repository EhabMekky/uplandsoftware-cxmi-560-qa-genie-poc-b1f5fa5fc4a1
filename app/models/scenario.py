from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.test_case import TestCase


class TestScenario(Base):
    __tablename__ = "test_scenarios"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    jira_ticket_id: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # One Scenario → Many TestCases
    test_cases: Mapped[list[TestCase]] = relationship(
        "TestCase", back_populates="scenario", cascade="all, delete-orphan"
    )
