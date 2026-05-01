"""
Shared helper functions for the v1 API routers.
"""

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.test_case import TestCase


async def get_test_case_or_404(test_case_id: int, db: AsyncSession) -> TestCase:
    row = await db.get(TestCase, test_case_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Test case {test_case_id} not found.")
    return row
