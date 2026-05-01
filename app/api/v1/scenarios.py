from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.scenario import TestScenario
from app.schemas import ScenarioCreate, ScenarioResponse, ScenarioUpdate

router = APIRouter()


@router.post("", response_model=list[ScenarioResponse], status_code=201)
async def create_scenarios(
    scenarios: list[ScenarioCreate],
    db: AsyncSession = Depends(get_db),
) -> list[TestScenario]:
    """Bulk-insert a list of scenarios."""
    rows = [TestScenario(**s.model_dump()) for s in scenarios]
    db.add_all(rows)
    await db.commit()
    for row in rows:
        await db.refresh(row)
    return rows


@router.get("", response_model=list[ScenarioResponse])
async def get_scenarios(
    jira_ticket_id: str,
    db: AsyncSession = Depends(get_db),
) -> list[TestScenario]:
    """Return all scenarios for a given Jira ticket ID."""
    result = await db.execute(
        select(TestScenario).where(TestScenario.jira_ticket_id == jira_ticket_id)
    )
    return result.scalars().all()


@router.patch("/{scenario_id}", response_model=ScenarioResponse)
async def update_scenario(
    scenario_id: int,
    payload: ScenarioUpdate,
    db: AsyncSession = Depends(get_db),
) -> TestScenario:
    """Partially update a scenario title or description."""
    row = await db.get(TestScenario, scenario_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Scenario {scenario_id} not found.")
    for field, value in payload.model_dump(exclude_none=True).items():
        setattr(row, field, value)
    await db.commit()
    await db.refresh(row)
    return row


@router.delete("/{scenario_id}", status_code=204)
async def delete_scenario(
    scenario_id: int,
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a scenario and cascade-delete its test cases."""
    row = await db.get(TestScenario, scenario_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Scenario {scenario_id} not found.")
    await db.delete(row)
    await db.commit()

