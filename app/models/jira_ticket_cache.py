from __future__ import annotations
from sqlalchemy import String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base
class JiraTicketCache(Base):
    """Stores a full Jira ticket payload locally so the app can resume
    a ticket without calling the Jira API again."""
    __tablename__ = "jira_ticket_cache"
    jira_ticket_id: Mapped[str] = mapped_column(String(50), primary_key=True)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    description_html: Mapped[str] = mapped_column(Text, nullable=False, default="")
    acceptance_criteria: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # JSON-encoded list of attachment IDs e.g. '["123","456"]'
    attachment_ids: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
