from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import get_test_case_or_404
from app.core.database import get_db
from app.models.test_data import TestData
from app.schemas import TestDataCreate, TestDataResponse

router = APIRouter()


@router.post("", response_model=TestDataResponse, status_code=201)
async def create_test_data(
    body: TestDataCreate,
    db: AsyncSession = Depends(get_db),
) -> TestData:
    """Save a single test data record."""
    await get_test_case_or_404(body.test_case_id, db)
    row = TestData(**body.model_dump())
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.get("", response_model=list[TestDataResponse])
async def get_test_data(
    test_case_id: int,
    db: AsyncSession = Depends(get_db),
) -> list[TestData]:
    """Return all test data records for a given test case."""
    await get_test_case_or_404(test_case_id, db)
    result = await db.execute(
        select(TestData).where(TestData.test_case_id == test_case_id)
    )
    return result.scalars().all()
