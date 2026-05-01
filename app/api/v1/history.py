from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.jira_ticket_cache import JiraTicketCache
from app.models.scenario import TestScenario
from app.schemas import RecentTicketResponse

router = APIRouter()


@router.get("/recent", response_model=list[RecentTicketResponse])
async def get_recent_tickets(
    db: AsyncSession = Depends(get_db),
) -> list[RecentTicketResponse]:
    """Return the 10 most recently added unique Jira ticket IDs.

    Title is taken from the JiraTicketCache (real ticket summary) when available,
    falling back to the first saved scenario title when the cache doesn't exist yet.
    """
    subq = (
        select(
            TestScenario.jira_ticket_id,
            func.min(TestScenario.id).label("first_id"),
            func.min(TestScenario.title).label("fallback_title"),
        )
        .group_by(TestScenario.jira_ticket_id)
        .subquery()
    )

    stmt = (
        select(
            subq.c.jira_ticket_id,
            func.coalesce(JiraTicketCache.summary, subq.c.fallback_title).label("title"),
        )
        .outerjoin(JiraTicketCache, JiraTicketCache.jira_ticket_id == subq.c.jira_ticket_id)
        .order_by(subq.c.first_id.desc())
        .limit(10)
    )

    result = await db.execute(stmt)
    rows = result.all()
    return [
        RecentTicketResponse(jira_ticket_id=row.jira_ticket_id, title=row.title)
        for row in rows
    ]
