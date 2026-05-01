from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.scenario import TestScenario
from app.models.test_case import TestCase
from app.schemas import TestCaseCreate, TestCaseResponse, TestCaseUpdate

router = APIRouter()


@router.post("", response_model=list[TestCaseResponse], status_code=201)
async def create_test_cases(
    test_cases: list[TestCaseCreate],
    db: AsyncSession = Depends(get_db),
) -> list[TestCase]:
    """Bulk-insert test cases. Validates that every referenced scenario_id exists."""
    unique_scenario_ids = list({tc.scenario_id for tc in test_cases})

    # Single IN query instead of N individual lookups
    existing = await db.execute(
        select(TestScenario.id).where(TestScenario.id.in_(unique_scenario_ids))
    )
    found_ids = {row[0] for row in existing.all()}
    missing = set(unique_scenario_ids) - found_ids
    if missing:
        raise HTTPException(
            status_code=404,
            detail=f"Scenario(s) not found: {sorted(missing)}",
        )

    rows = [TestCase(**tc.model_dump()) for tc in test_cases]
    db.add_all(rows)
    await db.commit()
    for row in rows:
        await db.refresh(row)
    return rows


@router.get("", response_model=list[TestCaseResponse])
async def get_test_cases(
    scenario_id: int,
    db: AsyncSession = Depends(get_db),
) -> list[TestCase]:
    """Return all test cases for a given scenario."""
    exists = await db.get(TestScenario, scenario_id)
    if not exists:
        raise HTTPException(status_code=404, detail=f"Scenario {scenario_id} not found.")
    result = await db.execute(
        select(TestCase).where(TestCase.scenario_id == scenario_id)
    )
    return result.scalars().all()


@router.patch("/{test_case_id}", response_model=TestCaseResponse)
async def update_test_case(
    test_case_id: int,
    payload: TestCaseUpdate,
    db: AsyncSession = Depends(get_db),
) -> TestCase:
    """Partially update a test case (any field or status)."""
    row = await db.get(TestCase, test_case_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Test case {test_case_id} not found.")

    for field, value in payload.model_dump(exclude_none=True).items():
        setattr(row, field, value)

    await db.commit()
    await db.refresh(row)
    return row


@router.delete("/{test_case_id}", status_code=204)
async def delete_test_case(
    test_case_id: int,
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a test case and cascade-delete its test data and bug reports."""
    row = await db.get(TestCase, test_case_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Test case {test_case_id} not found.")
    await db.delete(row)
    await db.commit()

