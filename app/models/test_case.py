from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.scenario import TestScenario
    from app.models.test_data import TestData
    from app.models.bug_report import BugReport


class TestCase(Base):
    __tablename__ = "test_cases"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    scenario_id: Mapped[int] = mapped_column(
        ForeignKey("test_scenarios.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)          # Positive / Negative / Edge
    steps: Mapped[str | None] = mapped_column(Text, nullable=True)
    expected_result: Mapped[str | None] = mapped_column(Text, nullable=True)
    actual_result: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="Not Run")

    # Many TestCases → One Scenario
    scenario: Mapped[TestScenario] = relationship("TestScenario", back_populates="test_cases")

    # One TestCase → Many TestData rows
    test_data: Mapped[list[TestData]] = relationship(
        "TestData", back_populates="test_case", cascade="all, delete-orphan"
    )

    # One TestCase → Many BugReports
    bug_reports: Mapped[list[BugReport]] = relationship(
        "BugReport", back_populates="test_case", cascade="all, delete-orphan"
    )
